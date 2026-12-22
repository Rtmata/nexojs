# line

What every Nexo graphics module shares: the shape of a node, putting nodes in a parent, the frame loop, loading pictures and fonts with a cache, and pointer events. 2D, 3D, AR and VR use the same words, so a node from one module goes where another expects one. The name is from The Witness: in every area of the island you do the same thing, draw a line from the start circle to the exit, and only each area's rules change.

## At a glance

```ts
import {
  add,
  assets,
  loadAtlas,
  loadImage,
  radians,
  ticker,
} from '@nexoamigos/nexo/line'
import * as cable from '@nexoamigos/nexo/cable'
import { draw, group, renderer, sprite } from '@nexoamigos/nexo/island'

const controller = new AbortController()
const { signal } = controller

const gpu = cable.cable(canvas, { signal })
const view = renderer(gpu, { signal, backend: cable })
const stage = group()

// One cache for the page: the same URL is fetched and decoded once
const cache = assets({ signal })
const ship = sprite(
  cable.texture(gpu, await loadImage('/img/ship.png', { signal, cache })),
  {
    anchor: [0.5, 0.5],
    rotation: radians(90),
  },
)
const atlas = await loadAtlas('/img/hero.json', { signal, cache })
const sheet = cable.texture(gpu, atlas.image, { resolution: atlas.resolution }) // a half-size sheet draws at full size
const hero = sprite(sheet, { frame: atlas.frames.walk_0 })

// In the stage until the signal aborts
add(stage, ship, { signal })
add(stage, hero, { signal })

// What a frame does, in order, where you can read it
ticker(
  ({ dt }) => {
    ship.x += 0.06 * dt
    cable.clear(gpu, [0, 0, 0, 1])
    draw(view, stage)
  },
  { signal },
)

// Leaving: the ticker stops, the nodes leave the stage, the cache closes its images, the GPU is freed
controller.abort()
```

## Setup

Every piece has its own import path: `@nexoamigos/nexo/line/tree`, `line/node`, `line/ticker`, `line/assets`, `line/radians`, `line/events`, `line/forward-events`. The index `@nexoamigos/nexo/line` lists them all. Nothing runs at import.

line imports no other module, and no module imports line's code. The graphics modules (cable, island, glass) take only its **types**, with `import type`, which is gone at runtime: the shape their nodes share is checked by the compiler instead of copied by hand. line also exports `FILTER_POSITION` (`line/node`), the start every filter vertex shader shares: where a pass draws and reads, kept upright in a target of either row order. It lives in an internal folder, not in line: line passes it on, and cable's default vertex and glass's own vertices start with it (`${FILTER_POSITION}` at the head of their shader text), taken from that folder, so the contract is written once; it is a string, no code. `line/contract.fixture.ts` runs every island node through line's defaults and `add`/`remove` in island's tests, so the shape is also checked by a machine, not by memory.

## node: the shared shape

`Common` is what every node has, in every module. A module's node makers fill these with the same defaults.

| Field                 | Default   | What it does                                                                                                    |
| --------------------- | --------- | --------------------------------------------------------------------------------------------------------------- |
| `label`               | `null`    | A name of your own for it, as Pixi's `label`: for logs, or to find it by a walk of your own. Nothing reads it.  |
| `x`, `y`              | 0         | Where it is, in its parent's space. 2D runs y down; 3D (a later phase) runs y up.                               |
| `rotation`            | 0         | Radians, about Z: the only turn on a screen, so 2D and 3D mean the same. `radians(45)` from degrees.            |
| `scaleX`, `scaleY`    | 1         |                                                                                                                 |
| `originX`, `originY`  | 0         | The point it turns and scales around, in its own units, without moving it.                                      |
| `pivotX`, `pivotY`    | 0         | Its own point that sits at `x`, `y`: the node moves by it, and turns and scales around it.                      |
| `alpha`               | 1         | 0 to 1, multiplied down the tree.                                                                               |
| `visible`             | `true`    |                                                                                                                 |
| `zIndex`              | 0         | Higher draws over lower among siblings; equal ones keep the order they were added in.                           |
| `blendMode`           | `inherit` | How it mixes with what's below. `inherit` takes its group's.                                                    |
| `mask`                | `null`    | `{ node, inverse? }`, a shape, or `{ node, inverse?, soft: true, channel? }`, a picture, that hides part of it. |
| `filters`             | `[]`      | Effects drawn over the node and everything in it, in order (glass makes them).                                  |
| `filterArea`          | `null`    | The rectangle filters work on, in the node's own space; measured when `null`.                                   |
| `eventMode`           | `passive` | How it takes part in pointer events (see events).                                                               |
| `cursor`              | `null`    | The CSS cursor while a mouse or pen is over it; `null`, the canvas's own.                                       |
| `hitArea`             | `null`    | Anything with `contains(x, y)`, hit instead of its own shape; `null`, its own shape.                            |
| `interactiveChildren` | `true`    | Whether what's in it can be hit.                                                                                |
| `cullable`            | `false`   | Whether a draw may skip it, and all it holds, when what it covers is wholly off what is drawn into.             |
| `cullableChildren`    | `true`    | Whether what's in it may be skipped, each by its own `cullable`; `false` draws it all untested.                 |
| `listeners`           | `{}`      | Its event handlers by type, in sight: `{ pointertap: [ƒ] }`.                                                    |

- **Blend modes** are `normal`, `add`, `multiply`, `screen`, `erase`, and 22 `AdvancedBlendMode`s that need what is already drawn below (`overlay`, `soft-light`, `color-dodge`, … and CSS's `hue`). Their formulas are W3C Compositing and Blending Level 1's, as CSS `mix-blend-mode` and Canvas 2D: see island.
- **A filter** is plain fields you change whenever you like, plus `make`, which turns them into passes; it is called with the filter itself, so the compiler checks the fields it reads (`FilterPlan`: `passes`, `padding`, `uniforms`, and `screened`, passes laid over what is below the node in `screen` mode, as bloom's halo). The renderer calls `make` on every draw. Every filter also has `uniforms`, `resolution` (`inherit` by default), `enabled`, `blendMode`, `antialias`, `clipToViewport`, `backdrop` and `padding` (room around the node, in scene pixels; the renderer takes the larger of it and the plan's).
- **A filter's own vertex shader** starts with `FILTER_POSITION`, GLSL text: the inputs every pass gets (`aPosition`, `uInputSize`, `uOutputFrame`, `uOutputTexture`) and two functions, `filterPosition()`, where the pass draws in its target, kept upright whichever way the target's rows run, and `filterTextureCoord()`, where it reads in the input, from its top-left. cable's default vertex is just these two; a vertex of yours adds what it needs after them:

  ```ts
  import { FILTER_POSITION } from '@nexoamigos/nexo/line'

  const vertex = `${FILTER_POSITION}
  out vec2 vTextureCoord;
  out vec2 vMapCoord;
  void main() {
    gl_Position = filterPosition();
    vTextureCoord = filterTextureCoord();
    vMapCoord = vTextureCoord * 2.0;
  }`
  ```

- **Colours** are `ColorSource` in every module that takes one: `0xRRGGBB` (opaque), a CSS colour (`'tomato'`, `'#ff6347'`, `'rgb(255 99 71 / 50%)'`) or `[r, g, b, a?]` from 0 to 1, not premultiplied: the modules premultiply it themselves. The one exception is cable's per-vertex tints (`addQuad`, `addTriangles`, `drawParticles`), four premultiplied numbers written into every vertex as they come: a renderer reads its colours once, not once per quad. Where a colour has an alpha of its own beside it (a filter's, a particle's), the colour's own alpha is left out. `Uint8Array`s and `{ r, g, b }`, `{ h, s, l }` and `{ h, s, v }` objects aren't taken (a CSS colour writes each: `'hsl(0 100% 50%)'`), and neither are hex texts without `#` (`'ff0000'`, `'0xff0000'`), which aren't CSS.
- **Other shared types:** `TextureLike` (anything with `width` and `height`), `Frame` (`[x, y, width, height]` of a texture, then a trimmed one's place and size before trimming, then a turned one's `turn`, Pixi's `Texture.rotate`), `Rect`, `Placement`, `Parent` (anything with `children`).

## tree: add and remove

- `add(parent, child, { signal })` puts any module's node in any parent with `children`, until `signal` aborts. Its `signal` is required: nothing else would take the node out. A node is in one parent at a time; adding it to a second throws, saying to remove it first. A node can't go inside itself or inside one of its own children: that throws too, as drawing and hit tests would never end.
- `remove(parent, child)` takes it out now, and its signal lets go of it: a node taken out and put back with another signal stays when the first one aborts. A node that isn't there is no error.

## ticker

`ticker(tick, { signal, source, maxDt })` calls `tick({ now, dt })` every frame until `signal` aborts.

- `dt` is the time since the last frame in ms, at most `maxDt` (40 by default), so a tab back from the background doesn't jump. The first tick gets one 60 Hz frame.
- An error in `tick` is reported (`reportError`), and the next frame still comes.
- `source` is another clock, as a value: anything with `request(callback)`, such as a test's or a game's fixed step. Without it the ticker uses `requestAnimationFrame`, which Chromium, Firefox and WebKit all have in a dedicated worker; where there is none, it throws asking for a `source`.
- To draw what theater animates, give it theater's `afterAnimations`: each tick then runs after theater has written that frame's values.
- Nothing is drawn by itself: the frame's work is written in `tick`, drawing included.

## assets: images, atlases, bitmap fonts, videos, bundles

- `loadImage(url, { signal, cache, width, height, resolution })` gives an `ImageBitmap` with its alpha premultiplied, as cable draws. Works in a worker, except for an SVG.
- An SVG (served as `image/svg+xml`) is drawn into pixels by the page, through an `Image`, as Pixi's `loadSvg` does: `width × resolution` by `height × resolution` pixels, rounded up. `width` and `height` are the image's own by default (an `<svg>` with neither is 300 × 150, as browsers size one), and with only one of them the other keeps its shape; `resolution` is 1 by default. Drawn larger than its size, give it a `resolution` (2, or `devicePixelRatio`) and it stays sharp; give the texture the same `resolution` and island draws it at its own size: `sprite(cable.texture(gpu, logo, { resolution: 2 }))`. A picture of pixels is resized to the same size. A worker has no `Image`: there an SVG throws, saying to load it on the page, or to draw its paths with island's `svgPath`. With a cache, another size is another bitmap.
- `loadAtlas(url, { signal, cache })` reads a TexturePacker JSON atlas (`frames` as an object or a list) and its image: `{ image, frames, animations, durations, resolution }`, each animation a list of frames in its order, and each frame's ms by its name when the file gives them (Aseprite's `duration`; a frame without one isn't there). A trimmed frame (its see-through border cut off when packed) keeps where it sat and its size before trimming, as a `Frame`'s last four numbers: island draws it in its place. A rotated frame is read as Pixi's Spritesheet reads it: its rectangle as it lies in the image (its sides swapped) and `turn` 2, so island draws it upright. `resolution` is the file's `meta.scale` (TexturePacker writes it as a string, `"0.5"`; 1 when left out; anything not above 0 throws), as Pixi's Spritesheet reads it: a sheet packed at half size (AssetPack's `@0.5x`) keeps its frames in its own pixels, and given to the texture, `cable.texture(gpu, atlas.image, { resolution: atlas.resolution })`, it is drawn at its full-size twin's size. A list of frames without a `filename`, a name given twice, a frame without its `frame` rectangle or with a number of it (or of a trimmed one's place and size) that isn't a number, a `duration` that isn't ms above 0, an animation that isn't a list of names and one that names a frame the file doesn't have throw, naming the file and the frame.
- `loadBitmapFont(url, { signal, cache })` reads an AngelCode BMFont `.fnt` file, in text or XML, and its picture: a `BitmapFont`, plain data island's `bitmapText` draws. A pixel font (no distance field) is drawn as its pixels; a single-channel `sdf` one stays sharp at any size; kerning pairs are kept, and `base`, from a line's top to its baseline (the line height when the file has none), and `origin: 'file'`, so island centres its glyphs in its line height as Pixi does a file's. A multi-channel (`msdf`) font is refused, and so is one over several pages, each with a message saying what to export; a file without its `lineHeight`, `size` or (for `sdf`) `distanceRange`, or with one that is empty or no number, throws, naming it. BMFont's glyph for missing characters (`char id=-1`) and its kernings are left out, as no character has that code. XML attributes may be in double or single quotes. Its `signal` is the one the loading lived by: the cache's, or yours without a cache; when it aborts, the picture is closed and island frees what it made of it. Works in a worker.
- `loadAnimatedImage(url, { signal, cache })` gives an animated GIF, WebP or PNG as `{ image, frames, durations }`: every frame, whole as the browser shows it, laid out in one `ImageBitmap` (premultiplied) with a 1-pixel border of copies of its own edge, so a frame drawn between pixels doesn't show its neighbour's colour (TexturePacker's extrude), its rectangle in `frames` and its ms in `durations`, so island takes it as an atlas: `sprite(cable.texture(gpu, chew.image), { frame: chew.frames[0] })` and `animation(face, chew.frames, { durations: chew.durations })`. The browser's `ImageDecoder` decodes it, by the type the server answers with; a frame of 10 ms or less shows for 100, as browsers show it. `ImageDecoder` is only in a secure context (https or localhost) and in Safari from 27.3; without it, and for anything it can't read, it throws, saying so. Works in a worker.
- `loadVideo(url, { signal, cache })` gives a muted, inline `<video>` with its first frame ready. In the page only: in a worker it rejects. A `signal` already aborted rejects at once, and nothing is fetched. A video that can't play says why when the browser does, its `MediaError` as the cause. It doesn't play by itself: call `play()`. On the GPU, cable's `texture(gpu, clip)` holds its frame and `followVideo(gpu, texture, clip, { signal })` keeps it current.
- `assets({ signal })` is a cache, as a value. With `cache`, the same URL is loaded once and the loading lives by the cache's signal; a caller's `signal` only stops that caller's waiting. Without one, the caller's `signal` stops the loading. Aborting the cache's signal forgets everything and closes every image it holds. A loading that fails is forgotten, as Pixi's: the next loading fetches again.
- `priority`, in any loader's options and in `loadBundle`'s (which gives it to every loading), is `fetch`'s own: `'low'` for what loads in the background, so what the page waits for goes first; the browser's choice when left out. With a cache, the caller who starts a loading sets it. A video fetches by itself and has none. Pixi's background loader takes one at a time, paused while `Assets.load` runs; here the browser orders them by their priority.
- A failed fetch, a bad status, an atlas that isn't JSON or an image the browser can't decode rejects with a message that starts with `line:` and names the URL, the browser's own error as its `cause`. Every failure is a rejection, a wrong option (`loadImage`'s size) and `loadVideo` in a worker too: a `.catch` or a `Promise.allSettled` gets it.
- `loadBundle(manifest, { signal, cache, onProgress })` loads everything a manifest names, together, and gives an object with the same names, each value typed as its loading gives it. The manifest is a plain object of functions, each one loading with the options it is given (`(o) => loadImage(url, o)`), so any loader fits, yours too. `onProgress` gets the fraction done, 0 to 1, as each one finishes. The first that fails rejects the bundle. There is no list of bundles to register: a bundle is the cache it loads into.

A level's assets, the next one loading while this one plays:

```ts
const level = (
  urls: { tiles: string; hero: string },
  signal: AbortSignal,
  priority?: RequestPriority,
) =>
  loadBundle(
    {
      tiles: (o) => loadImage(urls.tiles, o),
      hero: (o) => loadAtlas(urls.hero, o),
    },
    {
      signal,
      priority,
      cache: assets({ signal }),
      onProgress: (done) => (bar.value = done),
    },
  )

const one = new AbortController()
const { tiles, hero } = await level(LEVEL_ONE, one.signal)
const two = new AbortController()
const next = level(LEVEL_TWO, two.signal, 'low') // in the background: not awaited yet, after what the page waits for
next.catch(reportError) // a failure there is still seen
// … when level one ends:
one.abort() // unloads it: its cache forgets everything and closes its images
const second = await next
```

## events: pointer events on nodes

```ts
import { events, on } from '@nexoamigos/nexo/line'
import { hitTestOf, mapPosition } from '@nexoamigos/nexo/island'

const button = sprite(play, { eventMode: 'static', cursor: 'pointer' })
on(button, 'pointertap', () => start(), { signal })
on(stage, 'pointerdown', (event) => console.log(event.target), { signal })

// one per canvas: the module's hit test and how the canvas maps to the scene, as values
events(canvas, stage, {
  signal,
  view: mapPosition(view),
  hitTest: hitTestOf(view),
})
```

- The event types: `pointerdown`, `pointerup`, `pointerupoutside`, `pointermove`, `pointerover`, `pointerout`, `pointerenter`, `pointerleave`, `pointertap`, their `mouse*`, `right*` and `touch*` twins, `click`, `tap`, `contextmenu`, `wheel`, the cancels (`pointercancel`, `touchcancel`), and the global moves (`globalpointermove`, `globalmousemove`, `globaltouchmove`) that every target gets wherever the pointer is.
- `eventMode`: `none` ignores events for the node and everything in it; `passive` (the default) gets none itself, and its children still can; `auto` is hit-tested only under a `static` or `dynamic` parent; `static` gets them; `dynamic` gets them too, and also gets moves while the pointer stands still and the scene moves under it (every 10 sixtieths of a second).
- `on(node, type, handler, { signal, capture })` puts `handler` in the node's `listeners` until `signal` aborts. There is no `off`: the signal takes it out, and `listeners` shows what is there. You may also write `listeners` yourself.
- An event travels as in the DOM: capture from the root down to the target (`capture: true`, kept under `pointertapcapture`), then the target, then bubbling back up. `stopPropagation()` ends it after this node; `stopImmediatePropagation()` skips this node's other handlers too. `enter` and `leave` don't travel: each node entered or left gets its own, and `pointerenter` goes only to the nodes newly entered, as in the DOM. Each dispatch makes a fresh event.
- A `SceneEvent` is plain data with these fields: `target`, `currentTarget`, `eventPhase`, `path`, `global` (scene pixels), the DOM's `client`, `page`, `screen` and `movement` (CSS pixels), the pointer's data (a pen's `altitudeAngle` and `azimuthAngle` too), `detail` (clicks in a row, by button, whichever pointer: two taps are a double tap, though each touch has its own `pointerId`), the wheel's deltas, and `getLocalPosition(node)`.
- `hitArea` is tested instead of a node's own shape; a point outside it reaches neither the node nor anything in it. Masks count: a point a mask hides hits nothing under it. Siblings are tested topmost first, by `zIndex`.
- `cursor` shows while a mouse or pen is over the node: the canvas's `style.cursor` is set, and given back when the signal aborts.
- The hit test is the module's, as a value (`HitTest`: `fromPointer`, `toLocal`, `toMask`, `contains`, `toPoint`): island's tests a point, a 3D module would test a ray. line walks the tree; the module says where a node is and what its shape covers. `view` maps a point of the canvas to the scene (island's `mapPosition(renderer)`).
- Where input is read: presses, entering and leaving on the canvas, moves on the whole document (a drag goes on off the canvas), releases and cancels on the whole window (one off the canvas is `pointerupoutside`), the context menu on the canvas. While `events` runs, the canvas takes touches itself (`touch-action: none`) instead of scrolling the page. `wheel` isn't passive, so `preventDefault()` stops the page scrolling.
- Every release forgets the press, wherever it lands. `pointercancel` and `touchcancel` go to what was pressed, and the press is forgotten.
- A handler that throws is reported (`reportError`), and the next one still runs.

## In a worker

All of line runs in a worker except `loadVideo`. The ticker uses the worker's own `requestAnimationFrame`.

Events work with a scene in a worker, with the same scene code. The page forwards its canvas's input as plain messages, and the worker runs the same `events` fed by them; the cursor the worker asks for comes back the same way, and off every node the canvas shows its own, as on the page:

```ts
// page
const offscreen = canvas.transferControlToOffscreen()
worker.postMessage({ canvas: offscreen }, [offscreen])
forwardEvents(canvas, worker, { signal })

// worker
events(pointerMessages(self), stage, {
  signal,
  view: mapPosition(view),
  hitTest: hitTestOf(view),
})
```

The messages are `{ type: 'line:pointer', input }` and `{ type: 'line:cursor', cursor }`; your own `onmessage` sees them too, so skip the `line:` ones. `preventDefault()` in a worker comes too late to stop the browser.

## Coming from Pixi

- **Same names:** blend modes, `ColorSource`, `originX`/`originY` (Pixi's `origin`), `pivotX`/`pivotY` (Pixi's `pivot`), `cullable` and `cullableChildren` (with no `culled`: the draw skips in its own walk), the event types and their rules, `eventMode` (`dynamic` moves every 10 sixtieths of a second, as Pixi's ticker), and a `SceneEvent`'s fields (`FederatedPointerEvent`'s and `FederatedWheelEvent`'s). Input is read where Pixi's `EventSystem` reads it.
- **Colours:** Pixi's `Uint8Array`, `{ r, g, b }`, `{ h, s, l }` and `{ h, s, v }` forms and hex texts without `#` are left out. Blend mode formulas are W3C's, not Pixi's (see island).
- **Events that differ:** `pointerenter` goes only to the nodes newly entered, as in the DOM; every release forgets the press, wherever it lands; inverse masks and whole mask groups count in the hit test; each dispatch makes a fresh event; `wheel` isn't passive; with no node's `cursor`, the canvas's own CSS cursor shows (written in its style, before or after `events` starts, or from a style sheet or its parent), where Pixi has `cursorStyles.default`; a throwing handler is reported and the next one still runs; `pointercancel` and `touchcancel` are sent (Pixi leaves them out, its issue #9538); `screen` is the DOM's, the point on the monitor (Pixi's is a copy of `global`); `altitudeAngle` and `azimuthAngle` hold the pen's angles (Pixi declares them and never fills them); clicks in a row are counted by button, whichever pointer, so a double tap gives `detail` 2 (Pixi counts them per `pointerId`, and every touch has a new one).
- **Image sizes:** `loadImage` given only `width` or only `height` keeps the picture's shape; Pixi's `loadSvg` takes the image's own size for the side left out, and stretches it. `width`, `height` and `resolution` resize a picture of pixels too; Pixi's `loadTextures` doesn't, its `resolution` only says how many of the picture's pixels make one unit.
- **Not included:** Pixi's `offset` (its docs: not supported; `getLocalPosition(event.target)` gives the point in the target's space) and `layer` (never filled in Pixi, not a standard).

## Why it works this way

- **One shared shape, checked by the compiler.** 2D, 3D, AR and VR nodes need the same fields, and the same `add`. Copying the shape into each module would let the copies drift; importing each other's code would tie the modules together. Types only (`import type`) keep the connection visible and checked, and cost nothing at runtime; the filter vertex's start, `FILTER_POSITION`, is the one shared text, written once for the same reason. The connection exists either way: hidden, it rots; as a checked type, it can't.
- **Flat fields: `x`, `scaleX`, `originX`, `pivotX`.** 3D adds `z`, `scaleZ`, `originZ`, `pivotZ` beside them, so line never has to tell 2D from 3D. `rotation` turns about Z in both, so 2D has no duplicate field. Degrees go through `radians()`, a visible call, not an `angle` alias that would be a second name for the same value.
- **Fields shared now if 3D would use them too.** `alpha`, `blendMode`, `mask`, `filters` and `zIndex` live here so a 3D node gets per-object effects with the same words. Kept on a material instead, they would not be inherited, and per-object post-processing would need layers and two composers.
- **The ticker is a loop you write in.** A frame's work is a function in order: move, then draw. Nothing renders by itself, so what happens in a frame is in sight. Another clock arrives as a value, so tests and fixed steps need no special mode.
- **Handlers live in sight, on the node.** `listeners` is a field you can read, so what a node answers to is never in a hidden registry; a signal removes a handler, as everywhere in Nexo. Nodes stay plain data, not `EventTarget`s.
- **The hit test arrives as a value.** line knows the tree and the rules; each module knows its shapes. A 3D module gives a ray test, and `events` doesn't change.
- **The cache is a value, not a global.** You choose what shares a cache and when it ends. Aborting it frees its images in a visible call, never in a destructor.
