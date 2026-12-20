# panel library

Built-in panels: the industry's interactive patterns (WAI-ARIA APG, Open UI), each enhancing the native element where there is one and working without JS. Register them like your own panels.

## At a glance

```html
<!-- without JS: a table of contents and a dialog the button opens -->
<div data-panel="tabs">
  <ul>
    <li><a href="#games">Games</a></li>
    <li><a href="#screens">Screens</a></li>
  </ul>
  <section id="games">…</section>
  <section id="screens">…</section>
</div>

<button commandfor="info" command="show-modal">Info</button>
<dialog id="info" data-panel="dialog" closedby="any">
  <h2>Ys</h2>
  …
</dialog>
```

```ts
import { attach, dialog, registry, tabs } from '@nexoamigos/nexo/panel'
import { arrivals } from '@nexoamigos/nexo/bridge/client'

const panels = registry({ dialog, tabs })
arrivals((segment, run) => attach(segment, panels, run), { signal })
// with JS: APG tabs (one panel shown, arrows among the tabs) and a dialog named by its heading
```

## Setup

```ts
import {
  attach,
  dialog,
  feed,
  focusgroup,
  registry,
  tabs,
} from '@nexoamigos/nexo/panel'

const panels = registry({ dialog, feed, focusgroup, tabs })
arrivals((segment, run) => attach(segment, panels, run), { signal })
```

`arrivals` needs bridge started in the same script: through an import map that sends `@nexoamigos/nexo/bridge/client` to bridge's script (`ctx.asset('/_nexo/bridge.js')`), or by calling `start({ signal })` in your own entry (see bridge's README). Without bridge, attach once: `attach(document.body, panels, { signal })`.

Gap bridges fill in what an engine lacks today and are marked for removal when support lands.

A hyphenated name is a registry key: `registry({ 'press-hold': pressHold })`, and its params read `data-press-hold-duration`. A boolean param is on by its presence, and off by the one text `"false"` (`data-x-open="false"`, for a param whose default is on). Every panel event is `<panel>:<verb>`, bubbles, and carries its facts in `detail`; each panel declares its events in `GlobalEventHandlersEventMap`, so `addEventListener('toast:dismiss', (e) => e.detail.reason)` and a panel's `events` map get them typed. Every panel takes back what it wrote when it ends (its `signal` aborts): the markup is the server's again. A panel that throws (the wrong element, a bad param) is reported as an uncaught error naming it, and the rest of the page's panels still connect.

## focusgroup

Arrow keys among a group's items, one tab stop, memory on re-entry: the standard `focusgroup` attribute (Open UI, Chrome 150).

```html
<div data-panel="focusgroup" focusgroup="toolbar inline wrap">…</div>
```

Words: a behavior (`toolbar`, `tablist`, `radiogroup`, `listbox`, `menu`, `menubar`, which gives the container its minimum role), `inline` or `block` (the arrows' axis, both by default), `wrap` / `nowrap` (`tablist` and `radiogroup` wrap by default), `nomemory`. `focusgroupstart` marks the first item focused on entry; `focusgroup="none"` on a nested element opts it out. Items that are hidden or disabled (by themselves or by a `<fieldset disabled>`), also later, are skipped. **Bridge**, feature-checked: where `'focusGroup' in HTMLElement.prototype` (Chromium 150+) the platform does all of this, the role included, and the panel does nothing; elsewhere it reads the same attribute and handles the keys. Delete it once every engine ships the attribute; the markup stays.

## tabs

Without JS, links to sections in order, a table of contents (GOV.UK's pattern). With JS, APG tabs: one panel shown, arrows among the tabs, the first one from the URL's `#hash`.

```html
<div data-panel="tabs" data-tabs-activation="manual">
  <ul>
    <li><a href="#games">Games</a></li>
    <li><a href="#screens">Screens</a></li>
  </ul>
  <section id="games">…</section>
  <section id="screens">…</section>
</div>
```

`activation`: `automatic` (the default; a panel shows when its tab gets focus) or `manual` (Enter, Space or a click). The selected tab is the tab stop (APG), so Tab never changes the selection, and focus coming back to the tabs lands on it (`focusgroup="tablist inline nomemory"`, `focusgroupstart` on the selected tab), even after the arrows went elsewhere in `manual`. A section's id is read as written, accents and all (`#año`, `#pokémon`), from the link and from the URL. A link whose `#hash` names no section is an error. Hidden sections use `hidden`, so the browser's find-in-page doesn't reach them.

## dialog

On the native `<dialog>`. It already traps focus, closes on Escape and returns focus; `commandfor` opens it with no JS.

```html
<button commandfor="info" command="show-modal">Info</button>
<dialog id="info" data-panel="dialog" closedby="any">
  <h2>Ys</h2>
  …
</dialog>
```

The panel names the dialog from its first heading (APG). The `closedby="any"` bridge closes only on a press that both starts and ends on the backdrop, as the platform does. An alert dialog is the standard `role="alertdialog"` on the same `<dialog>`: the panel then describes it with its first paragraph (`aria-describedby`), unless you wrote one. **Bridges**, each feature-checked: `command` / `commandfor` (missing in WebKitGTK 2.50) and `closedby` (`any`: a click on the backdrop closes it; `none`: Escape doesn't; missing in Safari 27.2 and WebKitGTK 2.52).

## feed

APG Feed: an endless list that loads more as you scroll. Loading more is bridge's job (`data-bridge-src`, `data-bridge-load="viewport"`, `data-bridge-swap="append"`; it sets `aria-busy` while loading). The panel adds the roles, numbers articles as they arrive or leave (`aria-posinset`, `aria-setsize` from `data-feed-total`, else `-1`; text changing inside one numbers nothing) and the keys: Page Down / Up between articles, Ctrl+End / Ctrl+Home out of the feed.

## requestCloseTop

Not a panel: a function for the Android back button or an app's own Escape key. It closes the innermost open modal dialog or popover (a menu in a sheet before the sheet) with the platform's own `requestClose()` / `hidePopover()`, so `cancel` and `beforetoggle` still run. Returns whether it closed something; `false` means the app may go back.

```ts
onBack(() => requestCloseTop() || history.back())
```

## press-hold

A long press: `press-hold:press` with `{ pointerType }` after `duration` ms (400) without moving more than `slop` px (8). Letting go anywhere, inside or outside, before that cancels it (WCAG 2.5.2). The click that follows is swallowed, and so is the context menu of a press that fired. Keyboard twin: the ContextMenu key or Shift+F10.

## confirm-on-hold

For destructive buttons: hold for `duration` ms (800) to fire `confirm-on-hold:confirm`; a plain click does nothing. CSS gets `data-holding` and `--hold-duration` to draw the progress. By keyboard hold Space or Enter, or press once to arm (`data-armed`, the `data-confirm-on-hold-prompt` text announced in a live region, "Press again to confirm" by default) and again to confirm; Escape or leaving disarms. A click with no pointer behind it (a screen reader, voice control, switch access) arms, and the next one confirms; after any confirmation the next click is heard again.

## gesture

Pointer gestures on an element: `gesture:tap`, and `gesture:swipe` with `{ direction, distance, velocity }` past `threshold` px (40) or `velocity` px/s (300). `axis` (`x`, `y`, `both`) sets `touch-action` so the page still scrolls the other way. One pointer at a time, followed on the document and never captured, so buttons and links inside keep their clicks. With `follow`, CSS gets `--gesture-x` / `--gesture-y` while dragging; `data-gesturing` and `data-flung` mark the moments. Give it a keyboard path of your own (buttons): a gesture is never the only way.

## slider

On native `<input type="range">`, alone or several in a container (multi-thumb, APG). CSS gets `--slider-fill` (a percentage, `0%`–`100%`); `data-slider-valuetext="{value} €"` sets `aria-valuetext`. Thumbs never cross: each one's `aria-valuemin` / `aria-valuemax` follow its neighbours (the end thumbs keep the native bounds), and the container gets `--slider-from` / `--slider-to`. A form reset repaints.

## hover-intent

A mouse that stays: `hover-intent:enter` after `start` ms (250) still, `hover-intent:leave` after `end` ms (150) away (the platform's words: CSS `interest-delay-start` / `-end`); `data-intent` meanwhile. The defaults are what Open UI's explainer gave; Chromium's own `interest-delay: normal` is 500 / 250 ms (measured in Chromium 156), so pass those for the platform's pace. Touch and pen are ignored; one passing through means nothing.

## keymap

Keys to actions: `data-keymap-keys='{"j":"next","ctrl+k":"search","?":"help"}'` fires `keymap:action` with `{ action, key }`. A printed character carries its own Shift (`?`), and `ctrl+shift+k` is a different binding from `ctrl+k`. The modifiers are `alt`, `ctrl`, `meta` and `shift`: another (`control`, `cmd`), or two names for the same key (`Ctrl+Shift+K` and `shift+ctrl+k`), is an error, since it would never fire. Typing in a field never triggers it unless Ctrl, Alt or Meta is held.

## indicator

The moving tab underline or blob. On the container, CSS gets `--indicator-x`, `--indicator-y`, `--indicator-width`, `--indicator-height` of the active item (`aria-selected="true"`, `aria-current`, `data-active`, or the `active` selector, which may name a class), relative to the container's padding box with its scrolling included, measured again when the item changes, the container scrolls, or either resizes. With no active item the four are gone. The motion is yours:

```css
nav::after {
  translate: var(--indicator-x) 0;
  width: var(--indicator-width);
  transition: 0.2s;
}
```

## tokens

CSS custom properties from markup: `data-tokens-values='{"accent":"#e3b341"}'` sets `--accent`, removed when the panel ends. A name or value the browser refuses for a custom property (`"1px }"`) is an error naming it.

## replay

Restarts the element's animations (its subtree's too) each time the `on` event reaches it: `data-replay-on="click"` (required; a server-rendered animation already plays when the page arrives). `replayAnimations(el)` does the same from code.

## activity

Whether the visitor is here: `data-activity` is `active`, `idle` (nothing for `idle` ms, 60 000) or `hidden` (page not visible), and `activity:change` carries `{ state }`. On `<html>` it hears the whole page. Built on events and Page Visibility, not IdleDetector (Chrome-only, asks permission).

## typewriter and decode

Text effects. `typewriter` shows a character (a whole grapheme: an emoji never shows half) every `interval` ms (30), divided by the page's speed (`--theater-speed`); `decode` settles scrambled text left to right over `duration` ms (800), scrambling from `charset` (an empty one is an error); whitespace stays whitespace, the markup's line breaks and indents too. Both keep the element's own content, links and emphasis included, for assistive technology (moved into a visually hidden span, the animated text `aria-hidden`), put it back when done, show it at once with reduced motion, and end with `typewriter:done` / `decode:done`.

## sequence

Phases one after another, such as a page turn: `data-sequence-phases='["out","step","in"]'`. When its command arrives — the platform's Invoker Commands, `<button command="--start" commandfor="page">` (the name in `data-sequence-command`; bridged where the engine lacks commands) — or the event named in `data-sequence-on`, `data-phase` takes each phase; CSS animates on it, and the next starts when the element's animations finish (at most 4 s). `sequence:phase` carries `{ phase, waitUntil }`: hand `waitUntil` a promise (the next page loading) and the phase waits for it too, 4 s at most. Ends with `sequence:done`; a run in progress stops where it is when the panel ends.

## listbox

APG Listbox over a plain list, for choices that aren't a form's. In a form, write native radios (one choice) or checkboxes (several): they work without JS, send their value, and take rich labels; no panel needed.

```html
<ul data-panel="listbox" aria-label="Platform">
  <li data-value="snes">SNES</li>
  <li>Mega Drive</li>
  <li aria-disabled="true">Jaguar</li>
</ul>
```

Focus stays on the list (`aria-activedescendant`); style the active option with `[data-active]` and the chosen ones with `[aria-selected=true]`. Items that arrive later (bridge appending) become options too, unless you marked options by hand. One choice: the arrows select. `data-listbox-multiple`: Space toggles, Shift+arrows select on the way, Shift+Space selects from the last toggled one (or from the active one, if that one became disabled or left since), Ctrl+Shift+Home/End to the ends, Ctrl+A all (again: none). Typeahead in both. `listbox:change` carries `{ value, values }`, from `data-value` or the text. When the panel ends, the list is plain again.

## combobox

APG Combobox. The element you'd write without Nexo decides what it is:

```html
<!-- free text with suggestions: layer 0 sends what was typed -->
<input
  name="q"
  data-panel="combobox"
  aria-controls="titles"
  aria-label="Search"
/>
<ul id="titles" hidden></ul>

<!-- a filterable select: layer 0 is the select, which sends the option's value -->
<label for="platform">Platform</label>
<select id="platform" name="platform" data-panel="combobox">
  <option value="snes">SNES</option>
  …
</select>
```

On an `<input type="text">`, the list its `aria-controls` names holds the suggestions. Fill it as the visitor types (from your own `input` listener, or a bridge swap) and set `data-combobox-filter="none"`, or leave a fixed list for the panel to filter (`contains`, the default, or `starts`). `type="search"` is refused: ARIA lets it be only a searchbox. On a `<select>`, the panel adds an input and a list made from the options, hides the select and writes every choice back to it, firing its `input` and `change`. A typed text that names no option goes back to the select's own when focus leaves. The select stays the source: a form reset, options added or re-selected, or the app setting `select.value` and firing `change` (as the platform asks) all reach the input. ↓ on a closed list shows every option again, whatever was typed. `aria-autocomplete` picks APG's variant: `none`, `list` (default) or `both` (the rest of the first match written in and selected, taken when focus leaves). Keys: ↓ opens and moves in, Alt+↓ only opens, ↑, Enter takes the active suggestion (with none, the form submits), Escape closes, and when closed it clears free text. While an input method composes (Japanese, Chinese, Korean), its keys and text are its own: nothing is completed, and its confirming Enter chooses nothing. A disabled select makes a disabled input, and the input follows it. Focus stays in the input; style the active suggestion with `[data-active]`. `combobox:change` carries `{ value, text }`.

## menu

APG Menu and Menubar + Menu Button, in Open UI's shape. Layer 0 is the native popover opened by its invoker; without JS the menus still open and their buttons still work:

```html
<button commandfor="acts" command="toggle-popover">More</button>
<div id="acts" data-panel="menu" popover>
  <button>Favorite</button>
  <button commandfor="formats" command="toggle-popover">Export</button>
  <div id="formats" popover>
    <button data-value="json">JSON</button><button>CSV</button>
  </div>
  <hr />
  <button role="menuitemcheckbox">Subtitles</button>
  <div role="group">
    <button role="menuitemradio" aria-checked="true">Small</button>
    <button role="menuitemradio">Large</button>
  </div>
</div>
```

On a popover it's a menu; on an in-page element (`<div data-panel="menu" aria-label="Main">`), a menubar with one tab stop. Buttons and links become `menuitem`; write `role="menuitemcheckbox"` or `"menuitemradio"` for checkable items (radios group by the nearest `role="group"`); an `<hr>` is a separator. The panel adds `aria-haspopup` / `aria-expanded` to every trigger of a menu (several buttons may open one; focus returns to the one that did) and moves focus into a menu when it opens (the first item; ↑ on the menu button opens on the last; an opening the app cancels in `beforetoggle` leaves nothing for the next). Items disabled by themselves, by a `<fieldset disabled>` or by `aria-disabled` are skipped. Keys: the arrows of the menu's axis move and wrap, the other axis opens a submenu or goes back to its item, and under a menubar it moves to the bar's next menu. Home / End, typeahead, Enter chooses and closes every menu, Space flips a checkable and keeps the menu open, Escape closes the menu it's in, and Tab leaves and closes them all. `menu:select` carries `{ value, checked }` (`data-value`, else the text). Placing the menus is CSS (anchor positioning). For a context menu, open the same popover from `press-hold:press` or the ContextMenu key. The `command` bridge is shared with `dialog`.

## tooltip

APG Tooltip written as the platform writes it: an interest invoker and a hint popover.

```html
<button interestfor="tip">ⓘ</button>
<div id="tip" popover="hint" data-panel="tooltip">Released in 1987</div>
```

A tooltip nothing points at (no `id`, or no `interestfor` naming it), or one without the `popover` attribute, is an error.

The ARIA is written in every engine, since the platform's own mapping doesn't reach screen readers consistently yet:

- a plain-text tooltip describes its invoker (`aria-describedby`);
- a rich one (links, headings…) whose invoker also opens it when activated (`commandfor`, `popovertarget`: a toggletip) is its `aria-details`, with `aria-expanded` true while it is open;
- a rich one whose invoker does something else when activated (a link, a button with its own action) gets `role=tooltip` and describes it, never expanded;
- a tooltip that only repeats its invoker's name (an icon button "Bold" and its hint "Bold") adds nothing, so the name isn't read twice.

Where the engine has interest invokers (Chrome 142+), that is all the panel does. Elsewhere it is also a gap bridge for the timing, copying the platform:

- interest comes after `data-tooltip-start` ms (500) of hover or focus (a mouse or a pen; touch has no hover), stays while the pointer or focus is on the invoker or the tooltip, and is lost `data-tooltip-end` ms (250) after leaving both;
- Escape loses it at once, so does the platform's own light dismiss, and `interest` / `loseinterest` fire on the tooltip.

The defaults are what Chromium 156 does for `interest-delay: normal`. Where the engine doesn't know `popover="hint"` (Safari before 27.3) it is `manual`, which nothing closes after a click or a tap: a toggletip opened by a click there opens as `auto`, so a click outside closes it, and is a hint again once closed; hover and focus keep it as it was, so they close no menu. Place it with CSS anchor positioning. Where the platform lacks interest invokers, a tooltip stays hidden without JS, so never put anything essential only in a tooltip.

## toast

A messages region that exists from the first render (a live region added later is often not announced). Its children are the messages, added by the app or by bridge (`data-bridge-swap="append"`). A message the server rendered after a form post is layer 0.

```html
<div
  id="notices"
  data-panel="toast"
  role="log"
  aria-label="Notices"
  data-toast-close="Close"
>
  <p>Saved</p>
</div>
```

```ts
toastRegion()!.insertAdjacentHTML(
  'beforeend',
  '<p>Added to favorites <button>Undo</button></p>',
)
```

- **Staying:** messages stay until closed (WCAG 2.2.1), and each one gets a close button (`[data-toast-dismiss]`, named by `data-toast-close`). With `data-toast-duration="5000"`, a message without controls of its own leaves by itself, paused while hovered or focused and while the window isn't (Radix). A message with an Undo, a link or a `<details>` always waits for the visitor.
- **Announcing:** where the engine has `ariaNotify` (Chrome 136, Firefox 157), a new message is announced by its visible text alone (a link's text included; a button's name, or what a closed `<details>` hides, not); one with controls of its own (an Undo) adds `data-toast-actions` ("Actions available" by default), so the visitor knows to look for them (`role="alert"` interrupts), and the region is `aria-live="off"` meanwhile. Elsewhere the region announces it.
- **Roles:** `role="log"` is the default, for ordered, polite messages; use a separate `role="alert"` region for urgent ones. The region is a `<div>` or `<section>`, never a list: ARIA in HTML lets no `<ul>`/`<ol>` be a log or an alert.
- **Leaving:** a closing message gets `[data-exiting]` for its exit animation, and focus stays in the region.
- **Reaching it:** F8 (`data-toast-key`) moves focus to the region in use; closing the last message from there brings focus back where F8 found it, and a panel that ends with focus inside leaves it on the region.
- **Modal dialogs:** everything outside an open modal `<dialog>` is inert, so a dialog that sends messages holds its own region. `toastRegion()` returns the one of the top-most modal (the one holding focus: everything under it is inert), else the page's.
- **Placing it:** CSS (`position: fixed; z-index`). Never `display: none` the region.
- **Event:** `toast:dismiss` carries `{ text, reason }` (`close` or `timeout`).

## accordion

APG Accordion on native `<details>`: the same `name` keeps one section open at a time (Chrome 120, Safari 17.2, Firefox 130), and Enter, Space and Tab are the platform's. Without the panel it already works.

```html
<div id="faq" data-panel="accordion" data-accordion-remember>
  <details name="faq" id="controls">
    <summary>Controls</summary>
    …
  </details>
  <details name="faq" id="credits">
    <summary>Credits</summary>
    …
  </details>
</div>
```

`data-accordion-remember` keeps the open sections for the session (`sessionStorage`, under the panel's `id` or `data-accordion-key`; sections need ids) and restores them on the next visit, as GOV.UK's accordion does; a stored value of another shape (an older version's) is left alone. `accordion:toggle` carries `{ id, open }`, for the sections only (a popover or a dialog inside one is no section). For one or two short pieces, a lone `<details>` is enough.

## switch

APG Switch on the platform's own `<input type="checkbox" switch>` (Safari 17.4):

```html
<label><input type="checkbox" switch data-panel="switch" /> Subtitles</label>
```

Gap bridge: where the engine lacks `switch` (Chrome, Firefox, 2026-11) the panel sets `role="switch"`; everything else — Space, `checked`, the form value — is the checkbox's. The look is CSS. Register it as `{ switch: switchControl }` (`switch` is a reserved word).

## grid

APG Grid on a native `<table>`, the table itself being layer 0 (every row shown):

```html
<table data-panel="grid" aria-label="Series">
  <thead>
    <tr>
      <th>Title</th>
      <th>Year</th>
    </tr>
  </thead>
  <tbody>
    <tr id="ys" aria-level="1">
      <td>Ys</td>
      <td>1987</td>
    </tr>
    <tr id="ys2" aria-level="2">
      <td>Ys II</td>
      <td>1988</td>
    </tr>
  </tbody>
</table>
```

One tab stop, and APG's keys: the arrows move between cells and stop at the edges (a data grid never wraps), Home / End within the row, Ctrl+Home / End across the grid, Page Up / Down by `data-grid-page` rows (5). A cell with one simple widget (a link, a button, a checkbox) focuses the widget itself, and Enter there is the widget's own; a cell with several, or with a field that takes the arrows (a text input, a select), takes Enter or F2 to go in (Tab moves among them) and Escape, or leaving the cell, to come out; a click into such a field goes in too, so its arrows move the caret. Header cells become `columnheader` (in `<thead>` or `scope="col"`) or `rowheader`.

**Treegrid:** rows with `aria-level` make the table a `treegrid`. A row followed by deeper rows is a parent: it gets `aria-expanded` (closed unless you wrote `aria-expanded="true"`), its children hide while it's closed, and it takes focus as a row: → opens it (or enters its first cell), ← closes it (or, from the first cell, goes back to the row), ↑ ↓ Home End move between rows. An `aria-level` that isn't 1, 2, 3… is an error naming the row. `grid:toggle` carries `{ id, expanded }`. Not built (APG "if supported"): selection, `aria-rowcount` for virtual rows, sorting.

## tree

APG Tree View on plain nested lists. Without JS it's an outline with everything shown; nested `<details>` without a panel remain the right markup for an outline that must fold without JS (that's nested disclosures, not a tree: ARIA lets `<details>` carry no role).

```html
<ul data-panel="tree" aria-label="Contents">
  <li>
    Part I
    <ul>
      <li><a href="#c1">Chapter 1</a></li>
      <li aria-expanded="true">
        Chapter 2
        <ul>
          <li>Section 1</li>
        </ul>
      </li>
    </ul>
  </li>
</ul>
```

As APG's examples, the treeitem is the `<li>`, or the link that starts it (the `<li>` is then `none`); a list inside an item is its `group`. Parents get `aria-expanded` (closed unless you wrote `true`) and their groups hide while closed. One tab stop (the `aria-current` item, else the selected one, else the first). Keys: ↑ ↓ between visible items, → opens a parent or enters it, ← closes it or goes up, Home / End, `*` opens every sibling, typeahead. Enter on a link follows it; on another item Enter, Space or a click selects it (`aria-selected`, one at a time), and a click on a parent's own line toggles it, a link too (it also follows its `href`), so a pointer reaches every child. An item's label is all it holds but its group (`<li><span>Part I</span><ul>…`), for typeahead and for `tree:select`. Closed groups use `hidden`, so the browser's find-in-page doesn't reach them. `tree:toggle` carries `{ id, expanded }`, `tree:select` `{ id, value }` (`data-value`, else the label). Not built: multiple selection, `aria-level` / `aria-setsize` for lazily loaded nodes.

## carousel

APG Carousel on a scroll-snap scroller. Layer 0 is native scrolling (touch, wheel, scrollbar) with CSS `scroll-snap-type`; the slides are the scroller's children.

```html
<section
  data-panel="carousel"
  aria-label="Screens"
  data-carousel-interval="5000"
>
  <button data-carousel-toggle></button>
  <button data-carousel-prev aria-label="Previous">‹</button>
  <ul data-carousel-slides>
    <li><img … /></li>
    <li aria-label="Title screen"><img … /></li>
  </ul>
  <button data-carousel-next aria-label="Next">›</button>
</section>
```

The panel names the parts as APG asks (`aria-roledescription` carousel / slide; the slide's position only for a slide without a name of its own, in the page's words: `data-carousel-position`, `"{n} of {total}"` by default), wires the buttons you wrote (they never take focus away, so they can be repeated), keeps `data-current` on the visible slide and scrolls instantly under `prefers-reduced-motion`. Quick clicks on next / previous build on the slide already being scrolled to. Once scrolling settles (`scrollend`; where an engine lacks it, a scroll that stopped for 100 ms), the slide is announced in a visually hidden status region (its name: what `aria-labelledby` points to — each one's `aria-label`, an image's own `alt`, else its text; an image inside it isn't read — else its `aria-label`, else its position) and `carousel:change` fires, never for the slides only passed by. Rotation, with `data-carousel-interval` (ms), needs the toggle (WCAG 2.2.2: without one it is an error): it pauses while the carousel is hovered (a mouse click inside doesn't hold it once the pointer leaves), stops for good when keyboard focus comes in, and only the toggle restarts it; the toggle's label says what it will do (`data-carousel-play` / `-pause`), and the status region is `aria-live="off"` while rotating, `polite` once stopped. Without an interval the toggle hides. Put the toggle first in the tab order (APG). A slide picker is the `tabs` panel over the same slides, not built in. `carousel:change` carries `{ index }`.

## splitter

APG Window Splitter: a separator that resizes the pane its `aria-controls` names. Layer 0: the panes keep the sizes your CSS gave them.

```html
<div class="shell">
  <nav id="side">…</nav>
  <div
    data-panel="splitter"
    aria-controls="side"
    aria-label="Sidebar width"
  ></div>
  <main>…</main>
</div>
```

```css
.shell {
  display: flex;
}
#side {
  inline-size: var(--splitter-size, 16rem);
}
```

The panel writes `--splitter-size` (px) on the container and keeps `aria-valuenow` as the pane's share of it (0–100). Drag it, or: ← → (↑ ↓ with `data-splitter-orientation="horizontal"`, panes stacked) move the separator by `data-splitter-step` px (10; ×10 with Shift), Home / End to `data-splitter-min` / `-max` (px; max defaults to the container), Enter collapses the pane (`data-collapsed`) and restores it, as many times as asked. The pane may come before the separator or after it (an inspector on the right, a right-to-left page): the drag and the arrows follow the separator either way. `splitter:resize` carries `{ size, value }`.

## reveal, parallax, drag, pinch (motion pieces as markup)

The markup layer over motion pieces: each panel takes the piece it wraps as a value (theater's, or any with the same shape), with that piece's fallback, reduced motion and signal. panel imports no motion module.

```ts
import { drag } from '@nexoamigos/nexo/theater/drag'
import { inView } from '@nexoamigos/nexo/theater/in-view'
import { parallax } from '@nexoamigos/nexo/theater/parallax'
import { pinch } from '@nexoamigos/nexo/theater/pinch'
import {
  dragPanel,
  parallaxPanel,
  pinchPanel,
  registry,
  revealPanel,
} from '@nexoamigos/nexo/panel'

const panels = registry({
  reveal: revealPanel(inView),
  parallax: parallaxPanel(parallax),
  drag: dragPanel(drag),
  pinch: pinchPanel(pinch),
})
```

```html
<!-- data-in-view while it is in view: CSS animates its arrival -->
<section data-panel="reveal" data-reveal-amount="0.3">…</section>

<!-- lags the scroll; nothing under reduced motion -->
<div data-panel="parallax" data-parallax-depth="0.3">…</div>

<!-- follows the pointer, flings with inertia, rests on a 220 px grid -->
<ul
  data-panel="drag"
  data-drag-axis="x"
  data-drag-min="-4000"
  data-drag-max="0"
  data-drag-snap="220"
>
  …
</ul>

<!-- two fingers or a trackpad zoom it, 1× to 4× -->
<div data-panel="pinch" data-pinch-max="4" data-pinch-pan>…</div>
```

```css
[data-in-view] {
  animation: rise 0.4s both;
}
@media (prefers-reduced-motion: reduce) {
  [data-in-view] {
    animation-name: fade-in;
  }
}
```

Dragging and pinching need a way without them (WCAG 2.5.7): give buttons, or use theater's `drag(…).set()` / `pinch(…).set()` from JS.

## sound

The markup layer over a sound trigger: `soundPanel(trigger, cues)` takes the trigger as a value (the audio module's, or any function of a cue: `TriggerPiece`) and the cues by name. panel imports no audio module.

```ts
import { registry, soundPanel } from '@nexoamigos/nexo/panel'

const panels = registry({
  sound: soundPanel(trigger, { primary, secondary, icon }),
})
```

```html
<button data-panel="sound" data-sound-cue="primary">Play</button>

<!-- another event, and beside another panel -->
<dialog
  data-panel="sound dialog"
  data-sound-cue="secondary"
  data-sound-on="close"
>
  …
</dialog>
```

```tsx
<button {...panels.markup({ sound: { cue: 'primary' } })}>Play</button>
```

`data-sound-cue` names the cue by its key in `cues`, and is required: missing, or a name `cues` hasn't, it is reported and that element stays off. `data-sound-on` is the DOM event that sounds it (`click`). The sound only adds to what the element does: it works beside other panels on the same element, and the page is the same without it.

## Native already: markup and docs, no panel

These APG patterns are the platform's own; write the element and style it.

| Pattern                                           | Write                                                                                                | Notes                                                                 |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Checkbox, mixed state                             | `<input type="checkbox">`, `indeterminate` from script                                               | `bind:indeterminate` in omino                                         |
| Radio group                                       | `<fieldset><legend>` + `<input type="radio" name>`                                                   | One tab stop and arrows are native. Prefer it over a listbox in forms |
| Spinbutton                                        | `<input type="number" min max step>`                                                                 |                                                                       |
| Date picker                                       | `<input type="date">` (`month`, `time`, `datetime-local`)                                            | Open UI's datepicker has no native element yet (2026-11)              |
| Alert                                             | `<div role="alert">`, present from the first render                                                  | For messages that keep arriving, `toast` with `role="alert"`          |
| Toolbar                                           | `<div role="toolbar" data-panel="focusgroup" focusgroup="toolbar inline">`                           |                                                                       |
| Disclosure                                        | `<details>` / `<summary>`                                                                            | Several with one `name` = `accordion`                                 |
| Switch                                            | `<input type="checkbox" switch>` + `switch` panel where the attribute is missing                     |                                                                       |
| Select, select-only combobox                      | `<select>`; `appearance: base-select` to style it (Chrome 135, Safari 27; a plain select elsewhere)  | A filterable one: `combobox` on the `<select>`                        |
| Navigation bar                                    | `<nav>` + `<a aria-current="page">`; `indicator` for the moving mark                                 |                                                                       |
| Button, link, table, meter, landmarks, breadcrumb | `<button>`, `<a href>`, `<table>`, `<meter>`, landmark elements, `<nav aria-label="Breadcrumb"><ol>` | Static APG patterns                                                   |

## Lazy media: markup, no panel

`<img loading="lazy">` and `<iframe loading="lazy">` work in every engine. For `<video>`, `loading="lazy"` is Chrome-only (150+). Write `preload="none"` too: every engine then waits to fetch the video, though the `poster` still loads early where `loading` is missing. A script can't help here, because the poster is requested before any script runs.

## Why it works this way

- **The native element first.** Each panel enhances `<dialog>`, `<details name>`, popover, `<select>`, `<input type="range">` and the rest, and the page works without JS (tabs are a table of contents, a dialog still opens). A panel that rebuilds a control from `<div>`s would lose the platform's focus, forms and accessibility, and leave the page empty until JS runs.
- **The industry's patterns, not new ones.** Keys and ARIA follow WAI-ARIA APG; names follow Open UI where it has one (`focusgroup`, interest invokers, `closedby`). Someone who knows the platform already knows these panels.
- **Gap bridges are temporary.** Where an engine lacks a standard (`closedby`, `command`, `switch`, interest invokers), the panel copies the platform's behavior, checks for support where the engine lets it be checked, and is marked for removal once support lands. The markup you write is the standard one, so it keeps working when the bridge goes.
- **Native patterns get no panel.** Radio groups, spinbuttons, disclosures and the like are the platform's own: the table above says what to write instead of shipping code that does what the browser already does.
- **No look of its own.** Panels write state (ARIA attributes, `data-*`, custom properties such as `--slider-fill`); how it looks is your CSS. The only styles a panel sets are the ones it needs to work, such as visually hidden text for screen readers or `touch-action` for a gesture.
- **Everything is taken back.** When a panel's signal aborts, every attribute, role and style it wrote returns to what the server sent, so a segment can be swapped or re-attached without leftovers.
