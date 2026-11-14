# line

What every Nexo graphics module shares: the shape of a node, putting nodes in a parent, the frame loop, and loading pictures with a cache. 2D, 3D, AR and VR use the same words, so a node from one module goes where another expects one. The name is from The Witness: in every area of the island you do the same thing, draw a line from the start circle to the exit, and only each area's rules change.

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
const hero = sprite(cable.texture(gpu, atlas.image), {
  frame: atlas.frames.walk_0,
})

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

Every piece has its own import path: `@nexoamigos/nexo/line/tree`, `line/node`, `line/ticker`, `line/assets`, `line/radians`. The index `@nexoamigos/nexo/line` lists them all. Nothing runs at import.

line imports no other module, and no module imports line's code. The graphics modules (cable, island, glass) take only its **types**, with `import type`, which is gone at runtime: the shape their nodes share is checked by the compiler instead of copied by hand. `line/contract.fixture.ts` runs every island node through line's defaults and `add`/`remove` in island's tests, so the shape is also checked by a machine, not by memory.

## node: the shared shape

`Common` is what every node has, in every module. A module's node makers fill these with the same defaults.

| Field                | Default   | What it does                                                                                         |
| -------------------- | --------- | ---------------------------------------------------------------------------------------------------- |
| `x`, `y`             | 0         | Where it is, in its parent's space. 2D runs y down; 3D (a later phase) runs y up.                    |
| `rotation`           | 0         | Radians, about Z: the only turn on a screen, so 2D and 3D mean the same. `radians(45)` from degrees. |
| `scaleX`, `scaleY`   | 1         |                                                                                                      |
| `originX`, `originY` | 0         | The point it turns and scales around, in its own units, without moving it (Pixi's `origin`).         |
| `alpha`              | 1         | 0 to 1, multiplied down the tree.                                                                    |
| `visible`            | `true`    |                                                                                                      |
| `zIndex`             | 0         | Higher draws over lower among siblings; equal ones keep the order they were added in.                |
| `blendMode`          | `inherit` | How it mixes with what's below. `inherit` takes its group's.                                         |
| `mask`               | `null`    | `{ node, inverse?, soft?, channel? }`: a shape, or with `soft` a picture, that hides part of it.     |
| `filters`            | `[]`      | Effects drawn over the node and everything in it, in order (glass makes them).                       |
| `filterArea`         | `null`    | The rectangle filters work on, in the node's own space; measured when `null`.                        |

- **Blend modes** are Pixi's names: `normal`, `add`, `multiply`, `screen`, `erase`, and 22 `AdvancedBlendMode`s that need what is already drawn below (`overlay`, `soft-light`, `color-dodge`, … and CSS's `hue`). Their formulas are W3C Compositing and Blending Level 1's, as CSS `mix-blend-mode` and Canvas 2D, not Pixi's: see island.
- **A filter** is plain fields you change whenever you like, plus `make`, which turns them into passes (`FilterPlan`: `passes`, `padding`, `uniforms`). The renderer calls `make` on every draw. Every filter also has `uniforms`, `resolution` (`inherit` by default), `enabled`, `blendMode`, `antialias`, `clipToViewport` and `backdrop`.
- **Other shared types:** `TextureLike` (anything with `width` and `height`), `Frame` (`[x, y, width, height]` of a texture), `Rect`, `Placement`, `Parent` (anything with `children`).

## tree: add and remove

- `add(parent, child, { signal })` puts any module's node in any parent with `children`, until `signal` aborts. Its `signal` is required: nothing else would take the node out. A node is in one parent at a time; adding it to a second throws, saying to remove it first.
- `remove(parent, child)` takes it out now. A node that isn't there is no error.

## ticker

`ticker(tick, { signal, source, maxDt })` calls `tick({ now, dt })` every frame until `signal` aborts.

- `dt` is the time since the last frame in ms, at most `maxDt` (40 by default), so a tab back from the background doesn't jump. The first tick gets one 60 Hz frame.
- An error in `tick` is reported (`reportError`), and the next frame still comes.
- `source` is another clock, as a value: anything with `request(callback)`, such as a test's or a game's fixed step. Without it the ticker uses `requestAnimationFrame`, which Chromium, Firefox and WebKit all have in a dedicated worker; where there is none, it throws asking for a `source`.
- Nothing is drawn by itself: the frame's work is written in `tick`, drawing included.

## assets: images, atlases, videos

- `loadImage(url, { signal, cache })` gives an `ImageBitmap` with its alpha premultiplied, as cable draws. Works in a worker.
- `loadAtlas(url, { signal, cache })` reads a TexturePacker JSON atlas (`frames` as an object or a list) and its image: `{ image, frames }`. A rotated frame is refused, with a message saying to pack without rotation.
- `loadVideo(url, { signal, cache })` gives a muted, inline `<video>` with its first frame ready. In the page only: in a worker it throws.
- `assets({ signal })` is a cache, as a value. With `cache`, the same URL is loaded once and the loading lives by the cache's signal; a caller's `signal` only stops that caller's waiting. Without one, the caller's `signal` stops the loading. Aborting the cache's signal forgets everything and closes every image it holds.
- A failed fetch, a bad status or an image the browser can't decode rejects with a message that starts with `line:` and names the URL.

## In a worker

All of line runs in a worker except `loadVideo`. The ticker uses the worker's own `requestAnimationFrame`.

## Why it works this way

- **One shared shape, checked by the compiler.** 2D, 3D, AR and VR nodes need the same fields, and the same `add`. Copying the shape into each module would let the copies drift; importing each other's code would tie the modules together. Types only (`import type`) keep the connection visible and checked, and cost nothing at runtime. The connection exists either way: hidden, it rots; as a checked type, it can't.
- **Flat fields: `x`, `scaleX`, `originX`.** 3D adds `z`, `scaleZ`, `originZ` beside them, so line never has to tell 2D from 3D. `rotation` turns about Z in both, so 2D has no duplicate field. Degrees go through `radians()`, a visible call, not an `angle` alias that would be a second name for the same value.
- **Fields shared now if 3D would use them too.** `alpha`, `blendMode`, `mask`, `filters` and `zIndex` live here so a 3D node gets per-object effects with the same words. In Three.js, opacity, blending and stencil live on the material, never inherited, and per-object post-processing needs layers and two composers.
- **The ticker is a loop you write in.** A frame's work is a function in order: move, then draw. Nothing renders by itself, so what happens in a frame is in sight. Another clock arrives as a value, so tests and fixed steps need no special mode.
- **The cache is a value, not a global.** You choose what shares a cache and when it ends. Aborting it frees its images in a visible call, never in a destructor.
