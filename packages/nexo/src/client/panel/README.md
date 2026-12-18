# panel

Behaviors for markup that is already on the page: a panel is a plain function of `(el, { signal })` with typed params read from `data-*` attributes, and markup names it with `data-panel`. The core (`panel`, `emit`, `registry`, `attach`, `observe`, the parsers) imports nothing outside `panel/`, and `core.test.ts` checks it. The built-in panels also use the client's shared `motion/`, `settle/` and `focus/` internals (reduced motion, page speed, pointer tracking, waiting for animations, what is interactive and rendered), so those come along in a bundle that uses them.

## At a glance

```tsx
import { attach, panel, registry } from '@nexoamigos/nexo/panel'
import * as param from '@nexoamigos/nexo/panel/params'

const gallery = panel({
  params: { start: param.number(0), loop: param.boolean() },
  connect: (el, { start }) => ({ index: start, slides: el.querySelectorAll('li') }),
  events: {
    'click .next': (event, ctx) => show(ctx, ctx.index + 1),
    'click .prev': (event, ctx) => show(ctx, ctx.index - 1),
  },
})

const panels = registry({ gallery })

// Server markup, written by the same schema:
<section {...panels.markup({ gallery: { start: 2 } })}>…</section>
// → <section data-panel="gallery" data-gallery-start="2">…</section>

// In the browser, once for the page and again for each arrival:
attach(document.body, panels, { signal })
```

## Setup

- `@nexoamigos/nexo/panel` holds the core (`panel`, `emit`, `registry`, `attach`, `observe`) and the built-in panels of the [library](library/README.md). The parsers live in `@nexoamigos/nexo/panel/params`, meant for a namespace import (`import * as param`), so `number` never collides with another module's.
- Nothing connects at import. Call `attach` for the page, and for each part of the page that arrives later. With bridge: `arrivals((segment, run) => attach(segment, panels, run), { signal })`.

## panel

`panel({ params, events, connect })` returns a function with the same shape as omino's `ref`, so one panel works on server markup and in JSX:

- **`params`:** a schema of parsers. Each param is read from `data-<panel>-<key>` (`autoPlay` → `data-gallery-auto-play`).
- **`events`:** a map from `'<type> <selector>'` to a handler `(event, ctx, matched)`. The `event` is typed by the name in its key, looked up in the platform's map of events (`keydown` gets a `KeyboardEvent`, `toggle` a `ToggleEvent`, a built-in panel's `toast:dismiss` its `CustomEvent`); a name no map knows gets `Event`. One listener per event type sits on the panel's own element and matches the selector from the event's target, so children added later are heard too. A key without a selector (`'keydown'`) listens on the element itself. A key names the event that is listened to, as written. Only the first space ends the event type: the rest is the selector exactly as written, so `'click [data-label="a  b"]'` keeps its two spaces. In the browser, a selector it can't read (`'click ..next'`) throws where the panel is written, naming the key. An event that doesn't bubble (`focus`, `toggle`, `command`, `mouseenter`…) can be heard on the panel's element itself, but not with a selector, since it never reaches the element from below: such a key throws where the panel is written, saying the fix (`focusin` for `focus`, or a listener in `connect`). A handler that throws is reported, and the next one still runs.
- **`emit(el, name, detail)`:** a panel's own event, `<panel>:<verb>`, bubbling from `el` with its facts in `detail`. Declare it next to the panel, and listeners get it typed while `emit` refuses a name nobody declared or a detail of another shape:

  ```ts
  import { emit, panel } from '@nexoamigos/nexo/panel/core'

  declare global {
    interface GlobalEventHandlersEventMap {
      'gallery:change': CustomEvent<{ index: number }>
    }
  }

  emit(el, 'gallery:change', { index: 2 })
  ```

  An event with nothing to say is declared `CustomEvent<null>` and sent with `null`. Declaring an event is a type, so a page that imports a panel's file gets its events typed in every listener.

- **`connect(el, params, { signal })`:** free code when it connects. What it returns is `ctx` for the handlers, and only it makes one: a panel that declares a `ctx` type without `connect` is a compile error. Everything it adds should end with `signal`. `el` is an `Element`, since a panel may sit on SVG too: where you need an `HTMLElement`, check it (`if (!(el instanceof HTMLElement)) throw …`).
- **Write `connect` before `events`.** TypeScript reads the options in order: a handler written before a `connect` that takes parameters gets `ctx` typed as `void`.
- **A piece's panel lives in its own file** (`gallery.panel.ts`), apart from the piece's recipe and markup. The browser's bundle imports only that file, so it carries no glyph: a panel alone measured 2.5 KB, and the same panel in the file of a recipe 9.2 KB, since a bundler keeps a recipe made at the top of a file even when nothing uses it. Nexo's factories (`panel`, `registry`, `recipe`, `defineTokens`, `defineTheme`, …) are marked `/* @__NO_SIDE_EFFECTS__ */`, so Rollup, Rolldown and Vite drop such an unused call; Bun's bundler doesn't read that mark yet, and its own file is what works everywhere.

Three ways to connect it:

- `gallery(el, { signal })` uses the params' defaults.
- `gallery.with({ start: 2 })` passes already-typed values, with no parsing: `ref={gallery.with({ start: 2 })}`.
- From markup, `data-gallery-*` is read when `attach` connects it; that way is `attach`'s, not on the panel.

## Params

```ts
import * as param from '@nexoamigos/nexo/panel/params'

params: {
  start: param.number(0),
  loop: param.boolean(),               // presence is true; only "false" turns it off
  label: param.string('Gallery'),
  shots: param.json([], isStrings),     // isStrings: (value: unknown) => value is string[]
  mode: param.oneOf(['fade', 'slide'], 'fade'),
}
```

- A missing attribute gives the fallback. `json`'s check is what makes the value its type: JSON the check refuses is reported like any wrong value (`panel: gallery.shots: expected JSON that isStrings accepts, got "[1]"`). Each read gets its own copy of `json`'s fallback, so two panels never share one array.
- A wrong one is reported (`panel: gallery.start: expected a number, got "two"`) and the fallback stands, so the panel still works. Markup reports; code throws.
- Params are read once, when the panel connects. For a live value, pass a signal.
- Each parser writes too: `registry(…).markup` uses it to write server markup that reads back the same.

## registry, attach and observe

- `registry({ gallery, tabs })` gives the names markup uses, once. Its `markup({ gallery: { start: 2 } })` (one panel or several: `{ gallery: {…}, tabs: {} }`) returns the attributes as JSX takes them, typed by each panel's schema. A panel or a value given as `undefined` is not given, so it isn't written. `attach` and `observe` take a `registry()`, the one way to name panels for markup.
- `attach(root, registry, { signal })` connects every `data-panel` in `root`, `root` included. `data-panel="gallery tabs"` names several. Each connection gets a child of `signal`. An element already connected to a panel isn't connected again while that connection lives, also when a panel's own `connect` calls `attach` on its element. A panel that throws (the wrong element, a name the registry doesn't have) is reported and skipped: the rest of the page connects.
- `observe(root, registry, { signal })` is opt-in, for DOM that changes outside bridge. It attaches what is added and ends what is removed only after it is gone, so a panel gets no exit step (no leave animation). A removed element's panels end even if its `data-panel` was taken off after it connected. If a panel's `connect` ends `signal` while `observe` attaches, no observer is left running. bridge's segment lifetimes stay the main path.

## Why it works this way

- **A panel is a function of `(el, { signal })`.** It is the same shape as omino's `ref`, so one behavior serves server markup and JSX. A controller class with targets, values and actions would mean three conventions and a mini-language; a custom element changes the markup and learns of its removal only after the fact, too late for exits.
- **Events are a declarative map, delegated from the panel's element.** It reads at a glance, children added later are heard, and every listener ends with the signal. Binding each match directly misses nodes that arrive later.
- **Params are one `data-*` attribute per key, read by a typed schema.** One definition types the JSX and parses the markup. A single JSON attribute needs quoting and can't report which key was wrong.
- **`attach` is explicit.** You call it for the page and for what arrives, so where each behavior comes from is visible and it connects at once. A document-wide observer connects a microtask late, and detaches only after removal. `observe` exists for the rare page that changes outside bridge, and you start it yourself.
- **Everything ends with the signal.** A panel's listeners end with it, and the built-in panels also take back every attribute and style they wrote, so the markup is the server's again and a segment can be swapped or re-attached without leftovers. Your own `connect` follows the same rule by passing `signal` to what it starts.
