# bridge

Navigation in the browser, segment by segment. The server renders whole pages as always; bridge fetches the next one and swaps in only the segments that changed, so the page stays — its scroll, its state, its playing video. Without JavaScript everything still works: links are links, forms are forms.

## At a glance

```tsx
// server
const router = boat().get('/shelf/:n', (ctx) =>
  render(
    <html>
      <head>
        <script type="module" src={ctx.asset('/_nexo/bridge.js')} />
      </head>
      <body>
        <h1>Arcade</h1>
        <Segment name="shelf">
          <a href={`/shelf/${Number(ctx.params.n) + 1}`}>next</a>
        </Segment>
      </body>
    </html>,
    { only: segmentsOf(ctx.url) },
  ),
)
keep({ router }).use(bridge())
```

```text
GET /shelf/1                 → the whole page, as without bridge
GET /shelf/2?_segment=shelf  → <div data-bridge-segment="shelf"><a href="/shelf/3">next</a></div>
```

A click on "next" asks for the second URL and replaces only the shelf; the heading, the scroll and anything playing stay. Without JavaScript the same link loads the whole page.

## Setup

```ts
// server
import { bridge, segmentsOf } from '@nexoamigos/nexo/bridge'
import { render, Segment } from '@nexoamigos/nexo/omino'

keep({ router }).use(bridge())                                  // brings its script, /_nexo/bridge.js
router.get('/shelf/:n', (ctx) => render(<Shelf />, { only: segmentsOf(ctx.url) }))
```

```tsx
// page
<script type="module" src={ctx.asset('/_nexo/bridge.js')} data-bridge-track />
<Segment name="shelf">…links and forms…</Segment>
```

`bridge()` brings its script to the server's own: keep serves it as it serves the app's `scripts` (bundled when the server starts, and a broken one stops the start), and windmill's build builds it with them, under a hashed name, with its `integrity` on a built page. So the page names it as any script, with `ctx.asset('/_nexo/bridge.js')`: the path itself in development, the build's URL in production. A built page that writes the path itself stops the build: in production only `ctx.asset`'s URL exists.

**Start bridge once per page, in one script.** A page with no script of its own loads the served `/_nexo/bridge.js`, which starts bridge for the page's life. A page that uses bridge from its own code (`visit`, `arrivals`) does one of two things:

- an import map that sends `@nexoamigos/nexo/bridge/client` to `ctx.asset('/_nexo/bridge.js')`, so the served script and your code are one module and one bridge;
- or a bundled client entry that calls `start({ signal })` itself, and no served script.

Importing `bridge/client` starts nothing. While bridge runs, `<html>` carries `data-bridge-started`, so a second `start` from any script throws. `visit`, `reload`, `prefetch` and `arrivals` in a script where bridge isn't started throw, saying how to start it.

```ts
// a bundled client entry
import { arrivals, start } from '@nexoamigos/nexo/bridge/client'

start({ signal: new AbortController().signal })
arrivals((segment, run) => attach(segment, panels, run), { signal })
```

A `<Segment name="shelf">` is a region of the page that can be replaced on its own (`data-bridge-segment="shelf"` in the HTML). A link or form inside one is fetched with `?_segment=shelf` — a plain URL you can paste or `curl` — and `render`'s `only` answers with those segments alone. Names may not start with `_`.

## Attributes

Every attribute is inherited: its own value, else the closest ancestor's. `data-bridge-target="_top"` on `<html>` turns the whole site into full-page swaps; `_none` on a section leaves its links to the browser.

| Attribute                    | Values                                                | What it does                                                                                                                                                                                                                             |
| ---------------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `data-bridge-segment`        | a name                                                | A region that can be replaced on its own (`<Segment>` writes it).                                                                                                                                                                        |
| `data-bridge-target`         | names (`"shelf, counter"`), `_top`, `_none`           | What a link or form replaces. Unset: the segment it sits in; outside every segment, the browser.                                                                                                                                         |
| `data-bridge-twin`           | —                                                     | On a segment: refreshed by every response that carries it (a counter).                                                                                                                                                                   |
| `data-bridge-history`        | `push`, `replace`, `none`                             | Record the URL. A whole page pushes by default; segments record nothing; `none` records nothing.                                                                                                                                         |
| `data-bridge-scroll`         | `top`, `keep`, `target`                               | After the swap. A whole page starts at the top, at once whatever the page's `scroll-behavior` (as a native navigation); a segment keeps the scroll; `target` follows the page's CSS. A `#hash` in the link wins.                         |
| `data-bridge-swap`           | `replace`, `append`, `prepend`                        | The new content in place of the segment, or inside it after or before the old (infinite lists).                                                                                                                                          |
| `data-bridge-focus`          | `auto`, `keep`, `autofocus`, `target`, `none`, a name | Where the focus goes. `auto`: the hash's element, else kept by id, else `autofocus`, else the new segment if the old one had it.                                                                                                         |
| `data-bridge-transition`     | bare, types (`zoom slide`), `false`                   | Snapshots: wrap the swap in a View Transition with these types (and the direction). `false` keeps the change live.                                                                                                                       |
| `data-bridge-fail`           | a name, `_none`                                       | The segment that shows error responses instead of the target; `_none`: none, whatever an ancestor says.                                                                                                                                  |
| `data-bridge-busy`           | a name, `_none`                                       | Another segment marked `aria-busy` while loading: a global indicator; `_none`: none.                                                                                                                                                     |
| `data-bridge-src`            | a URL of this site                                    | On a segment: fills itself from there, when `data-bridge-load` says. A URL on another site is reported and asked nothing.                                                                                                                |
| `data-bridge-load`           | `viewport`, `eager`                                   | A link followed, or a segment filled, when it comes into view or at once.                                                                                                                                                                |
| `data-bridge-prefetch`       | `tap`, `hover`, `viewport`, `eager`                   | The page brought ahead of the click, at low priority (but `tap` and `hover`, whose click is about to use it, joining that very request). Links left to the browser get Speculation Rules instead (`eager` is the browser's `immediate`). |
| `data-bridge-prefetch-delay` | milliseconds                                          | How long a hover waits (80). `0` brings at once.                                                                                                                                                                                         |
| `data-bridge-retry`          | `false`                                               | A POST that got no response is NOT sent again (by default it is, once, under its `Idempotency-Key`).                                                                                                                                     |
| `data-bridge-hex`            | a URL                                                 | A marker on a long page: the topmost visible one gives the address bar its URL. A segment can be one itself.                                                                                                                             |
| `data-bridge-track`          | —                                                     | On a head asset: when it changed between deploys, the page comes the browser's way, not swapped.                                                                                                                                         |

While a request runs, its targets carry `aria-busy="true"` and the link or form `data-active`.

## What the page hears

DOM events that bubble, so `document.addEventListener` hears them all. `bridge:fetch`, `bridge:swap` and `bridge:fail` fire on the trigger (the link, the form, the lazy element); `bridge:swapped` on each segment that just arrived; `bridge:cancel` on the trigger of a request a later one (or the caller's signal) took over; `bridge:transition` on the trigger as the change of view starts (see Changes of view). Each `detail` is typed in `BridgeEventDetails`, exported with the client, and every event is declared in the platform's `GlobalEventHandlersEventMap`, so a listener gets it typed with no cast: `document.addEventListener('bridge:swapped', (e) => e.detail.url)`, and so does a panel's `events` map. `BridgeEvent<'bridge:swapped'>` names one where a type is needed.

| Event               | `detail`                                                            | `preventDefault()`                                      |
| ------------------- | ------------------------------------------------------------------- | ------------------------------------------------------- |
| `bridge:fetch`      | `url`, `method`, `targets`                                          | Nothing happens; the handler owns it.                   |
| `bridge:swap`       | `page`, `url`, `status`, `targets`, `swap()`                        | The swap is handed over: call `detail.swap()` yourself. |
| `bridge:swapped`    | `url`, `name`, `signal` (the segment's lifetime)                    | —                                                       |
| `bridge:leave`      | `waitUntil(promise)`: exits to wait for before the segment goes     | —                                                       |
| `bridge:fail`       | `url`, `method`, `error`; `page`, `status` once there is a response | The page is left as it is.                              |
| `bridge:transition` | `transition`, `types`, `direction`, `from`, `to`                    | —                                                       |
| `bridge:cancel`     | —                                                                   | —                                                       |

Swapped content never runs scripts: client code lives in modules that listen for `bridge:swapped`.

## Segment lifetimes

Every segment has a lifetime, an `AbortSignal`, nested as segments are: an outer segment replaced ends the inner ones. Before a segment goes, `bridge:leave` fires on it and what its listeners hand `detail.waitUntil()` is awaited (at most 4 s); then its signal aborts, then it's replaced. `arrivals` runs code for every segment on the page now, innermost first and the page root last, and for each one that arrives later, so a module that starts late misses nothing:

```js
import { arrivals } from '@nexoamigos/nexo/bridge/client'

arrivals((segment, run) => attach(segment, registry, run), { signal })
```

An element with `data-bridge-persist` and an `id` is carried over when the incoming content has its copy: the element itself, with its own lifetime; the copy takes its place in what leaves, so a page kept as it was left has it again when it comes back. The new content goes in beside the old first, so the element is moved with `moveBefore`, which keeps its state: an iframe doesn't reload, an animation doesn't restart, the focus stays. A browser without `moveBefore` (Safari, for now) takes it out and puts it back, which resets that state. The CSS omino names that a response brings — each component's (`<style data-scope-for>`) and the page-wide sheets (`<style data-sheet>`) — becomes the document's as constructed sheets (`document.adoptedStyleSheets`), one per name whatever nonce it came with; with other CSS under a name, the arriving one takes its place. An app's own `<style>` in the head of a page, one omino didn't name, is taken as a page-wide sheet known by its CSS: when the heads are compared, bridge keys it by a hash of its text (the same CSS the same key) and writes nothing on the element, so it comes in adopted, stays while the next page has it too, and leaves with the page that brought it; its `media` stays its condition (an `@media` around its CSS). A sheet that starts with an `@import` can't come in adopted (a constructed sheet drops its imports, with only a warning in the console): that swap fails and the page is loaded whole, so it looks as it does when entered directly; write the import as a `<link rel="stylesheet">` to keep the swap. The markup bridge brings counts as a user of the page-wide sheets its response lists, for its segment's or its page's life, in the same count omino keeps for a `withRules` sheet: a component that used one and ends doesn't take it from that markup, and a whole page never drops a sheet a living component still uses (one inside a persisted element). A relative `href` in a new page's head is that page's (its URL, or its `<base>`), so a stylesheet never loads from the page being left.

## From a script

The script the page loads exports the same thing links do, with the attributes' own words:

```ts
import { visit, reload, prefetch } from '@nexoamigos/nexo/bridge/client' // through the page's import map, below

await visit('/es/arcade/anio/1985', {
  target: 'shelves',
  history: 'push',
  scroll: 'target',
})
await reload('counter') // this page again, that segment
await prefetch('/es/arcade', { target: '_top' })
```

`visit` resolves once the content is in and rejects when bridge stopped (a cancelled event, a later request, its `signal`, even while it waits for a prefetch it joined) or left the page to the browser; `prefetch` rejects on a wrong option, as `visit` does, and asks at low priority. Without `target`, a visit is the whole page; with `from: element`, it behaves like a link placed there. What you leave out is read from the markup around `from` (the body by default), as a link there would read it, so site-wide attributes on `<html>` count; `null` says none on purpose (`history: null` records nothing, `fail: null` shows errors in the target), whatever the markup says. The page's import map sends the package name TypeScript knows to the script the page loads:

```tsx
<script type="importmap" nonce={ctx.nonce}>
  {JSON.stringify({
    imports: {
      '@nexoamigos/nexo/bridge/client': ctx.asset('/_nexo/bridge.js'),
    },
  })}
</script>
```

## Caching, history, fallbacks

- **One cache** of fetched pages, keyed by URL and segments, read by prefetch, twins and back/forward. Fresh for the response's `max-age` (60 s when unsaid; `no-cache` is stale at once); errors and `no-store` are never kept. Going back, a stale page is shown at once and asked again with its `ETag` behind. Any POST drops the whole cache.
- **Back and forward** swap the segments again; every entry remembers its scroll, put back at once as the browser's own return does. A `#hash` jump the browser made is adopted, and so is an entry whose state under bridge's key isn't bridge's shape (another script's, another version's). A return that didn't arrive (it failed, it was cancelled) leaves what the page shows as it is, so the next one starts from there.
- **The tab's title** follows a change of page by segments too: `render`'s `only` answers with the page's `<title>`, and bridge gives it to the tab before it records the entry (and on a return), so the history shows each page by its name. A response with no title leaves the tab's as it is.
- **Segments inside segments** are one place for requests: asking for one cancels what runs on the other, outer or inner, so an older answer never covers a newer one.
- **A page left by a whole-page swap is kept as it was**: its body, the element itself — what arrived from other URLs, what was typed — with its `<html>` attributes and head, title included. Going back or forward to it puts it back with no request, and its segments arrive again (`bridge:swapped`, `arrivals`) with new lives. What waits to come into view (`viewport` loads and prefetches) stops being watched when its segment or page leaves, and is watched again when the page comes back. At most 10 are kept, the oldest let go (that one is asked for again); any POST lets them all go, with the cache. A kept page doesn't see a deploy, as with the browser's own back/forward cache: the next page fetched does.
- **No response to a GET**: the browser loads the URL itself. **No response to a POST**: sent once more under the same `Idempotency-Key` (keep answers it once), then `bridge:fail` and the form stays. **A response without the segment**: an error page stays in context (its `<main>` into the target); a successful one lands as the whole page. **A response whose swap breaks** lands the same way, and is never sent again.
- **This site only**: bridge asks its own origin (`fetch` with `mode: 'same-origin'`), so a redirect to another site is no response at all, even when that site allows it (CORS): its HTML never comes into the page. A GET is then loaded by the browser, which follows the redirect itself; a POST fails as above. A form whose answer redirects to another site (a payment, a sign-in handoff) is the browser's: mark it `data-bridge-target="_none"`.
- **Forms** are sent as the browser would: a relative action from the page's `<base>`, a file field URL-encoded as its name, a button's empty `formmethod` as GET. A `text/plain` form is left to the browser.
- **Under a Content Security Policy**, `script-src` needs `'inline-speculation-rules'` for the prefetch rules bridge writes inline. The policy the browser enforces is the first page's, for the whole visit, and bridge works within it: the styles a response brings are adopted as constructed sheets, which a policy doesn't block (an inserted `<style>` would carry another answer's nonce, or a hash the first page's policy doesn't list); a whole page drops the page-wide sheets the new one doesn't list (a component's CSS stays: it reaches only its own markup), and a page kept for the back button keeps its sheets to bring them again. A policy `<meta>` (a built page's) is never merged: browsers keep enforcing one once it was read, even taken out, and each one added would narrow the policy for good. Heads are compared without `nonce` and `integrity`, which differ between answers that name the same file. Chromium may report the inline styles of a page bridge reads (DOMParser) as violations, against the document and not an element; nothing is blocked (Chromium bug 40731171, fixed upstream).

## Changes of view

bridge is a view manager: the current view leaves, the next one enters. While it happens — from before the leave until the entry ends — `<html>` carries `data-bridge-direction` (`forward`, `back`, `replace`) and `data-bridge-types`, so CSS can choose in every browser, the exit included.

- **Live** (the default): the leaving segment gets `data-exiting` (and `inert`, focus moved out) and its CSS animations are awaited before the swap; the new one has `data-entering` until its animations end — omino's rule. Endless animations (a busy spinner, a pulsing badge) are not awaited: they are no exit or entry. A navigation cancelled during its leave puts the segment back as it was, its focus and its own `inert` included.
- **Snapshots** (`data-bridge-transition`, on a link, a segment, or the `<html>` of the page that arrives): the swap runs inside `document.startViewTransition`, with the direction and the types as View Transition types where the browser has them (`:active-view-transition-type(back)`).

```css
@keyframes out {
  to {
    opacity: 0;
  }
}
[data-exiting] {
  animation: out 200ms;
}
html[data-bridge-direction='back'] [data-entering] {
  animation: from-left 300ms;
}
```

`bridge:transition` fires before the change with `{ transition, types, direction, from, to }` — `transition` is the `ViewTransition` with snapshots (it fires as that starts), `null` when live (it fires before the leave; if the navigation is then cancelled during the leave, `bridge:cancel` follows on the trigger and the `<html>` marks go). theater gives it a curve and the page's speed without bridge importing it:

```js
document.addEventListener('bridge:transition', (event) => {
  if (event.detail.transition)
    animateView(event.detail.transition, { spring: { duration: 500 } })
})
```

## Why it works this way

- **The server renders whole pages; the browser swaps parts of them.** Every URL answers with a real page, so links, forms, `curl` and search engines work with no JavaScript at all, and bridge is a layer you add, never a requirement. A client that renders the page itself (hydration) was set aside: it needs the same code twice and a page that is blank until the JS runs.
- **Started where you write it, once.** Importing bridge starts nothing; the served script or your entry calls `start`. Starting on import put a second copy of bridge on a page that both loaded the script and bundled an import, and every click was followed twice, with two caches and two histories; segments' lives kept by one copy were ended by the other. The `<html data-bridge-started>` mark makes that mistake an error you see.
- **A segment is named in the HTML, not chosen with a selector.** `data-bridge-segment="shelf"` and `data-bridge-target="shelf"` say what changes in words a reader can follow, and the same names travel in the URL (`?_segment=shelf`) so the server can answer with just those parts. Any server works: without `only`, bridge cuts the segment out of the whole page.
- **One rule for every attribute: inherited from the closest ancestor.** Set `_top` on `<html>` and the site swaps whole pages; set `_none` on a section and its links stay the browser's. No second mechanism for site-wide settings.
- **bridge injects no CSS, no progress bar and no script into what it swaps.** It marks the state (`aria-busy`, `data-active`, `data-exiting`, `data-bridge-direction`) and your CSS shows it. Client code lives in modules that listen for `bridge:swapped` or use `arrivals`, so nothing runs from swapped HTML.
- **One focus chain for every page change.** `data-bridge-focus="auto"` (the `#hash`'s element, else the focus kept, else `autofocus`, else the document's start when the focus left with the old content) is the same chain boat's client router follows after a navigation, so a keyboard or screen reader user lands in the same place whichever module changed the page.
- **Every step is an event you can take over.** `bridge:fetch`, `bridge:swap` and the rest can be cancelled or handled, so a case bridge doesn't cover goes back to the platform instead of needing a new option.
- **Changes of view are live by default.** The leaving content gets a mark and its CSS animation is awaited in every browser, Firefox included. View Transitions are opt-in, because they snapshot the page and freeze what was moving.
- **A page left whole is kept, not asked for again.** What a page gathered from other URLs (shelves that arrived with the scroll) can't come back from its own URL, and a page that answers `no-store` would be fetched again anyway; without JavaScript the browser's back/forward cache keeps it all, so bridge keeps the page too, live, not a copy, as Turbo keeps its snapshots. What runs per segment ended when the page left and starts again when it comes back, so a kept page costs memory, not work.
- **A form is sent again only when keep can answer it once.** The `Idempotency-Key` lets keep replay the first answer, so a lost response never means a double order.
