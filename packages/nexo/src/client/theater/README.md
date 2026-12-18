# theater

Motion for Nexo: one `animate` for elements and values, springs, sequences, scroll, layout moves, drag and pinch, with the page's speed and reduced motion built in. There is no `theater()`: nothing to start, only pieces.

## At a glance

```ts
import { animate, inView, stagger, tween } from '@nexoamigos/nexo/theater'

const controller = new AbortController()
const { signal } = controller

// An element runs on the browser's own animations (WAAPI)
animate(
  cover,
  { opacity: [0, 1], translate: ['0 24px', '0 0'] },
  { spring: { bounce: 0.2 }, signal },
)

// A list, one after another from the middle
animate(
  covers,
  { opacity: [0, 1] },
  { delay: stagger(50, { from: 'center' }), signal },
)

// A number runs on theater's frame loop and is written where you say
animate([0, 1200], (n) => (count.textContent = String(Math.round(n))), {
  duration: 800,
  signal,
})

// Each visit to the viewport gets its own signal: what it started stops when it leaves
inView(
  shelf,
  (entry, visit) => {
    animate(
      shelf,
      { scale: [1, 1.02] },
      { iterations: Infinity, direction: 'alternate', signal: visit.signal },
    )
  },
  { amount: 0.3, signal },
)

// A value that lives over time: each set() animates from wherever it is now
const size = tween(cover, { scale: 1 }, { spring: { duration: 300 } })
cover.onpointerenter = () => size.set({ scale: 1.05 })
cover.onpointerleave = () => size.set({ scale: 1 })

// Leaving the page: everything above stops where it is
controller.abort()
```

## Setup

Every piece has its own import path, so you load only what you use: `@nexoamigos/nexo/theater/animate`, `@nexoamigos/nexo/theater/scroll`, … The index `@nexoamigos/nexo/theater` lists them all. Two pieces run beside the browser in a Playwright test and are imported by their own paths only: `@nexoamigos/nexo/theater/test-clock` and `@nexoamigos/nexo/theater/flashes`.

Every piece takes a `signal`: aborting it stops what the piece started. Nothing runs at import.

**CSS or theater.** A motion the page can run alone stays in CSS: a hover, a transition between two states a class or attribute switches, a spinner, an entrance on load (its `@keyframes` in a sheet of your own; see glyph's README). theater is for what JS decides: a sequence of several parts, values that aren't CSS (a canvas, a sound), the scroll, gestures, and anything you pause, seek or reverse. Both wait the same: omino's exits, bridge's leaves and `finished` wait for CSS animations too.

## animate

`animate(targets, keyframes, options)` is a journey from A to B. It returns the shape of WAAPI's `Animation` (`play`, `pause`, `reverse`, `finish`, `cancel`, `currentTime`, `playbackRate`, `finished`) on both engines.

- **The target decides the clock.** An element, or a list of them (`NodeList`, array), runs on WAAPI: transforms and opacity on the compositor, and `getAnimations()` sees it, so omino's exits and bridge's leaves wait for it. A value (a list of numbers and a function, or anything with `set`, such as a signal) runs on theater's own `requestAnimationFrame` loop. The curve is the same on both.
- **Keyframes** are WAAPI's two native forms: a property-indexed object (`{ opacity: [0, 1] }`) or a list of frames. There are no selector strings: write the `querySelectorAll` line yourself. An item of a list that is no element throws, naming where it is, before any animation starts.
- **Options:** `duration` (ms, 300), `delay` (ms, or a function of `(index, count)` on a list, such as `stagger(…)`), `easing` (a CSS string or a function, `ease`; every target ends where its easing ends, so `linear(0, 1, 0)` comes back to the start on a value as on an element), `spring` (with neither `easing` nor `duration` beside it: a spring's duration goes inside it, `spring: { duration }`; its two forms, `{ duration, bounce }` and `{ stiffness, damping, mass }`, don't mix), `iterations`, `direction`, `repeatDelay`, `reduce`, `signal`. Each target adds its own, and the types refuse the rest: an element takes `composite` and `fill` (`ElementAnimateOptions`), a value `inertia` (`ValueAnimateOptions`). In a sequence, an element's segment takes its options but `fill` (`ElementSegmentOptions`), a value's its own (`ValueSegmentOptions`), a nested sequence only where it goes and how it repeats (`SequenceSegmentOptions`: `with`, `at`, a number `delay`, `iterations`, `direction`, `repeatDelay`), and a function only where it goes (`CallSegmentOptions`). Every segment takes `with` and `at`. Lists (keyframe numbers, a sequence) may be `readonly`, `as const` included: nothing changes them.
- **Delays on a list:** `delay` takes any function `(index, count) => ms`, so a wave is a line of your own: with tiles in 8 columns, `delay: (i) => ((i % 8) + Math.floor(i / 8)) * 40` runs a diagonal wave from the top left. `stagger(each, { from, start })` covers the usual ones: `each` ms per place, counting from `'first'`, `'last'`, `'center'`, `'edges'` or an index. With `grid: [columns, rows]` the list is a grid in reading order, and each cell waits `each` ms per cell of distance from `from` (`'first'`, `'last'` — the list's last element, which a grid it doesn't fill has before its last cell — `'center'` or a cell's index), straight across: `stagger(30, { grid: [8, 4], from: 'center' })` ripples out from the middle. `axis: 'x'` counts only the columns between, `axis: 'y'` only the rows, so a grid can sweep as columns or as rows. Columns and rows are whole numbers from 1, and an index a cell of the grid; anything else throws.
- **`repeatDelay`** (ms) rests between one time through and the next, holding where that one ended, as gsap's: with `direction: 'alternate'` it rests at both ends, and there is no rest before the first or after the last. The rest is part of the animation's time (`currentTime`, `finished`, speed). WAAPI has no rest, so an element's easing is written as a `linear()` with the rest inside each iteration.
- **What you see stays.** On finish the last value is written inline and the WAAPI animation retired; on abort it stays where it was; only `cancel()` goes back to the start. Inline values beat class rules: remove them (`style.removeProperty`) when a class should rule again.
- **`fill` decides the delay.** During its `delay` an element shows its own style, not the first frame, unless `fill` (WAAPI's `'none'`, `'backwards'`, `'forwards'`, `'both'`) holds it: `'backwards'` or `'both'` show the first frame while it waits, so a card that falls in on its turn stays hidden until then. `'forwards'` is the default. The end always stays (what you see stays): `fill` only decides the delay, so `'none'` behaves as `'forwards'`. Any other value throws, naming the four. A sequence already holds each element's first frame before its place (it runs them with `'both'`), so `fill` is a TS error on a sequence and on its parts, as on a value, which has no frame to show.

## animateElements

`animateElements(targets, keyframes, options)` (`@nexoamigos/nexo/theater/animate-elements`) is `animate` for elements only, on the browser's own WAAPI and nothing else: the same `Animation` shape back, the same speed below the element and reduced motion, and what you see stays, as with `animate`: its end is written inline when it finishes, an abort leaves it where it is, and only `cancel()` goes back to the start. Its options are the ones WAAPI runs as they are: `duration`, `delay` (ms, or a function of `(index, count)`, so `stagger(…)` works), `easing` (a CSS string), `iterations`, `direction`, `fill`, `reduce` and `signal`. `fill` works as in `animate`: without `'backwards'` (or `'both'`) an element shows its own style during its delay, while `animate`'s sequence holds the first frame, so moving a sequence of elements to `animateElements` with delays takes `fill: 'backwards'`. A value target, a sequence, `spring`, `repeatDelay` and a function easing are TS errors: they need theater's own curves and clock, which this piece leaves out.

`calls: [[ms, fn], …]` runs functions at their time on the same clock: `ms` counts from the animation's start, its `delay` included, and is divided by the speed as the rest. A layer that fades out tells the page it can show itself as the fade starts, and is removed at its end:

```ts
animateElements(
  layer,
  { opacity: [1, 0] },
  {
    duration: 300,
    calls: [
      [0, () => page.show()],
      [300, () => layer.remove()],
    ],
  },
)
```

Each call is an empty WAAPI animation on the first element, part of the same group, so it follows what the elements follow: speed, `pause()` and `play()`, testClock, and `finished` resolves after the last call ran. They follow the rules of `animate`'s function segments: a call runs only moving forwards, never after `reverse()` nor on a seek (`currentTime`; a seek back before it leaves it to run when the clock passes it); `finish()` runs the ones still to come at once, in order; `cancel()` and an abort run none; one that throws is reported (`reportError`) and the others still run. Each runs once, at its time from the start, so `calls` takes `iterations` 1 only (TS and a throw say so): WAAPI's delay comes once, and a call would have no single time in a repeat. For functions on every time through, use `animate` with a sequence. Under reduced motion a call keeps its time, as what still animates does; with `reduce: 'jump'` all run at once, in order. With `calls`, one element gives a group back, not its `Animation`. An `ms` that is not a finite number from 0, or an entry that is not `[ms, function]`, throws saying so.

Pick it for a panel or a page script that only moves elements and should stay small: alone it is about 5.9 KB minified (2.5 KB gzip), 7.1 KB (3.0 KB gzip) with `stagger`, where `animate` alone is about 37 KB (12.8 KB gzip), almost all of it sequences, springs and values. Pick `animate` when the same script needs any of those, or a function easing: then the elements' part costs nothing more.

## tween

`tween(target, initial, options)` is a value that lives over time. Each `set(next)` is exactly `animate` from where it is now to `next`, and returns that animation. A spring keeps the speed it had, so a new target in the middle doesn't jolt. `follow(source, { reactivity, …, signal })` is a signal that follows another through a tween. The signals library arrives as `reactivity` (`import * as connector from '@nexoamigos/nexo/connector'`): theater imports none. Its `signal` is required: the watch on `source` lives until it aborts.

## Curves: easings and springs

- `easing` takes any CSS easing (`'ease-out'`, `cubic-bezier(…)`, `steps(…)`, `linear(…)`) or a function `t → t`. The families `backIn`/`backOut`/`backInOut`, `bounce…`, `circ…`, `cubic…`, `elastic…`, `expo…`, `quad…`, `quart…`, `quint…`, `sine…` are Robert Penner's; `backWith(overshoot)` gives the three back ones pulling back by an overshoot of your own (1.70158 by default, gsap's `back.out(1.7)` is its `backOut` at 1.7), and `elasticWith(amplitude, period)` the three elastic ones with gsap's amplitude and period (1 and 4/13 by default, Penner's; gsap's `elastic.out` is `elasticWith(1, 0.3).elasticOut`, its `elastic.inOut` `elasticWith(1, 0.45).elasticInOut`); `out(fn)` and `inOut(fn)` build the other forms of your own. A function easing is sampled into CSS `linear()` for WAAPI.
- One easing per stretch (gsap's `easeEach`) is a sequence of segments, each with its own: `animate([[[0, 80], y, step], [[80, -10], y, step], [[-10, 0], y, step]])` with `step = { duration: 500, easing: cubicInOut }`.
- A throw under gravity (gsap's `Physics2D` without friction) is time run straight through a value and the formula written where it is read: `animate([[0, 2], (t) => { ball.x = x0 + vx * t; ball.y = y0 + vy * t + (gravity * t * t) / 2 }, { duration: 2000, easing: 'linear' }]])`.
- `spring` is either how it looks, `{ duration, bounce }` (500 ms and no bounce by default), or how it's built, `{ stiffness, damping, mass }`. Both run the same oscillator, and its duration is computed.
- `inertia` (on values; elements get it through `drag`) is a fling from a `velocity`, with `power`, `timeConstant`, `bounds` that spring back at the `edge`, and `snap` points. It rests once it is within `restDelta` of its end and slower than `restSpeed`, bounds or not. An option given as `undefined` takes its default; a `velocity`, `power` or snapped target that is no finite number, or a `restDelta` or `restSpeed` that isn't above 0, throws naming it.

## Sequences

`animate([segment, segment, …], { iterations, direction, signal })` plays segments one after another. A segment is `[targets, keyframes, options]`, `[numbers, fn, options]`, a nested sequence, or a function to run, `[fn]` or `[fn, { with, at, delay }]`; a string is a label.

- With no position, a segment starts when the one before it ends.
- `with: 'previous'` starts it together with the one before; `with: '<label>'` at the label.
- `delay` shifts it from that place (negative: earlier); `at` is an absolute time.
- The whole sequence pauses, seeks, reverses and settles as one. Its element parts are settled once every part has ended or failed: a value part whose write throws doesn't leave the others' animations behind.
- A function segment takes no time and only a place's options: `animate([[door, open], 'opened', [creak], [light, on, { with: 'opened' }]])`, `[creak, { with: 'opened', delay: 100 }]`. It runs when the sequence's own time reaches its place moving forwards, as gsap's `timeline.call` and anime.js's `call`: on each time through with `iterations`, but never on the way back (`reverse()`, `alternate`'s backward times through) nor on a seek (`currentTime`); when the sequence jumps to its end (`finish()`), the ones still to come run, in order. A nested sequence's run on each of its own forward times through. It runs on theater's frame, so up to a frame after its moment (one at the very start runs as `animate` starts the sequence): a sound that must start exactly on the beat is scheduled with the audio module's `when`. A function that throws is reported (`reportError`), and the sequence goes on.
- `iterations` (`Infinity` loops) and `direction` (WAAPI's, `alternate` plays every other time backwards) repeat the whole sequence as one, as a group's children do in Web Animations Level 2: each time through starts over. `repeatDelay` rests between times through, as `animate`'s does, and `delay` waits before the whole sequence starts (both count in its `currentTime`). An element part waits in its first state before its place and holds its end; a value part writes from its place on and holds its end, so two parts can move one value one after the other. Once the clock leaves a value part behind (a new time through, the way back of `alternate`, a seek back), it writes its start once, the later parts first, so an earlier part moving the same value ends on top, and a seek back shows what playing there shows. gsap's timeline does both the same. A nested sequence takes `iterations`, `direction` and `repeatDelay` in its own options: `[[shake, glow], { iterations: 3 }]`. `duration` is one time through. Each element part runs for the whole sequence, its easing worked out as a `linear()` with a stop every 10 ms where it moves. A keyframe's own `easing` (from that frame to the next, as in WAAPI) is kept as written and applies inside the part's easing, unsampled.

## Drawing after theater

`afterAnimations` is a frame source for line's `ticker`: its ticks run last on theater's frame loop, after every value is written, by animations and by the scroll. `ticker(() => draw(), { signal, source: afterAnimations })` draws, each frame, what theater wrote in that same frame. On its own `requestAnimationFrame` a ticker may run before theater (an animation started after it asks for its frame later), and draw the frame before.

## In a worker

Values, sequences of values and functions, value `tween`s, `afterAnimations` and the frame loop run in a dedicated worker, on the worker's own `requestAnimationFrame`, with the same code as on the page. Elements animate only on the page (WAAPI): in a worker an element target throws, saying so. The rest of theater listens to the page (scroll, view, pointer) and stays there.

A worker has no `<html>` and no `matchMedia`, so the page forwards its speed and the visitor's motion preference as plain messages, and the worker follows them:

```ts
// page
const offscreen = canvas.transferControlToOffscreen()
worker.postMessage({ canvas: offscreen }, [offscreen])
forwardMotion(worker, { signal })

// worker, when it starts
followMotion(self, { signal })
animate([0, 1], (t) => (logo.alpha = t), { duration: 300 }) // at the page's speed
```

- `forwardMotion(worker, { signal })` posts `{ type: 'theater:motion', speed, reduced }` now and each time either changes: `speed` is the `--theater-speed` that reaches `<html>`, read again on every change of `<html>`'s attributes (its `style`, so `setSpeed(document.documentElement, …)`, and a class or `data-` attribute a rule reads); `reduced` is `prefers-reduced-motion`, watched through its media query. A custom property has no change event: a stylesheet added or changed later reaches the worker with `<html>`'s next change.
- `followMotion(self, { signal })` makes theater in that worker use what the page posts: `animate` on values and sequences runs at that speed, and `reducedMotion()` and `reduce: 'jump'` follow that preference. Until the first message it is speed 1 and no reduced motion. It listens from the moment it is called: call it when the worker starts, or start `forwardMotion` after the message that makes the worker call it.
- Your own `onmessage` sees those messages too: skip the `theater:` ones. Aborting either signal stops it: the page posts nothing more, the worker hears nothing more and keeps what it last heard.

## Speed and reduced motion

- **Speed** is one inherited CSS custom property, `--theater-speed`. `setSpeed(document.documentElement, 0.5)` makes everything below half as fast; `speedOf(el)` reads it. Durations are divided by it, in theater, in bridge's view changes, and in your CSS: `transition: opacity calc(300ms / var(--theater-speed, 1))`.
- **Reduced motion** follows WCAG 2.3.3: under `prefers-reduced-motion: reduce`, what moves jumps to its end; opacity and colour still animate. What moves is what WCAG's Understanding for 2.3.3 calls motion animation, an element that "moves into place or changes size" or changes its perceived shape: where it sits and how it turns (`transform`, `translate`, `scale`, `rotate`, `zoom`, `transform-origin`, `perspective`, `perspective-origin`, `top`, `right`, `bottom`, `left`, `inset` and its longhands, every `offset-*` that moves it along a path); its size and its text's (`width`, `height`, their `min-` and `max-`, `inline-size`, `block-size`, `aspect-ratio`, `font-size`, `line-height`, `letter-spacing`, `word-spacing`); the room it takes (`margin`, `padding`, `gap`, `row-gap`, `column-gap`, `flex`, `flex-basis`, `flex-grow`, `flex-shrink`, `grid-template`, `grid-template-columns`, `grid-template-rows`: an accordion opening on `grid-template-rows` changes size); its shape and edges (`border-radius`, `border-width`, their longhands, `clip-path`, `outline-width`, `outline-offset`, `stroke-width`); what is drawn inside it and where (`object-position`, `background-position` and its `-x`/`-y`, `background-size`, `mask-position` and its `-x`/`-y`, `mask-size`: a background that slides is a parallax); an SVG shape's geometry (`d`, `r`, `rx`, `ry`, `cx`, `cy`, `x`, `y`); and a filter that blurs (WCAG's errata took blur out of the exceptions). Keyframe `offset`s stay where they are (they place frames, they move nothing), and CSS `offset` (moving along a path), which WAAPI writes `cssOffset`, jumps. `reduce: false` marks an essential animation; `reduce: 'jump'` makes a whole animation jump, such as a value that moves something; a signal already aborted stops it before it writes anything, jump or not. `reducedMotion()` reads the preference now.
- `finished(el, { name, subtree, signal })` waits for an element's CSS and WAAPI animations to end, at their real pace: a reversed or slowed animation is waited for longer. The one `name`d is waited for until it ends, however long it is (an endless one is let go after 4 s). Without a name an endless one (a spinner) is not waited for, and the wait never passes 4 s, so a long decoration doesn't hold an exit.

## Scroll and view

- Every piece here that listens to the page takes a **required** `signal` (`scroll`, `inView`, `parallax`, `drag`, `pinch`, `follow`): nothing else would ever end its listeners.
- `scroll(animation, { source, subject, axis, rangeStart, rangeEnd, signal })` links an animation, or a function of progress, to a scroll. Elements use the browser's `ScrollTimeline` / `ViewTimeline` where there is one; elsewhere a listener does the same, and measures a view's subject as laid out, its own transforms left out, as the browser's view timeline does (a layer that the scroll moves by `translate` doesn't read its move back). A view follows its subject's nearest scroller, so `subject` and `source` together are a type error; `rangeStart` / `rangeEnd` are a view's, so they go only with `subject` (from JavaScript, both throw). A sequence's functions (and `animateElements`' calls) run on time, not on a position: linking one throws; run a function from `scroll((p) => …)` instead.
- `inView(el, (entry, { signal }) => …, { root, margin, amount, once, signal })` runs once per visit, with a signal that aborts when the element leaves. With `once`, only the first visit runs, and its signal still aborts when the element leaves.
- `parallax(el, { depth, axis, signal })` is exactly a `scroll` of a `translate`. Under reduced motion there is no parallax, and it follows the preference with the page open: when the visitor asks for less motion the layer goes back to where the page puts it, and it links again when they stop asking.
- `scrollTo(target, { offset, container, axis, …animate options })` scrolls with theater's curve, and jumps under reduced motion. It ends where the scroller can go (a target past the end glides to the end; a scroller whose origin is at its far end — right to left, `sideways-lr`, a reversed flex container — counts down from 0), lets go when the visitor scrolls during it (where the browser holds the scroll itself, at an end or a snap point, is not the visitor), and to an element leaves by default the room the page keeps for anchors (the container's `scroll-padding`, a `%` of it read as the browser does, plus the target's `scroll-margin`); `offset` overrides it. A position that is no finite number, or an element with no box (`display: none`, not in the page), throws.
- `smoothWheel({ signal, keepNative, smoothing })` smooths the vertical mouse wheel only; touch, keys, scrollbars and anchors stay native, and so does the wheel over what `keepNative` says yes to. It is off unless you turn it on, and native while the visitor asks for reduced motion (asked at each wheel). A body whose overflow goes to the page's viewport (`body { overflow-x: hidden }`) is the page, not a nested scroller.

## Layout and shared elements

- `measure(elements)`, your change, then `flip(before, options)` animates elements from where they were to where they are, even when the change happens elsewhere (an omino render, a bridge swap). `layout(elements, update, options)` does the three in one call.
- `moves(options)` is the row mover for omino's `<For move={…}>`: omino calls it, and never imports theater.
- `animateView(change, options)` shows a change as a View Transition, with theater's curve and the page's speed. Shared elements are the ones with the same CSS `view-transition-name`; where there are no View Transitions they FLIP instead. Under reduced motion the change just happens, and a transition already started elsewhere is skipped.
- `flip` scales from each element's own `transform-origin`, so a box that grows from its corner starts where it was.

## Drag and pinch

- `drag(el, { axis, bounds, elastic, release, signal })` follows the pointer through `translate`, stretches past its bounds, and on release keeps the pointer's real speed (inertia with snap) or springs back: `release` takes `inertia` or `spring`, not both, and `bounds` one set for every axis or `{ x, y }`, not both. A press that moves less than 8 px stays a click: nothing is flung, and it only moves to bring back inside the bounds what is past them, or onto a snap point a motion it stopped (a fling, a `set`); a shelf at rest stays where it is. While it is pressed, the text under the pointer isn't selected (`user-select: none`, and Safari's `-webkit-user-select`).
- `pinch(el, { scale, rotate, pan, elastic, release, signal })` zooms, turns and moves with two fingers or a trackpad. It starts from the scale the element shows (its CSS `scale`), and writes only what it moves: `rotate` only with `rotate`, `translate` only with `pan`, so a tilt in the page's CSS or a `drag` on the same element stays theirs. With `pan` it starts from the element's `translate` (px, or `%` of its own box); one it can't read (a `calc()`) is reported, and it starts from no offset. Two fingers that come down on one point begin the pinch once they part.
- Both return `set(…)`: give every drag and pinch a way without them, such as buttons (WCAG 2.5.7). A `signal` in `set`'s options stops that move as well. `pinch`'s `set` takes a finite scale.
- Both set the element's `touch-action` while they live, and give back the one it had when their signal aborts.

## Testing motion

- theater's frame loop (values, sequences of values, `tween`, `afterAnimations`) runs on `requestAnimationFrame`. Where the browser draws no frames, it stays still with no error, and the `finished` of what runs on it never settles: a hidden tab, or headless Chrome's virtual time (`--virtual-time-budget`). To capture frames, drive the time with `testClock` below.

- `testClock(page)` (Playwright) drives both engines with one clock: `await clock.advance(200)` moves CSS animations, WAAPI animations and theater's frame loop together, so a test sees an exact frame. A WAAPI animation is held from the moment it is made. CSS animations and transitions can't be caught when the browser makes them: until the next advance they run on real time, so call `await clock.advance(0)` before reading one that just started.
- `flashes(page, { seconds, clock })` captures the page's real frames on that clock and counts them by WCAG 2.3.1: `report.failures` should be empty. The screen is judged in nine regions, each a ninth of it (WCAG's 10 degree field), and counted in 8 × 8 cells per region, so a pattern whose halves flash against each other (a checkerboard inverting) is seen even though the region's average stays the same; a pattern finer than a cell is averaged, as the eye does. A region fails when more than WCAG's safe area (25 % of the field, `SAFE_AREA_SHARE`, the same share `predictFlashes` judges by) flashes more than three times in the same second; cells that flash in different seconds don't add up. General and red flashes are counted apart, `perSecond` and `redPerSecond`, and more than three of either fails. `seconds` must hold at least one 16 ms frame (0.008 or more) and be finite; both `flashes` and `testClock` work on a page whose CSP forbids `eval`, since Playwright runs their code itself. `predictFlashes()` gives the same check, predicted from the running animations' keyframes, cheap enough for development; it can't see images, video or canvas. It follows each animation from now until it ends, for at least one second (an endless one for two seconds; a long finite one only until its delay and two iterations are past, plus a second: from there its flashes repeat), at the rate it plays, with WAAPI's own timing; reads colours and opacities as the browser computes them on the element (`var(--x)`, `currentcolor`); counts only what of an element shows on screen, and where boxes overlap (two animations of one element, a child in its parent) once; and adds up elements that flash more than three times in the same second inside one 10 degree field, so a grid of small cards blinking together fails as one.

## Coming from Svelte and SwiftUI

- **Svelte:** the easing families give the same values as `svelte/easing`'s, except two, which give gsap's: `bounce…` is Penner's own (Svelte's draws other bounces, its second one up to 0.05 lower), and `expo…` is gsap's blend, which leaves 0 smoothly and lands on 1 (Penner's, and Svelte's, start at 2⁻¹⁰ and jump there).
- **SwiftUI:** `spring({ duration, bounce })` is SwiftUI's spring, with its defaults.

## Why it works this way

- **One curve, two clocks.** An animation is a curve over time; the target only decides who advances it. Elements stay on WAAPI, so the browser runs them off the main thread and every other module can wait for them. Values need a frame loop, since WAAPI can't write a number or a signal. Doing everything in our own loop would put elements on the main thread and hide them from `getAnimations()`; doing everything in WAAPI would leave numbers, signals and canvas out.
- **WAAPI's shape everywhere.** You learn the platform's `Animation` once; theater adds springs, speed and reduced motion in `options`, not a new object model.
- **A journey and a living value are both needed.** `animate` composes (sequences, scroll, seek); `tween` retargets (hover, pointer, drag release). `tween` has no rule of its own: it remembers where it is and calls `animate`.
- **Speed is CSS's.** A custom property reaches CSS transitions, theater and bridge alike, and a subtree can have its own. A JS-only setting would leave the site's CSS at another speed.
- **Reduced motion is on by default, by WCAG's definition.** Nothing automatic means an `if` in every animation, and forgetting it fails WCAG; skipping everything would remove fades WCAG allows.
- **What you see stays.** WAAPI's default snaps back on finish, and `fill: 'forwards'` piles animations up and blocks later style changes; writing the end value and retiring the animation avoids both.
- **Tests run on a clock you control.** Playwright's clock alone doesn't move CSS or WAAPI animations, so they would run in real time and tests would flake; a clock option on every animation would put a test-only parameter in the public API.
- **Flashes are checked two ways.** Predicting from keyframes is cheap but blind to images and video; measuring frames sees everything but only what tests cover. Both feed one WCAG counter.
