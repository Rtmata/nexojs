# island

2D scenes for Nexo: sprites, sheets and animations, tiling and nine-slice, vector shapes, meshes, text, particles, with blend modes, masks and filters on any node. A node is plain data; `draw(view, node)` draws it, when you call it, with the GPU library you gave the renderer. island holds no WebGL code; one type, `GeneratedTexture`, names the backend's framebuffer as it is. The name is from The Witness: the island is the whole game and everything lives on it, as everything is drawn in the scene.

## At a glance

```ts
import * as cable from '@nexoamigos/nexo/cable'
import { add, loadImage, ticker } from '@nexoamigos/nexo/line'
import {
  draw,
  fill,
  graphics,
  group,
  rect,
  renderer,
  sprite,
  text,
} from '@nexoamigos/nexo/island'
import { blur } from '@nexoamigos/nexo/glass'

const controller = new AbortController()
const { signal } = controller

// cable is the GPU; island takes it as a value
const gpu = cable.cable(canvas, { signal })
const view = renderer(gpu, { signal, backend: cable })
cable.fitCanvas(canvas, { signal, renderer: view }) // the buffer and view.resolution follow the screen

// The scene is plain data: change any field whenever you like
const stage = group()
const ship = sprite(
  cable.texture(gpu, await loadImage('/img/ship.png', { signal })),
  {
    x: 40,
    y: 60,
    anchor: [0.5, 0.5],
  },
)
const panel = graphics({ x: 200, y: 20, filters: [blur({ strength: 4 })] })
rect(panel, 0, 0, 120, 60)
fill(panel, 0x457b9d)
const title = text('Arcade', {
  fontFamily: 'Inter',
  fontSize: 32,
  fill: 'white',
  x: 20,
  y: 120,
})

add(stage, ship, { signal })
add(stage, panel, { signal })
add(stage, title, { signal })

// Drawing is a call in your frame, after what moves
ticker(
  ({ dt }) => {
    ship.rotation += 0.002 * dt
    cable.clear(gpu, [0, 0, 0, 1])
    draw(view, stage)
  },
  { signal },
)

// Leaving: the loop stops, the nodes leave the stage, the GPU is freed
controller.abort()
```

## Setup

Every piece has its own import path: `@nexoamigos/nexo/island/scene`, `island/draw`, `island/frames`, `island/graphics`, `island/mesh`, `island/text`, `island/particles`, `island/hit-test`, `island/coordinates`, `island/bounds`. The index `@nexoamigos/nexo/island` lists them all. Nothing runs at import.

island imports no other module's code. Its nodes have line's shape (`import type`), so line's `add`, `remove`, `ticker` and loaders work on them; the GPU library arrives as a value, `renderer(gpu, { backend: cable })`; glass's filters arrive as values in a node's `filters`. Each can be replaced by anything with the same shape.

## renderer and draw

- `renderer(gpu, { signal, backend, resolution, capacity, roundPixels, pixelPerfect, curveTolerance })` is what draws scenes on one GPU. `backend` is the GPU library's functions, `import * as cable from '@nexoamigos/nexo/cable'`; island declares the shape it needs (`QuadBackend`) and nothing more. `curveTolerance` is how far curves' segments may stray from them on screen, in screen pixels (see Graphics).
- `view.resolution` is real pixels per scene pixel: the scene is written in CSS pixels and drawn in real ones. 1 by default. It is a plain field read on every draw: cable's `fitCanvas(canvas, { signal, renderer: view })` keeps it at `devicePixelRatio` (in a worker, `followSize`), or set it yourself. With `pixelPerfect` it is not read: the zoom follows the target's size.
- `draw(view, node, { target, layer, resolution })` draws `node` and everything in it: siblings by `zIndex`, transform, `alpha` and `tint` passed down the tree, leaves batched by kind, as few draw calls as the textures allow. `target` is a framebuffer to draw into instead of the surface (a target with a `texture`, as the backend's are: a texture alone doesn't compile); `layer` draws only the nodes in that layer (see Layers). `resolution` is real pixels per scene pixel for this draw: the renderer's on the surface, and 1 into a `target` (as a Pixi render texture's), so a 300-pixel framebuffer holds 300 scene pixels at any `devicePixelRatio`; pass `resolution: view.resolution` (and a framebuffer that many times larger) to draw into it as sharp as the screen. With `pixelPerfect` it throws: the zoom is its own. Clearing is yours (cable's `clear`).
- Nothing draws by itself: call `draw` in line's `ticker`, after what moves.
- `release(view, node)` frees what the renderer made for `node` and everything in it, its mask's node included: texts' textures, graphics kept on the GPU, particles' buffers, `cacheAsTexture` textures. Without it, what was made for a node you drop stays until the renderer ends. Release a node where it leaves the scene, beside `add`; drawn again, it gets all of it made again. Gradients' strips stay (equal ones share theirs; the least recently used are freed past 256), and so do bitmap fonts' atlases (freed with the font).

```ts
add(stage, enemy, { signal })
signal.addEventListener('abort', () => release(view, enemy), { once: true })
```

- `resourcesOf(view)` is how many of each resource the renderer holds on the GPU now, made by itself for the nodes it drew: `{ textures, recordings, framebuffers, particleBuffers, gradients }` (texts and bitmap fonts' atlases; graphics kept on the GPU, one per size drawn, and render groups' recordings; `cacheAsTexture` textures; particle containers' buffers; gradient strips painted, one for each set of stops, 256 at most unless recordings read more). Each counts up when made and down when freed. A scene that keeps dropping nodes it drew and growing here holds what it no longer shows.
- `screenOf(view)` is the part of the scene the canvas shows, `{ width, height }` in scene units: the canvas's pixels over `view.resolution` (its CSS pixels, as `fitCanvas` keeps them), or, with `pixelPerfect`, over the zoom, only the reference area's side where `cropFrame` cuts the rest. It reads the canvas's size each time: call it in your frame, and what you centre with it stays centred after a resize. With `pixelPerfect` the reference area is centred on the canvas, so the middle of what shows is the reference area's middle, not this size's half.

```ts
ticker(
  () => {
    const { width, height } = screenOf(view)
    ship.x = width / 2
    ship.y = height / 2
    draw(view, stage)
  },
  { signal },
)
```

### A scene in one call

`scene(el, { cable, line, signal, background, antialias, onContextLost, onContextRestored, resolution, onResize })` writes the steps every page with a scene starts with: a canvas that fills `el`, a context, a renderer, the canvas kept at its size, the root group and its pointer events, hit as the renderer draws (`hitTestOf(view)`). cable and line come in as values, as `renderer`'s backend does: island imports neither. The canvas has its size as soon as it is made (so `screenOf(view)` is right at once) and shows `background` then and again after each new size or density (a new size blanks a canvas), cleared by `fitCanvas`'s `onResize`, so it isn't empty while pictures load; only the background, the stage is drawn by `draw`. It starts no loop. It gives back what it made, as plain values: `{ canvas, gpu, view, stage, draw }`, where `draw()` clears the canvas with `background` and draws `stage`, and `draw({ layer })` draws only that layer's nodes over it, uncleared (see Layers). Call it last in your own ticker, so what the frame changed shows in that frame.

```ts
import * as cable from '@nexoamigos/nexo/cable'
import * as line from '@nexoamigos/nexo/line'
import { scene, sprite } from '@nexoamigos/nexo/island'

document.body.style.height = '100vh' // the canvas fills el: give el a size
const { gpu, view, stage, draw } = scene(document.body, {
  cable,
  line,
  signal,
  background: '#1099bb',
})
line.ticker(
  ({ dt }) => {
    ship.rotation += 0.002 * dt
    draw()
  },
  { signal },
)
```

The same, by hand, nothing hidden:

```ts
const canvas = document.createElement('canvas')
canvas.style.cssText = 'display: block; width: 100%; height: 100%'
document.body.append(canvas)
signal.addEventListener('abort', () => canvas.remove(), { once: true })
const gpu = cable.cable(canvas, { signal })
const view = renderer(gpu, { signal, backend: cable })
cable.fitCanvas(canvas, { signal, renderer: view })
const stage = group()
line.events(canvas, stage, {
  signal,
  view: mapPosition(view),
  hitTest: hitTestOf(view),
})
line.ticker(
  ({ dt }) => {
    ship.rotation += 0.002 * dt
    cable.clear(gpu, '#1099bb')
    draw(view, stage)
  },
  { signal },
)
```

- `background` is any `ColorSource`; see-through by default, so `el`'s own background shows. A colour that isn't one throws at once.
- `antialias`, `onContextLost` and `onContextRestored` are passed to `cable` as they are.
- `resolution` and `onResize` are passed to `fitCanvas` as they are: `resolution: (dpr) => Math.min(dpr, 2)` draws fewer pixels on a 3x phone. On each new size or density the scene first clears the canvas with `background`, then calls your `onResize` with `{ width, height, resolution }` (the buffer in real pixels, and the density) and the scene itself, `{ canvas, gpu, view, stage, draw }`. Its first call comes while `scene` runs, before it returns, so lay out from the scene it is handed: `onResize: (size, { stage }) => layout(stage, size)`.
- Aborting `signal` ends the events and the context, and the canvas leaves `el`; your ticker ends with its own signal.
- When you need another renderer (`pixelPerfect`, `roundPixels`) or a worker, write the steps by hand: each is one line above.

### Textures made from nodes

`generateTexture(view, node, { signal, resolution, frame, antialias, clearColor, wrap, wrapS, wrapT })` draws a node once into a texture of its own: a star drawn with graphics once and used by a thousand particles, a thumbnail of a screen. `frame` is line's `Rect` in the node's own space, by default what it covers (`localBoundsOf(node)`, its curves measured as they are drawn into the texture: at its `resolution`, the renderer's `curveTolerance`; a node inside with filters counts the room they draw in, as in a cache); the node's own place, turn and scale are left out, and the frame's corner is the texture's. `resolution` is the renderer's by default, `clearColor` see-through, and it is antialiased as the surface is unless `antialias` says. What comes back is the backend's framebuffer, typed as `GeneratedTexture` (cable's framebuffer as it is, WebGL's types and cable's field names, its picture in `.texture`, so `readPixels` takes it with no cast), stored top row first so it is upright as a sprite, and freed when `signal` aborts. Its texture carries the `resolution` it was drawn at, as Pixi's `generateTexture` does: a sprite, particle or fill of it is the frame's size in scene pixels on any renderer, and a texture drawn at 2 on a HiDPI screen is just sharper, not twice as large. `wrap` (or `wrapS` across and `wrapT` down, apart) is how its texture is read past its edges, with cable `texture`'s names and default, `clamp`: a texture generated with `wrap: 'repeat'` can be a `tiling` or a `pattern`.

```ts
const star = generateTexture(view, starShape, { signal, resolution: 2 })
const field = particles(star.texture, { capacity: 1000 })
const pixels = cable.readPixels(gpu, { target: star }) // RGBA, premultiplied, top row first
```

island holds no DOM: a PNG is the platform's work. With an `OffscreenCanvas` (on the page or in a worker), the pixels made straight again first:

```ts
const { width, height } = star.texture
const straight = new Uint8ClampedArray(pixels.length)
for (let i = 0; i < pixels.length; i += 4) {
  const a = pixels[i + 3]! / 255
  for (let c = 0; c < 3; c++) straight[i + c] = a ? pixels[i + c]! / a : 0
  straight[i + 3] = pixels[i + 3]!
}
const canvas = new OffscreenCanvas(width, height)
canvas
  .getContext('2d')!
  .putImageData(new ImageData(straight, width, height), 0, 0)
const png = await canvas.convertToBlob({ type: 'image/png' })
```

### Preparing a scene

`prepare(view, node)` makes now what the first draw of `node` would make: text textures, bitmap fonts' atlases, graphics' triangles and gradients (and the recording of one kept on the GPU, `batchMode`, and of every render group), the batches and their shaders, and the shaders of filters, soft masks, advanced blend modes and tilings of a frame (cable's `prepareTiling`), so that draw doesn't stall its frame. It walks everything under the node, whatever its `alpha` or `visible` say (a level fading in from alpha 0 is prepared too), masks' nodes and every layer included, and draws nothing; nothing is culled, since what is off the screen now may come in next. It runs to the end in one call: use it on a loading screen.

```ts
prepare(view, levelTwo) // on the loading screen
ticker(() => draw(view, stage), { signal })
```

- A cached node's own texture, particles' buffers and the targets filters draw into are still made on the first draw. Places, filters and blends are read when `prepare` is called.

`prepareInSteps(view, node)` is `prepare` by parts, for a loading screen that keeps moving: the same work in the same order, made a little each time you call its `step({ ms })`, until about `ms` milliseconds have passed (the clock is read between items, so one item, a big text, may run past it). Its work is listed when you call it, as a `PrepareQueue`: what you add to the scene afterwards isn't in it. `done` says when all is made; `step` after that does nothing, and throws once the renderer has ended. It has no loop or timer of its own: call `step` from yours, in a worker too.

```ts
const job = prepareInSteps(view, levelTwo)
ticker(
  () => {
    spinner.rotation += 0.1
    job.step({ ms: 8 })
    if (job.done) startLevel()
    draw(view, loadingScreen)
  },
  { signal },
)
```

### Cached nodes

`cacheAsTexture: { resolution, antialias, scaleMode }` on any node draws it, with everything in it, once into a texture of its own, then shows that texture as one quad with the node's own place, alpha, tint, mask and filters: a HUD of a hundred shapes that rarely changes costs one quad a frame. The texture is drawn again only when these settings change, when the draw's resolution does, or after `updateCacheTexture(node)`: a change inside shows then, and not before. `null`, the default, draws the node as it is, and its texture is freed on the next draw.

```ts
const hud = group({ cacheAsTexture: { resolution: 2 } })
// … shapes and texts inside
score.content = '1200'
updateCacheTexture(hud) // drawn again on the next draw
hud.cacheAsTexture = null // drawn as it is from now on
```

- The texture holds what the node covers in its own space (`localBoundsOf`, its curves measured as they are drawn into it: at its resolution, the renderer's `curveTolerance`), and for a node inside with filters, the room they draw in (its area out to whole pixels and their padding), so a blur or a glow isn't cut at its edge; at `resolution` real pixels per scene pixel (the draw's by default), antialiased as the surface unless `antialias` says, read `linear` unless `scaleMode` says. It is stored top row first, freed when the renderer's signal aborts or the cache is turned off; while its size holds, it is drawn over again in place.
- The tree doesn't change: events reach the nodes inside as before, and `boundsOf` measures them. `hitTestOf(view)` hits them as the texture shows them (see _Pointer events_).
- As a stencil mask's shape, a cached node counts by what is in it, drawn as it is, not by its texture, and the pointer is tested so too; a soft mask draws its picture as any node, through its caches, and is hit so.
- With `roundPixels` or pixel snapping, what is drawn into the texture snaps to its whole pixels, and the quad to the draw's grid.
- `updateCacheTexture` on a node with no `cacheAsTexture` throws: nothing is cached there to update.
- A node you drop takes its texture with it when you `release` it (see renderer and draw); `cacheAsTexture = null` frees it on the next draw too.

### Render groups

`renderGroup: true` on a group records its children once on the GPU, in the group's own space (cable's `recording`), and every draw after only replays that recording under the group's place, tint and alpha. Moving, turning, scaling or fading the group costs nothing per child: 100 000 sprites in a world that scrolls are drawn without walking them. Grown to twice the size its curves were cut for, or under half, it is recorded again by itself, so its curves stay as fine on screen. **A change inside a render group shows only after `updateRenderGroup(group)`**: a child's place, colour, texture, `visible`, `zIndex`, a child added or removed. The group's own fields need no call.

```ts
const world = group({ renderGroup: true })
// … 100 000 sprites inside
world.x -= 2 // scrolls, nothing recorded again
world.children[3].x += 10 // a change inside
updateRenderGroup(world) // recorded again on the next draw
```

- What can't be recorded is drawn as always, in its place between the recorded runs: a child with a mask, filters, a blend mode of its own (anything but `inherit`), `cacheAsTexture`, particles, signed-distance bitmap text, or a render group of its own. Each one cuts the recording in two, so a few are cheap and one between every two sprites is not. Nodes in a `layer` are drawn with their layer, as anywhere. Smooth graphics are recorded too, in runs of their own: going from plain leaves to smooth ones and back starts another run each time.
- A `cullable` node inside a render group throws: one recording can't skip part of itself yet. Make the group itself `cullable`, and it is skipped whole when it is off the target.
- Curves inside are rounded for the size the group had when it was recorded: zoom far into one and call `updateRenderGroup` to round them again. It is recorded again by itself when the draw's resolution or the renderer's `curveTolerance` changes, and after a lost context.
- As a stencil mask's shape, or measured by a filter or `prepare`, a render group is walked as any group. Bounds and hit tests read the nodes, as everywhere: they don't wait for `updateRenderGroup`.
- `resourcesOf(view).recordings` counts its recordings, one per run between children drawn live. `release` frees them, and so does `renderGroup = false`, on the next draw; `prepare` records it ahead.
- `release` a child while its render group is still drawn, and the group's recordings are freed with the child's text texture (anything made for it): the next draw records the group again, as `updateRenderGroup` would, so it never draws a freed texture.
- End a bitmap font (its `signal`) while a render group drawing its text is still drawn, and the group's recordings are freed with the font's atlas: the next draw records the group again, and throws, saying the font was ended, if the text is still in it, as drawing it anywhere else does. A texture you made yourself and freed (a sprite's, a mesh's, a texture fill's) isn't watched, in a render group or out of one: take its nodes out of the scene before you free it. Drawn after it is freed, live or in a group's replay, cable throws, saying so.
- `updateRenderGroup` on a node that isn't a render group throws: nothing is recorded there to update.

## Nodes

Every node maker takes its options and line's common fields (`x`, `y`, `rotation`, `scaleX`, `alpha`, `zIndex`, `blendMode`, `mask`, `filters`…) in one object, and returns plain data with a `kind`. Change any field whenever you like; the next `draw` shows it (inside a cached node, the draw after `updateCacheTexture`; inside a render group, the draw after `updateRenderGroup`).

Beside line's fields, every island node has a `tint`, any opaque `ColorSource`, white by default: it is multiplied into what the node draws and everything in it, down the tree as `alpha` is, so a group in `0xff8080` reddens all it holds and a child's own tint multiplies in. It reaches every kind: a sprite's, tiling's and nine-slice's texture, `text` and `bitmapText` (times its `fill`), a graphics' fills and strokes (times their colour), meshes, and particles (times each particle's own `tint`). A cached node's quad is drawn in its tint, so changing it costs no redraw of the texture; `generateTexture` draws the node in its own. The tint's see-through part is `alpha`: a colour with an alpha of its own throws, saying to write it in `alpha`. A number is a whole `0xRRGGBB`: a fractional one (`Math.random() * 0xffffff`) throws, saying to round it down with `Math.floor`. Hit testing doesn't see it.

Every island node also has `skewX` and `skewY`, in radians, 0 by default: they slant it around its origin. `skewX` leans its vertical lines (the bottom goes right as it grows), `skewY` its horizontal ones (the right end goes down). A shadow on the floor is the same sprite slanted and flattened: `sprite(hero, { skewX: radians(-40), scaleY: 0.3, alpha: 0.4 })`. Drawing, hit testing, `toLocal`, `toGlobal` and filters all see the slant.

| Maker                                                             | What it is                                                                                                                                                                                     |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `group(fields)`                                                   | A node that holds others and moves them together. Groups nest.                                                                                                                                 |
| `sprite(texture, { frame, anchor, width, height, … })`            | A texture, or a frame of it. `anchor` is the point at `x, y`, 0 to 1 (`[0.5, 0.5]`: its centre).                                                                                               |
| `tiling(texture, { frame, width, height, offset, tileScale, … })` | A texture, or a frame of it, repeated over an area; a whole texture is made with `wrap: 'repeat'`. Move `offset` to scroll (scene pixels); `tileScale: [2, 2]` draws each tile twice its size. |
| `nineSlice(texture, { frame, width, height, borders, … })`        | A texture, or a frame of it, stretched in the middle, its corners kept: a frame or a button that grows. Smaller than its borders, it shrinks them all alike, as Pixi, so nothing crosses.      |
| `graphics(fields)`                                                | Vector shapes: write a path, then `fill` or `stroke` it.                                                                                                                                       |
| `triangles(texture, { positions, uvs, indices, … })`              | Your own triangles with a texture.                                                                                                                                                             |
| `bendable(texture, { width, height, columns, rows, … })`          | A grid whose points you move: a flag, water. `pinCorners(node, corners)` puts it on four corners with perspective.                                                                             |
| `alongPath(texture, points, { width, … })`                        | A texture stretched along a path: a trail, a rope; an equal share of it from point to point, as Pixi's rope.                                                                                   |
| `shaderMesh(program, { attributes, vertices, positions, … })`     | A mesh drawn by a program of your own (Pixi's `Mesh({ geometry, shader })`), in the tree as any node.                                                                                          |
| `text(content, { fontFamily, fontSize, fill, … })`                | Text the browser draws, every script it knows, right-to-left included.                                                                                                                         |
| `bitmapText(font, content, { fontSize, fill, … })`                | Text from a bitmap font: cheap to change every frame; a signed-distance one is sharp at any size.                                                                                              |
| `particles(texture, { capacity, frames, … })`                     | Many quads of one texture as typed-array columns: tens of thousands moving every frame.                                                                                                        |

A sprite, a tiling and a nine-slice are the size of what they show while their `width` and `height` are `null`, the default: their `frame`, or their whole texture. So `hero.texture = jumping` is the whole swap: the next draw, `boundsOf` and the hit test all take the new picture's size. A number keeps that size whatever it shows, and each side is its own (`width: 64` with `height: null` stretches only across). Their `frame` is `null` by default too: the whole texture, whichever it is. To read the size a `null` stands for, `sizeOf(node)` (`{ width, height }`, the size it is drawn at). A texture's `resolution` (line's `TextureLike`, cable's `texture(gpu, image, { resolution })`, 1 by default) is how many of its pixels make one scene pixel, as Pixi's `TextureSource.resolution`: everything that takes its size from the texture divides by it — a sprite's frame (where a trimmed one sat too), a tiling's tiles, a nine-slice's frame or whole texture, a particle's frame, graphics' `image` and a global texture fill, a path strip's width — so a sheet packed at half size (`resolution: 0.5`) is drawn at its full-size twin's size. Frames stay in the texture's own pixels; a nine-slice's `borders` are in scene pixels, as Pixi's `leftWidth`, `topHeight`…, so the same borders serve a texture at any resolution.

### Sheets and animations

- `grid(texture, { width, height })` cuts a sheet into equal frames, left to right, then top to bottom.
- `animation(sprite, frames, { fps, loop })` is plain data, `fps` above 0 (another throws); `advance(animation, dt)` moves it on, in your ticker. Nothing runs by itself. A negative `dt` plays it backwards: before its start a looping one wraps round from its end, and one that doesn't loop stays on its first frame. A time on a frame's start shows that frame: `advance(play, 31 * 1000 / 60)` at 60 fps is frame 31, though `1000 / 60` isn't exact.
- `animation(sprite, frames, { durations, loop })` gives each frame its own ms instead, one for each frame, as a GIF or an Aseprite sheet says: `animation(eye, blink, { durations: [2000, 80, 120] })`. It takes `fps` or `durations`, not both; a wrong count, or a duration that isn't more than 0, throws. Its `fps` is `null`; setting one on it throws on the next `advance` (it would change nothing): make a new animation.
- Atlases come from line's `loadAtlas`: `sprite(cable.texture(gpu, atlas.image, { resolution: atlas.resolution }), { frame: atlas.frames.walk_0 })`, and `animation(hero, atlas.animations.walk, { fps: 10 })`; an Aseprite sheet's own ms are in `atlas.durations` by frame name: `animation(hero, names.map((n) => atlas.frames[n]!), { durations: names.map((n) => atlas.durations[n]!) })`. A sprite of a trimmed frame is the size of its picture before trimming, and the frame is drawn where it sat in it, so a trimmed animation stands still and its anchor means the whole picture. A turned frame (a `Frame`'s `turn`, Pixi's `Texture.rotate`, as `loadAtlas` gives a rotated one) is drawn upright, each corner reading its rectangle where Pixi's turned texture reads it, and on a quarter turn with the rectangle's sides swapped: an animation carries each frame's own turn. Particles draw whole, upright frames: a trimmed or turned one throws. A tiling and a nine-slice take a `frame` too, trimmed and turned ones included. A nine-slice of a frame stays in the batch: its cells read inside the frame, upright, and a trimmed one's see-through border is left out, what it holds filling the box with its `borders` measured from its edges, as Pixi's NineSliceSprite reads a trimmed texture. A tiling of a frame is drawn apart, in a draw call of its own (cable's `renderTiling`): the GPU's repeat can only repeat a whole texture, so its shader finds each pixel's place in its tile, maps it into the frame, turned as a sprite reads it, and reads half a texel inside the frame, so the frames packed around it never bleed in; a trimmed frame's tile is its picture before trimming, the see-through border left empty. Inside a render group it is drawn live, between the recorded children. A tiling of a whole texture stays in the batch, on the GPU's repeat: the texture must have been made to repeat both ways (cable's `texture` or `framebuffer`, or `generateTexture`, with `wrap: 'repeat'`). island reads a texture as it was made, as `pattern` does: drawing a whole-texture tiling of one made to `clamp` or `mirror` throws, saying so. A texture that doesn't say how it wraps (a `TextureLike` with no `wrapS` or `wrapT`) is drawn as it is.

### Graphics

- Path: `moveTo`, `lineTo`, `quadraticTo`, `bezierTo`, `arc`, `arcTo` (Canvas 2D's arc tangent to the line in and the line out), `arcToSvg` (SVG's elliptical arc, its turn in degrees, as `svgPath`'s `A`), `closePath`. Shapes, each its own closed run: `rect`, `roundRect`, `circle`, `ellipse`, `poly` (after an ellipse the pen is where it starts, `(x + rx, y)`, as Canvas 2D's). The words are Canvas 2D's.
- More shapes, with Pixi's names, parameters and geometry: `star(g, x, y, points, radius, innerRadius, rotation)` (inner radius half the radius when 0), `regularPoly(g, x, y, radius, sides, rotation)`, `roundPoly(g, x, y, radius, sides, corner, rotation)`, `roundShape(g, points, radius, useQuadratic)` (each point may have its own `radius`; 0 keeps it sharp), `filletRect(g, x, y, width, height, fillet)` (round corners, bitten inward when negative) and `chamferRect(g, x, y, width, height, chamfer)` (corners cut off). Polygons start straight up, turned by `rotation`.
- `fill(g, color)` and `stroke(g, { width, fill, join, cap, pixelLine })` take the path written since the last one; with nothing written since (no shape, no hole cut), they take the last one's path again, so `rect`, `fill`, `stroke` outlines the rectangle it filled, as Pixi does. A stroke is `width` wide, centred on the path; a negative `width` covers the same band, as Pixi draws it. Where it turns, its segments meet where their inner edges cross, so a see-through stroke is as even at its joins as along its lines; only a turn sharp enough that the crossing falls past the shorter segment (a hairpin) overlaps there, as Pixi's does. `pixelLine: true` draws a stroke one pixel of the surface wide at any size, turn or skew, as Pixi's: `width`, `join`, `cap` and `miterLimit` are left out, and each segment is a quad one pixel across that ends at its points, what a GL line covers on a smooth surface. It is hit and measured as drawn (half a pixel each side in the hit test; half a unit of the space `boundsOf` measures in). Its triangles are made where it is drawn, each draw: a render group draws such a node live, and it isn't kept on the GPU whatever its `batchMode`. `cut(g)` takes it out of the last fill: a hole. `erase(g)` empties the node.
- Where an outline crosses itself (a star drawn in one stroke), `fill(g, color, rule)` fills it as Canvas 2D's `fill(rule)` and SVG's `fill-rule` do: `'nonzero'`, the default, fills what the outline goes round at all (the whole star), `'evenodd'` what it goes round an odd number of times (the star with its middle left empty). Holes cut in it are left empty either way. `smoothGraphics` smooths the edges of what is filled, not the lines it was drawn with. Pixi's earcut fills such an outline past its edges.
- Besides a colour, `fill` and a stroke's `fill` take a gradient, a pattern or a texture:
  - `linearGradient({ start, end, colorStops, textureSpace, matrix, wrapMode })` runs from `start` to `end`; `radialGradient({ center, innerRadius, outerCenter, outerRadius, colorStops, textureSpace, matrix, wrapMode })` from the circle at `center` (offset 0) to the one at `outerCenter` (offset 1), as Canvas 2D's `createRadialGradient`: each point takes the colour of the largest circle between and beyond them that passes through it. When one circle holds the other that fills the plane; when not (the start circle reaching outside the end one, or larger than it), it is a cone touching both, and nothing is painted outside it. Two equal circles make no gradient: it throws. `colorStops` are `{ offset, color }`, offsets from 0 to 1. `textureSpace` is `local` by default (0 to 1 over the box of each shape filled on its own, each run from a move or each `rect`, `circle`…: `[0, 0]` its top left, `[1, 1]` its bottom right; for a stroke, that box grown by `width` on every side, sign included, so a negative width shrinks it and past half the shape turns the gradient around) or `global` (the node's own pixels). `matrix` (`[a, b, c, d, tx, ty]`, no change by default) places the gradient's points in that space, as a pattern's matrix places its texture: a point (x, y) of it lands at (a·x + c·y + tx, b·x + d·y + ty). A stretch or a slant takes the gradient with it: a linear one's stripes lean, a radial one's circles become ellipses; one that squashes it flat throws. `wrapMode` says what lies past a gradient's ends (a radial one's end circle, and inside its start circle): `clamp` (the end colours, by default), `repeat` or `mirror`.
  - `pattern(texture, { repetition, matrix, textureSpace })` repeats a texture: `repeat`, `repeat-x`, `repeat-y` or `no-repeat`. The texture must have been made to wrap so (cable's `wrapS` across, `wrapT` down); `pattern` throws, naming both, when they differ. Without repeating, a texture's edge pixels stretch past it. `matrix` and `textureSpace` place it as a texture fill's do (below), except that `textureSpace` is `global` by default: one texture pixel per node pixel. A pattern is frozen, so its `matrix` is given when it is made; to move it, make another.
  - `{ texture, matrix, color, textureSpace }` lays a texture over the shape, placed by `matrix` (`[a, b, c, d, tx, ty]`) and multiplied by `color`. `textureSpace` is `local` by default, as Pixi's and as the gradients': the texture is stretched over the shape's box (a stroke's grown by `width` on every side, as a gradient's) and `matrix` places it in that box's 0 to 1, so `[0.5, 0, 0, 0.5, 0, 0]` repeats it twice each way on a texture made to wrap. `global` is one texture pixel per node pixel, `matrix` going from the texture's pixels to the node's. Until now a texture fill was always `global`: one that relies on that writes `textureSpace: 'global'`. A `matrix` with no inverse (flat, `a × d = b × c`, or not all numbers) throws, in `pattern`, `fill` and `stroke`: no point could find its place in the texture.
  - Gradients and patterns are frozen: changing one throws. A renderer paints each gradient's colours once, along a 1024-pixel strip on a small canvas (a worker too), and keeps the 256 strips it used last (1 MB of the GPU), freeing the least recently used past them, unless a recording reads it (a render group's, a graphics kept on the GPU: they keep theirs until they are recorded again or freed) or the draw under way used it (a draw with more gradients than that keeps them all until the next); one freed is painted again if its stops come back. The GPU works out, for every pixel, where along the strip it is. The strip holds only the stops, however their colours are written (`'red'`, `'#f00'`, `0xff0000`): gradients with the same stops share it, linear or radial, wherever they are placed and however they wrap, so a gradient made anew each frame to move, turn or grow it costs no new strip; one whose stops change every frame paints a new strip each time, and the old ones are freed as more come.
- `image(g, texture, { tint, x, y, width, height })` adds a texture as a rectangle of its own, its own size at 0, 0 unless told, multiplied by `tint`: a fill with the texture stretched over it, as Pixi's `GraphicsContext.texture`. The path being written stays as it is; the rectangle is a fill like any other (`cut` cuts a hole in it). Graphics has no transform of its own to move or turn what comes next: place the node, or a child.

```ts
const health = linearGradient({
  start: [0, 0],
  end: [1, 0],
  colorStops: [
    { offset: 0, color: 'red' },
    { offset: 1, color: 'lime' },
  ],
})
roundRect(bar, 0, 0, 120, 12, 6)
fill(bar, health)
```

- Colours are line's `ColorSource`, as everywhere in island: `0xRRGGBB`, a CSS colour (`'tomato'`, `'rgb(255 99 71 / 50%)'`) or `[r, g, b, a?]` from 0 to 1, not premultiplied (half-transparent red is `[1, 0, 0, 0.5]`); island premultiplies it. Smooth edges come from cable's `antialias: true`.
- `svgPath(g, d)` writes an SVG path's `d` text into the path (every command, arcs as curves); fill or stroke it after. It only reads text, so it works in a worker. `svg(g, text)` draws a whole SVG file: `path`, `rect`, `circle`, `ellipse`, `line`, `polygon` and `polyline` inside `svg` and `g`, with their fill, stroke, stroke width, `stroke-linecap`, `stroke-linejoin` and `stroke-miterlimit` (SVG's own butt, miter and 4 when unset), opacities and the linear and radial gradients they name; a path's subpaths are filled together by its `fill-rule`, as a browser fills them (a hole that winds the way its outline does, under `nonzero`, is filled; shapes that overlap are filled once). Its `viewBox` is fitted into its `width` and `height` as a browser fits it (`preserveAspectRatio` included), without clipping, and each element's `transform` list (`matrix`, `translate`, `scale`, `rotate`, `skewX`, `skewY`) applies to it and what it holds, inside its groups' and the viewBox. `svg` is island's one function that needs a page (the browser's `DOMParser`): in a worker it throws, saying to use `svgPath`. What it can't draw (text, images) is reported and skipped; what it draws otherwise than the file says is reported too.
- `fill` and a stroke's `fill` also take Pixi's `{ color, alpha }`: `fill(g, { color: 0xff0000, alpha: 0.5 })` is half-transparent red, the alpha (0 to 1) multiplied into the colour. The alpha is written in one place: a colour with an alpha of its own (`'rgb(255 0 0 / 50%)'`, `[1, 0, 0, 0.5]`) and an `alpha` beside it throws, saying so; without `alpha`, the colour's own is used.
- `svgOf(g, { precision, href })` writes what a node has drawn as the text of an SVG file, the other way from `svg`: a `<path>` for each shape it filled or stroked (holes cut out even-odd, as is a fill with the `'evenodd'` rule; circles and arcs as SVG arcs), gradients placed in the file's units, numbers with `precision` decimals (2), and a `viewBox` round `localBoundsOf`, so `svg` reads it back moved by the box's corner. A texture (a texture fill, a pattern, `image`) is a `<pattern>` with an `<image>` at `href(texture)`, multiplied by its colour through a filter; a texture keeps no address, so one with no `href` throws. A pattern that doesn't repeat both ways throws (an SVG pattern always does); a `pixelLine` is a one-pixel `non-scaling-stroke`. It only reads the node, so it works in a worker.

```ts
svgPath(icon, 'M10 10 H 90 V 90 H 10 Z')
fill(icon, 'gold')
svg(logo, await (await fetch('/logo.svg')).text()) // on the page
```

- Curves are cut into straight segments no farther than `curveTolerance` real pixels from them (the target's): circles, ellipses, arcs, round corners and Bézier curves alike. A whole circle or ellipse takes a multiple of 4 segments (as many more as that needs, never fewer), so its points fall on its axes: it is as wide and tall as drawn, and its bounds are its full size. 0.25 by default; smaller is rounder and costs more triangles (0.03 rounds a circle about as finely as Pixi does). Set it for the whole renderer, `renderer(gpu, { …, curveTolerance: 0.1 })` or later `view.curveTolerance = 0.1` (a plain field read on every draw, as `resolution`), or for one node, `graphics({ curveTolerance: 0.03 })` or `g.curveTolerance = 0.03`; a node's `null` (the default) takes the renderer's. A value of 0 or less, or not a number, throws. `boundsOf` and `localBoundsOf` take the node's own, or 0.25 at scene size; for the box of exactly what a renderer draws, pass it: `boundsOf(node, { root, view })`. `hitTest` has no renderer: it takes the node's own, or 0.25; `hitTestOf(view)` cuts them as that renderer draws them.
- Triangles are made again only when the node changed, when its `curveTolerance` or the renderer's does (going back finds the old ones), or when its scale on screen moves to another power of two (curves are flattened by their size on screen). A node erased and drawn again with the same shapes in the same order (only colours or paints new, as when a gradient is animated) keeps each one's triangles and only works out where they read the new paint.
- `batchMode` says how a node's triangles reach the GPU, with Pixi's names. `batch`: moved to the screen on the CPU and added to the batch on every draw, with the sprites and shapes around it, so many small shapes are one draw call. `no-batch`: recorded on the GPU once for each size its curves are made at (cable's `recording`), and drawn from there with its matrix and tint as the GPU's own, a draw call of its own but no copying per frame: a large SVG that turns and grows costs the same each frame as a still one. `auto`, the default, keeps a node on the GPU from 210 points (its triangles' corners, every fill and stroke counted), where moving them costs more than the draw call: measured with 500 shapes turning, and near Pixi's 200. Either way the picture, the order with what is drawn before and after, masks, filters, blends, caches and hit tests are the same. A node's recordings are kept while it is unchanged, every size it was drawn at. When it changes, the new triangles are recorded into the recordings it had (cable's `rerecord`): a shape that changes every frame makes no new GL objects, and copies its triangles over the ones on the GPU while it doesn't grow. A recording no size takes after a change is freed at the next change; all of them are freed by `release` or when the renderer ends; after a lost context they are recorded anew.

### Smooth graphics

`smoothGraphics({ … })` is a node drawn with the same calls as `graphics` (`rect`, `circle`, `fill`, `stroke`, `cut`, `svg`, …) whose edges are smooth without multisampling, as Pixi's `SmoothGraphics`: each point of a fill or stroke is a joint the GPU places where it lands (cable's `recordSmooth`), and each edge gets about one pixel of coverage worked out there. For a surface made without `antialias`, a framebuffer you draw into without it, or thin lines and zooms where multisampling's few samples leave steps. On a smooth surface, a `graphics` node is already smoothed by the GPU (and so are caches, `generateTexture` and filters, made as the surface is), and costs less to build: keep `graphics` unless the edges need this.

```ts
const badge = smoothGraphics({ x: 50, y: 50 })
circle(badge, 0, 0, 40)
fill(badge, 0xde3249)
stroke(badge, { width: 2, fill: 'white' })
add(stage, badge, { signal })
```

- `batchMode` says how its shapes reach the GPU, as on `graphics`, with Pixi's names. `batch`: moved on the CPU into one shared smooth batch every draw, with the smooth nodes around it, so many small shapes are one draw call. `no-batch`: recorded on the GPU once for each size its curves are made at, drawn under its matrix and tint, a draw call of its own. `auto`, the default, keeps it on the GPU from 140 vertices (its joints, every fill and stroke counted): measured with 500 smooth shapes turning, where moving them costs more than the draw call. A round rectangle, a star, a small circle or a line is batched. Either way the picture is the same (a pixel may land a level apart: the CPU moves points in 64-bit floats, the GPU in 32). A change records a kept one again; after a lost context it is recorded again; `release` frees its recordings and `resourcesOf` counts them.
- Fills, holes, strokes with their `join`, `cap` and `miterLimit`, colours, gradients, patterns and texture fills, tint, alpha and blend modes are drawn as on `graphics`. Curves are cut by `curveTolerance` as there.
- A stroke's `pixelLine: true` keeps its `width` in CSS pixels at any scale (scene pixels at the draw's `resolution`), with its joins and caps (on `graphics` a pixel line is always one real pixel wide and has neither). It is recorded for each draw resolution it is drawn at.
- A stroke's `dash: { dash, gap }` draws it in dashes `dash` long and `gap` apart along its path, starting again at each run of it (a shape, or a `moveTo`), each end with the same pixel of coverage as its edges: `stroke(routes, { width: 5, fill: pink, dash: { dash: 12, gap: 6 } })`. They are in the node's own pixels and scale with it, as the width does; a pixel line's are in CSS pixels. A `dash` of 0 draws nothing, a `gap` of 0 the whole line; either below 0 throws, and so does a dash on a `graphics` node (its triangles have no coverage to work dashes out with). The dash is copied when the stroke is drawn. To change dashes every frame, set the node's `dash` field: `routes.dash = { dash, gap }` gives every stroke of the node those dashes over its own (its solid ones too; `null`, the default, gives each its own again), read at each draw as `tint` is: nothing is built or recorded again, batched or kept, and it costs what fixed dashes cost (measured with 1,000 small and 100 large nodes moving); below 0 throws when drawn. Inside a render group or a cached node it shows after `updateRenderGroup` or `updateCacheTexture`, as any change there. A node with dashes (its strokes' own, or its `dash`) is drawn by a program that works them out, in a smooth batch of its own, so solid nodes pay nothing for them (measured: about a tenth less for 1,000 small ones); going from solid smooth nodes to dashed ones and back draws what is batched each time, as going from `graphics` to `smoothGraphics` does. Fills have none. It is measured and hit as the whole line, gaps included.
- Inside a render group its shapes are recorded in the group's space with the other smooth leaves next to them, a run of their own, and replayed under the group: moving the group records nothing again; as a shape mask it writes its shapes as triangles; it is measured and hit by its shapes, without the coverage at their edges, a pixel line `width` wide (in the hit test's target pixels; `width` units of the space `boundsOf` measures in).

### Text

- `text` takes a `TextStyle`: `fontFamily`, `fontSize`, `fontWeight`, `fontStyle` (`'normal'`, `'italic'`, `'oblique'`), `fontVariant` (`'normal'`, `'small-caps'`), `fill`, `align`, `wordWrap`, `breakWords`, `wordWrapWidth`, `lineHeight`, `stroke { color, width }`, `dropShadow { color, blur, distance, angle }`. Colours are any `ColorSource`; a CSS colour reaches the browser as written. `fill` and the stroke's `color` also take the `linearGradient` and `radialGradient` graphics fill with, matrix and `wrapMode` included, worked out pixel for pixel as graphics' are: `local`, 0 to 1 over each line's band of the text's box (its whole width, one line high), so every line shows the whole gradient; `global`, in the text's own pixels from its box's top left. The letters or outline are painted white on a layer of their own and the gradient kept where they are, once each time the text is painted. Change `content` or `style` and it is drawn again on the next `draw`, and only then.
- `wordWrap` moves a word to the next line when the line would grow past `wordWrapWidth`; a word wider than that alone keeps a line of its own, or, with `breakWords` (Pixi's), starts a line and is cut where it stops fitting, its pieces on lines of their own. `text` and `bitmapText` wrap by the same rule (`wrapUnits`).
- `letterSpacing` is CSS pixels between letters, as CSS's and Pixi's (negative closes them up), 0 by default, on `text` and `bitmapText` alike. A `text`'s width counts the gaps between its letters, not one after the last, and the browser's Canvas 2D spaces them (Chrome 99, Firefox 115, Safari 18.4; without it, a spacing other than 0 throws). A `bitmapText` adds it after every character and its width counts the last one too, as Pixi's; a line breaks when it is over `wordWrapWidth` without that last one.
- A `text`'s content may be runs, each in style fields of its own over the text's: `text([{ text: 'PixiJS', style: { fontWeight: 'bold', fill: 'gold' } }, { text: ' ships tags' }], { fontSize: 28 })`. A run changes its letters' font (`fontFamily`, `fontSize`, `fontWeight`, `fontStyle`, `fontVariant`), `fill`, `stroke` and `letterSpacing`; the lines, wrapping, alignment, line height rule, shadow and `trim` are the text's. Lines wrap across runs as a string's do (a word may cross runs), every run on one baseline, and a line is as high as its tallest font's ascent and descent unless `lineHeight` says. `tagged(markup, tagStyles)` writes runs from Pixi's tags, `<bold>…</bold>`: a pure function, so what is drawn is the runs it gives. `splitText` takes a text in one style: one in runs throws, saying so.
- `trim: true` cuts a `text` to its ink, as Pixi's `trim`: its width, height, anchor, bounds and hit test are its letters' own ink and half its stroke around it, instead of the font's whole line, measured by the browser (`measureText`'s `actualBoundingBox`, nothing read back from pixels, so in a worker too). Its shadow stays out of it. WebKit measures the ink only from top to bottom: there its sides are the letters' advance, a few pixels wider.
- `scaleMode` is how a `text`'s texture is read drawn larger or smaller than it was painted, as Pixi's `textureStyle.scaleMode`: `'linear'` (the default) smooths it, `'nearest'` keeps its pixels as blocks. A change makes its texture again.
- `resolution` is real pixels per CSS pixel its texture is painted at, as Pixi's `Text`: `text('Alice', { resolution: 2 })` stays sharp scaled up to twice its size. `null`, the default, takes the draw's (the renderer's `resolution`, a cache's or `generateTexture`'s). A change paints it again.
- A `text` is laid out and painted again only when its content or style changed, compared by value (a style changed in place counts): its bounds, asked every frame, measure nothing while it stays the same. A text drawn before its web font has arrived is drawn in the fallback, asks the browser for the font (`fonts.load`, on the page or in a worker) and is laid out and painted again in the first frame after the font arrives, also when the font comes through glyph's `loadFont` (which puts it in the page once loaded) or is taken out; a font that fails to load leaves the fallback, as a browser does.
- To skip those frames in the fallback, wait for a web font before the first `draw` of its text (glyph's `loadFont`, on the page or in a worker).
- `bitmapFont({ fontFamily, characters, signal })` draws a font's characters once into a signed-distance atlas, in the browser (`fontWeight`, `fontStyle` and `fontVariant` as a text's), with the kerning the browser gives every pair of its characters, in its order (measured once, n² pairs); its `signal` frees it. Its atlas is 512 pixels wide: a glyph wider than that with its padding (a `fontSize` of several hundred) throws, saying to make it smaller, as a bitmap text is drawn at any size. `distance: false` keeps the glyphs as the browser drew them instead of as signed distances: plain pixels drawn `nearest`, for a pixel font scaled up in blocks (Pixi's `textureStyle: { scaleMode: 'nearest' }`). `bitmapText` lays text out from it, or from a font line's `loadBitmapFont` read from a `.fnt` file: a pixel font is drawn as its pixels, crisp at whole sizes (`nearest`), a single-channel distance one as `bitmapFont`'s, and kerning pairs move the characters. A font file's `base` places its lines as Pixi does: each is moved down by `lineHeight - base` (the font's pixels, scaled), and the block's height counts it. A line height above the font size centres the glyphs in each line, by half the difference, when that moves them further than `base` does: the text's own `lineHeight`, or else a font file's (a font `bitmapFont` draws is said `origin: 'drawn'` and isn't centred in its own, as Pixi's drawn fonts aren't). A character the font doesn't have is reported once and skipped.
- There is no HTML text in the canvas: real HTML goes over it.
- `splitText(node, { add, signal, charAnchor, wordAnchor, lineAnchor })` and `splitBitmapText(node, …)` cut a text into a node per character, each where it was drawn, and give `{ group, chars, words, lines }`: `group` stands where the text stood (every common field of it but its listeners) and holds a group per line, a group per word in each, and a `text` (or `bitmapText`) per character in each word. Each anchor is `[x, y]` from 0 to 1, as a leaf's `anchor`: the point at the part's `x, y`, which it turns and scales around (the top left by default). Spaces have no node. The parts go in their groups with line's `add`, given as a value (island imports no other module's code), so line knows each one's group, until `signal` aborts. The text you split is left as it is: add `group` to the scene instead, and split again when the text changes.

```ts
const title = splitBitmapText(bitmapText(font, 'GAME OVER', { fontSize: 64 }), {
  add,
  signal,
  charAnchor: [0.5, 1],
})
add(stage, title.group, { signal })
ticker(
  ({ now }) => {
    title.chars.forEach((c, i) => (c.rotation = Math.sin(now / 200 + i) * 0.2))
    draw(view, stage)
  },
  { signal },
)
```

- Split, a `text` loses what joins its characters: ligatures, scripts whose letters connect (Arabic). Each character starts where the whole drew it, the kerning before it counted. Each of its characters is a texture of its own; a `bitmapText`'s share the font's atlas.

### Particles

- `addParticle(container, fields)` adds one, with these fields (`x`, `y`, `rotation`, `scaleX`, `scaleY`, `anchorX`, `anchorY`, `tint` as any `ColorSource`, opaque, kept in its column as `0xRRGGBB`, its alpha in `alpha`: a tint with an alpha of its own throws) and `frame`, which of the container's `frames` it shows. `removeParticle(container, index)` moves the later ones down, so the order (which is on top) is kept. To remove many, `removeParticles(container, isDead)` asks `isDead(index)` of each once and moves the rest down in one pass, their order kept: `removeParticles(sparks, (i) => sparks.columns.alpha[i]! <= 0)` (measured in Bun: 5000 of 100 000 in 7.8 ms, where removing them one by one takes 147). A particle with no alpha covers nothing, not even a mask's stencil.
- `container.columns` holds one typed array per field; change them in place, and the first `count` entries are drawn. The capacity is fixed: past it, `addParticle` throws.
- Drawn in one call of its own, each quad's corners worked out on the GPU from the columns. `dynamicProperties` (`position`, `rotation`, `vertex`, `uvs`, `color`; only `position` by default) says which columns are copied to the GPU on every draw; the rest are copied on the first draw and again after `updateParticles(container)`, `addParticle`, `removeParticle` or `removeParticles`. A changed tint with `color` not dynamic shows after `updateParticles`.
- The container is a node: it moves, fades, masks and filters as any other. `bun packages/nexo/src/client/island/particles.bench.ts` measures it in two cases (100 000 particles in about 0.9 ms of CPU a frame with position and rotation dynamic, 1.3 ms with everything, measured on the maintainer's machine). A filter on the container measures what it covers on the CPU, particle by particle; a `filterArea` skips that.

## Blend modes, masks, filters

These are line's shared fields; island draws them.

- `blendMode`: every one of Pixi v8.23's, and CSS's `hue`. The GPU's own blending mixes each pixel as it lands, with Pixi's factors; the 22 advanced ones draw the node alone, copy what is below it only for the nodes that need it, and mix the two in one pass. A group in an advanced mode mixes as one picture. Their formulas are W3C Compositing and Blending Level 1's, as CSS `mix-blend-mode` and Canvas 2D, so a colour matches the HTML around the canvas.

  | Mode                                                                                                                                                                           | How      | What it does (`s` the node, `d` what is below, premultiplied)                                             |
  | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------- | --------------------------------------------------------------------------------------------------------- |
  | `inherit`                                                                                                                                                                      | —        | its group's mode (the default)                                                                            |
  | `normal`                                                                                                                                                                       | GPU      | `s + d (1 − αs)`: laid over                                                                               |
  | `add`                                                                                                                                                                          | GPU      | `s + d`: adds light                                                                                       |
  | `multiply`                                                                                                                                                                     | GPU      | colour `s d + d (1 − αs)`, alpha as `normal`: darkens                                                     |
  | `screen`                                                                                                                                                                       | GPU      | colour `s + d (1 − s)`, alpha as `normal`: lightens                                                       |
  | `erase`                                                                                                                                                                        | GPU      | `d (1 − αs)`: cuts its shape out                                                                          |
  | `none`                                                                                                                                                                         | GPU      | `s`: replaces what is below, alpha included                                                               |
  | `min`, `max`                                                                                                                                                                   | GPU      | the smaller or larger of `s` and `d`, each channel, alpha included                                        |
  | `normal-npm`, `add-npm`, `screen-npm`                                                                                                                                          | GPU      | `normal`, `add`, `screen` for a colour whose alpha isn't premultiplied: its colour times `αs` as it lands |
  | `darken`, `lighten`, `color-burn`, `color-dodge`, `linear-burn`, `linear-dodge`, `linear-light`, `hard-light`, `soft-light`, `pin-light`, `vivid-light`, `hard-mix`, `overlay` | advanced | W3C's, or Pixi's where W3C has none (with its mistakes fixed: see `AdvancedBlendMode`)                    |
  | `difference`, `exclusion`, `negation`, `subtract`, `divide`                                                                                                                    | advanced | the same                                                                                                  |
  | `hue`, `saturation`, `color`, `luminosity`                                                                                                                                     | advanced | W3C's non-separable modes (`hue` is CSS's; Pixi lists it but leaves it out)                               |

- `mask: { node, inverse }` is a shape (stencil) mask: the mask node's shape hides what's outside it, or inside it with `inverse`. A sprite counts as its rectangle. The mask node isn't drawn as itself, sits in the masked node's own space, and needn't be in the tree. Masks nest.
- `mask: { node, soft: true, channel }` is a soft mask: the mask node is drawn as a picture, and each pixel of the masked node is kept as much as its `alpha` (the default), its `luminance` or its `red` says. `luminance` is CSS's `mask-mode: luminance`, 0.2126 red + 0.7152 green + 0.0722 blue, so a grey picture masks by how light it is and a blue one by its own luminance; `luminance` is read premultiplied, so a see-through part of the mask keeps less; `red` is the red times the alpha, as Pixi's default mask reads it, so a see-through red part keeps its alpha squared.
- `filters: [blur(), crt()]` draws the node into a lent framebuffer (its measured box, out to whole pixels, plus the whole part of the filters' padding, as Pixi rounds it), runs the filters, and draws their last pass straight where the node is drawn, at that box, mixed and masked as the node, as Pixi does: there `uOutputFrame.xy` is the box's corner. `filterArea` sets that box by hand. A filter measures in scene pixels whatever the resolution: the framebuffer is drawn at the renderer's `resolution` (or the lowest one a filter asks), and the passes are told how many real pixels make a scene pixel, so a thickness, an offset or a padding covers the same part of the scene at 1, at 2 or with a filter at 0.5; the resolution changes only how sharp it is.
- A filter's plan may also give `screened` passes (bloom's halo): they read what that filter receives, and after the node is drawn they draw straight over it and whatever is below it with the GPU's `screen` blend, cut by the node's shape masks; the filters after it, a soft mask and an advanced blend mode don't change it.
- That framebuffer is antialiased unless one of the node's enabled filters says `antialias: false`, or says `inherit` (the default) and where the node is drawn isn't antialiased: the surface (cable's `antialias`), the framebuffer given to `draw`, or a parent filter's framebuffer. A node drawn apart with no filters, for an advanced blend mode or a soft mask, is as smooth as where it is drawn. With `pixelPerfect`, that is the small sharp framebuffer the scene is drawn into first.

## Pixel art

- `roundPixels: true` snaps every vertex to a whole real pixel.
- A sprite, tiling, nine-slice, `text` or `bitmapText` takes `roundPixels: true` of its own, as Pixi's on one node: its corners (a bitmap text's each glyph's) snap to whole target pixels when it is drawn and hit, while what is around it moves freely. With the renderer's own on, it adds nothing: every vertex snaps already. Graphics and meshes follow the renderer's alone.
- `pixelPerfect: { referenceResolution: [320, 180], cropFrame, gridSnapping, filterMode }` is a pixel-perfect camera: the scene is written in reference pixels and drawn at the largest whole zoom that fits. `cropFrame` is `none`, `pillarbox`, `letterbox`, `windowbox` or `stretchFill`; `gridSnapping` is `none`, `pixelSnapping` or `upscaleRenderTexture`; `filterMode` is `retroAA` or `point`. With pixelPerfect, `resolution` isn't used: the zoom decides; with `resolution` beside it, `renderer` throws. At zoom 1 with no crop, `upscaleRenderTexture` draws straight into the target, as Unity does: there is nothing to scale up.
- A texture with cable's `scaleMode: 'sharp'` keeps even blocks at a zoom that isn't whole.

## Bounds

`boundsOf(node, { root })` is the rectangle a node and everything in it cover in the scene, its sides along the scene's axes, as line's `Rect` (`{ x, y, width, height }`). `localBoundsOf(node)` is the same in the node's own space, before its own place, turn and scale. Both read the nodes alone, with no renderer: they work in tests, in game logic and before the first draw. Given the renderer, `boundsOf(node, { root, view })` and `localBoundsOf(node, { view })` cut curves as its draw does (its `curveTolerance`, at its resolution), so the box is the drawn outline's exactly.

`scaleToSize(node, width, height)` scales a node so what it covers (`localBoundsOf`) is that wide and, given, that high: `scaleToSize(badge, 240, 240)`. Its scale's sign is kept, so a flipped node stays flipped; a node that covers nothing that way gets a scale of 1. It changes the scale, not a size: a sprite's `width` is its own size, set directly.

```ts
import { boundsOf, localBoundsOf } from '@nexoamigos/nexo/island'

const box = boundsOf(enemies, { root: stage })
camera.x = -(box.x + box.width / 2) // the camera on the middle of the enemies
const { width } = localBoundsOf(panel)
```

- Sprites, tilings, nine-slices, `text` and `bitmapText` count by their rectangle around the anchor; graphics by their triangles (a stroke by its line); meshes by their points; particles by each particle's quad (one with no alpha covers nothing); groups by their children together.
- The node asked for is measured even when hidden; hidden nodes inside it cover nothing. A mask cuts what is covered to the mask's own shape (an inverse mask cuts nothing). Filters don't grow it, however far they spread.
- A `text` is measured with the browser's 2D canvas (in a worker too), as a draw would paint it: before its first draw, and after its `content` or `style` change, its `width` and `height` are not yet what it shows. The node is left as it was.
- Nothing covered is `{ x: 0, y: 0, width: 0, height: 0 }`.

## Culling

A node with `cullable: true` (line's field, `false` by default) is skipped by `draw`, with everything it holds, when what it covers is wholly off the target: the surface, or the framebuffer drawn into. What it covers is what `boundsOf` measures; `cullArea: [x, y, width, height]`, in the node's own space, is tested instead, so nothing inside it is measured. `cullableChildren: false` draws everything in it without testing.

```ts
const level = group()
for (const t of tiles)
  add(
    level,
    sprite(sheet, { frame: t.frame, x: t.x, y: t.y, cullable: true }),
    { signal },
  )
const city = group({ cullable: true, cullArea: [0, 0, 4000, 600] }) // tested as one rectangle
draw(view, stage) // the tiles off the screen aren't drawn
```

- The draw skips in its own walk and writes nothing on the nodes: to ask whether something is in sight, compare `boundsOf` with the screen.
- Filters don't grow what is tested: a glow whose node is just off the edge is skipped with it. Give it a `cullArea` that holds the glow.
- A cullable group is measured, children and all, before it is drawn: for a group of many, a `cullArea` costs less.
- `bun packages/nexo/src/client/island/scene.bench.ts` measures three scenes in a real window: a world of 10 000 tiles scrolling as one group (about 2.9 ms of CPU a frame, 2.0 ms with each tile `cullable`), a level of texts, graphics, bitmap texts and filters prepared (its first draw after `prepare` about 3.4 ms, against 134 ms without), and 1000 graphics drawing the same tree (3.4 ms a frame, 0.6 ms as one texture), measured on the maintainer's machine. `NEXO_BENCH_GPU=nvidia` runs it on the NVIDIA card of a laptop that has two, and stops if another GPU answers; left out, the browser picks.

## Layers

A node with `layer: 'bars'` is left out of a draw, with everything in it, and drawn by `draw(view, stage, { layer: 'bars' })`: where its parents put it, as faded and mixed as they make it, over whatever was drawn before that call. A health bar lives in its hero and moves with it, and still shows over every hero.

```ts
const bar = graphics({ y: -40, layer: 'bars' })
add(hero, bar, { signal })
ticker(
  () => {
    draw(view, stage) // everything but the bars
    draw(view, stage, { layer: 'bars' }) // only the bars, over it all
  },
  { signal },
)
```

With `scene`, its `draw({ layer: 'bars' })` does the same over the frame its `draw()` cleared and drew: a layer's draw clears nothing.

- In a layer, `zIndex` orders its nodes wherever they are in the tree; equal ones keep the tree's order.
- Their parents' masks and filters don't apply to them: those are the parents' own picture. Their own do. A hidden parent hides them.
- The node given to `draw` is drawn even with a layer of its own. A node of the layer inside another is drawn in its own turn, not with it; nodes of other layers inside are left out.
- Each layer's draw walks the tree from the node given. A node of the layer with `cullable` is tested on its own, whatever its parents' `cullableChildren` say.
- A cached node's texture leaves out the nodes in a layer inside it. Hit testing sees the tree: a node in a layer is hit in its place among its siblings, not over everything.

## Events

line's `events` runs pointer events; island gives it what only island knows, as values: where a canvas point is in the scene, and what each node's shape covers.

```ts
import { events, on } from '@nexoamigos/nexo/line'
import { hitTestOf, mapPosition } from '@nexoamigos/nexo/island'

const card = sprite(cardTexture, { eventMode: 'static', cursor: 'grab' })
on(card, 'pointertap', (event) => console.log(event.getLocalPosition(card)), {
  signal,
})
events(canvas, stage, {
  signal,
  view: mapPosition(view),
  hitTest: hitTestOf(view),
})
```

- `hitTestOf(view)` tests a point: sprites, tilings, nine-slices, `text` and `bitmapText` by their rectangle around the anchor; graphics and meshes by their triangles (holes stay holes; a stroke is hit on its line); groups and particles by nothing of their own: give them a `hitArea` to make them a target.
- `hitTestOf(view)` tests each shape as `view` draws it: curves cut at its `curveTolerance` (a node's own wins), at its `resolution` or `pixelPerfect` zoom, and with `roundPixels` or `pixelPerfect`'s `pixelSnapping` every corner snapped to the same grid the draw snaps to, all read on each test as a draw reads them, so a pointer on a circle's rim or by a snapped edge hits exactly what shows. Inside a node with `cacheAsTexture`, shapes are tested as they are drawn into its texture: curves cut at the cache's resolution, corners snapped to whole texture pixels when the draw snaps, and the pointer carried in through the cache's quad, snapped as it shows (a cache inside another, through both). The probe knows the cache it is in: `toLocal` sets `probe.cache` (`{ node, placed, world, outer }`, or `null` outside every cache) on entering one. Without a renderer (tests, a scene not drawn), `hitTest` is the same test with curves cut at each node's own `curveTolerance`, or 0.25 at scene size. `scene` passes `hitTestOf(view)`.
- A point exactly on a shape's edge is hit as the GPU paints that pixel, by the top-left rule: on a left or top edge it hits, on a right or bottom one it misses, and on the edge two triangles share it hits one of them. A 10-pixel box from 0 is hit from 0 up to, not including, 10: what is hit is what is drawn.
- A node's `hitArea` (line's: anything with `contains(x, y)`, in the node's own space) can be one of island's shapes, plain data with the fields they are made of, read on every test: `hitRect(x, y, width, height)`, `hitCircle(x, y, radius)`, `hitEllipse(x, y, halfWidth, halfHeight)`, `hitPoly([x0, y0, x1, y1, …])` (even-odd: a part gone round twice is a hole) and `hitRoundRect(x, y, width, height, radius)`, their edges by the same top-left rule. `hitScreen(view)` is the renderer's whole screen, read on every test, so a stage that answers clicks anywhere keeps doing so after a resize: `stage.hitArea = hitScreen(view)`.
- `mapPosition(renderer)` maps a canvas point to the scene: CSS pixels to the canvas's own, then through the renderer's `resolution`, or its `pixelPerfect` zoom, centring and stretch. It reads the renderer on each event, so a resize is followed.
- `toLocal(node, point, { root })` and `toGlobal(node, point, { root })` move a point between the scene and a node's own space. Nodes are plain data and don't know their parent, so the root they are under is given. With `from`, `toLocal(hand, point, { root, from: card })` takes a point in `card`'s own space to `hand`'s.
- In a worker, the same `events` call takes `pointerMessages(self)` instead of the canvas, with `forwardEvents` on the page (see line).

## HTML over a node

`domPlacementOf(node, { root, view })` says where an HTML element goes to sit on a node: `transform`, a CSS `matrix(…)` in the canvas's CSS pixels with the node's place, turn, scale and slant as `view` draws it (pixelPerfect's zoom, centring and stretch included); `opacity`, its alpha times its parents'; and `visible`, whether it and every parent are visible. island never touches the page: the element is yours, positioned at the canvas's top-left corner (`position: absolute`) with `transform-origin: 0 0`, and you apply the values after each draw. In a worker, post them to the page.

```ts
ticker(
  () => {
    draw(view, stage)
    const { transform, opacity, visible } = domPlacementOf(sign, {
      root: stage,
      view,
    })
    Object.assign(nameInput.style, {
      transform,
      opacity,
      display: visible ? '' : 'none',
    })
  },
  { signal },
)
```

- The element's own (0, 0) lands on the node's: where its `x, y` puts it, a sprite's anchor.
- CSS pixels are the canvas's real pixels over the renderer's `resolution`, as `fitCanvas` keeps them.
- Masks, filters, culling and layers don't change it: the element is over the canvas, whatever is drawn.

### A lost context

When the browser takes the GPU away and gives it back (see cable's _A lost context_), a scene draws as it did, with nothing to do in your frame loop: while it is gone, `draw` draws nothing and throws nothing; when it is back, cable makes again what it kept (sprites' textures, text and gradients painted on their canvases, fonts' atlases, shaders, batches, particles' buffers), and island draws its own caches again by itself (`cacheAsTexture`). What `generateTexture` gave comes back empty, the right size: only the GPU held its pixels. Make it again in cable's `onContextRestored`:

```ts
let starLife = new AbortController()
let star: GeneratedTexture
const gpu = cable.cable(canvas, {
  signal,
  onContextRestored: () => {
    starLife.abort() // the empty one is freed
    starLife = new AbortController()
    star = generateTexture(view, starShape, { signal: starLife.signal })
    field.texture = star.texture
  },
})
```

## In a worker

Scenes draw on an `OffscreenCanvas` in a worker as on the page: sprites from line's `loadImage`, graphics, `text`, `bitmapText`, glass's filters and masks (see cable for the setup). `svg` and `loadVideo` need the page (`svgPath` doesn't); `fitCanvas(canvas, { signal, worker })` measures on the page and the worker's `followSize(gpu, self, { signal, renderer: view })` applies the size and the resolution. WebKit on Linux gives workers no WebGL2; there the same scene runs on the page's thread.

## Known limits

- A shape mask inside an inverse shape mask throws. Soft masks nest in any combination.
- An advanced blend mode, or a filter with `backdrop`, under a filter `resolution` below the renderer's throws: a copy can't scale.
- Polygons are triangulated by ear clipping, fine for shapes, slow for huge polygons. A convex outline without holes (a rectangle, a circle, a rounded box) is cut as a fan from its first corner instead, in one pass. Any other is first checked for crossing itself (each pair of its edges, those apart passed at once); one that does is cut where it crosses, in time quadratic in its edges.
- `svg` reads no CSS stylesheet, nested `viewBox`, `transform` on the root `<svg>` (a browser turns it round the middle of its box, as CSS) or clipping to the viewport; a `transform` that isn't a transform list is reported and left out, as a browser leaves it: a file whose shapes reach past its `width` and `height` says so once, and they are drawn whole. Subpaths that cross each other are filled as straight runs a tenth of a pixel close, so they lose their curves' smoothness when drawn much larger. A `rect` with different `rx` and `ry` is drawn `rx` round, and said so. A length that isn't a plain number (a `width` of `100%`, a `stroke-width` of `inherit`) is reported and read as 0, or a style as the one it inherits; an opacity may be a percentage, as CSS reads it. A path with nothing in it (`d=""`) draws nothing, as in a browser. Under a `viewBox` or a `transform` that stretches unevenly or slants, a stroke's width is scaled by the root of the stretch's area. Gradients are placed as a browser places them, in one `matrix`: their `gradientTransform`, then the box (`objectBoundingBox`: the whole element in its own units, every subpath, without its stroke's width) or the file's units, then the shape's transforms; one over a box with no width or no height, where a browser paints nothing, is reported and skipped, and one with no `<stop>` paints nothing, as SVG says. What a gradient leaves out it takes from the one its `href` names, down the chain, as SVG says (stops, units, transform and spread from any gradient, its line or circles from one of its own kind); a radial one of radius 0 paints its last stop's colour. A radial one whose focal circle reaches outside its circle paints a cone, as SVG 2 and every browser; `repeat` and `reflect` work on radial ones as on linear ones. A focal circle equal to its circle (no gradient between them) paints, as the SVG Working Group voted, its last stop's colour with `pad` and with `repeat` or `reflect` the stops' average (each run between two stops weighed by its length), as Chromium and WebKit do; with `pad` they paint the first stop's colour inside the circle, and Firefox paints the last stop's colour with every spread.
- `bitmapText` has no right-to-left; `text` has it, from the browser. A `.fnt` font is one page, plain pixels or a single-channel distance field: multi-channel (msdf) isn't drawn.
- `Particles`, `ParticleFields`, `ParticleProperties` and the `island/particles` piece are provisional names.

## Coming from Pixi and Unity

- **Pixi, names:** `anchor` is `Sprite.anchor` (0 to 1), a texture's `rotate` is its frame's `turn` (a `Frame`'s last number: the turn goes with the frame, so an animation carries each frame's own), `originX`/`originY` is `origin`, `pivotX`/`pivotY` is `pivot` and `skewX`/`skewY` is `skew`, with the same matrix (both together as Pixi's `updateLocalTransform`). `text`'s style has `TextStyle`'s names, a particle `Particle`'s fields, and the particle container is drawn as `ParticleContainer`, with the same `dynamicProperties`. `container.update()` is a function, `updateParticles(container)`. `generateTexture` is `renderer.generateTexture`, its picture top row first as Pixi's render textures; `extract.pixels` is cable's `readPixels`, and `image`, `base64`, `canvas` and `download` are the platform's (the example above). `roundPixels`, `mapPosition` (`mapPositionToPoint`), `toLocal` (with `from`) and `toGlobal` work as Pixi's; `boundsOf` and `localBoundsOf` are `getBounds` and `getLocalBounds`, as functions; `scaleToSize(node, width, height)` is assigning a container's `width` and `height` (or `setSize`), with only the width changed when no height is given. `cullable`, `cullableChildren` and `cullArea` are Pixi's, applied by `draw` itself: there is no `Culler` and no `culled`. `cacheAsTexture` is Pixi's method as a field and `updateCacheTexture(node)` its method as a function; there is no `isCachedAsTexture` (`node.cacheAsTexture !== null` says it). `isRenderGroup` is the group's `renderGroup`; where Pixi notices a change inside by itself, island waits for `updateRenderGroup(group)`. `splitText` and `splitBitmapText` are `SplitText.from` and `SplitBitmapText`, as functions that give the parts, with no `autoSplit`: split again when the text changes. `GraphicsContext.batchMode` is the node's `batchMode`, with the same three values (`auto` from 210 points, Pixi's from 200). `graphics.svg(text)` is `svg(g, text)`, and `new GraphicsPath(d)` is `svgPath(g, d)`. `FillGradient` is `linearGradient` and `radialGradient`, one function each, frozen; `FillPattern` is `pattern`, which checks the texture's wrap instead of setting it; a texture fill is `fill(g, { texture, matrix, color, textureSpace })` as Pixi's, `local` by default. A stroke's `fill` is `StrokeStyle.fill`, its one paint field (there is no `color` beside it). Pixi's `{ color, alpha }` fill style works in `fill` and a stroke's `fill` as there, the alpha multiplied into the colour; where Pixi multiplies a colour's own alpha by the one beside it, island throws, so the alpha is written in one place. `prepare` is `renderer.prepare.upload`, in one call that runs to the end; `prepareInSteps` is its queue worked through a frame at a time, by a time budget you give each `step` instead of `uploadsPerFrame`, with no promise and no ticker of its own. `DOMContainer` is `domPlacementOf`, a query: the element is placed by you, with what it gives. A `RenderLayer` is the `layer` field and `draw`'s `layer` option: the layer is drawn where that call is, not at a place in the tree; there is no `attach`, and `zIndex` orders it, with no `sortableChildren` or `sortFunction`. There is no `boundsArea` (`filterArea` already sets the box filters use, and `cullArea` the one culling tests), no `measurable` (a hidden node inside already doesn't count) and no `getGlobalPosition` (`toGlobal(node, [0, 0], { root })`); groups and particles are hit only through a `hitArea`, as Pixi's containers.
- **Pixi, curves:** `bezierSmoothness` (global, or per Bézier call) is `curveTolerance` (for the renderer, or per node), in real pixels instead of a 0-to-1 smoothness, and it covers circles, ellipses, arcs and round corners too, which Pixi always cuts by its own formula.
- **Pixi, smooth graphics:** `SmoothGraphics` is `smoothGraphics`, a node of its own with the same drawing calls, as there; a `GraphicsContext` can't be shared, so neither can it render blank when shared with a `graphics`. Curves, circles included, are cut by `curveTolerance`, where Pixi cuts its circles, ellipses and rounded rectangles by its own count and strokes them with a simpler joint: other shapes are drawn pixel for pixel as Pixi's on a surface without antialias (measured in Chromium), circles a few levels apart at their edge. Pixi's count is fixed in the node's own units, so its circles show their sides when zoomed in; `curveTolerance` is in real pixels, so these stay round. A stroke is always centred on its path (no `alignment`), and takes its own `miterLimit` (Pixi's shader keeps 10). `DashLineShader` is a stroke's `dash`, with its rule for each pixel: set on each stroke rather than on a whole context, so the fills beside it are drawn as they are and its node is batched as any other. Pixi's uniforms changing every frame are the node's `dash` field, which also builds nothing again, for one node's strokes rather than every context the shader is set on. Along a curve the dashes follow its length as Nexo cuts it: Pixi's coarser cuts make its curves shorter, so its dashes drift a little along them.
- **Pixi, pixel lines:** `pixelLine` covers what Pixi's does on a smooth surface (Pixi draws GL lines; measured pixel-identical in Chromium and WebKit). Pixi's bounds and hit test take the stroke's `width` instead, scaled with the node, so there a 1-pixel line grown 5 times is hit 5 pixels wide; island's are what is drawn.
- **Pixi, strokes:** a negative `width` draws as Pixi's: the same band, and a `local` gradient over each shape's box grown by the signed width. A `local` paint spans each shape of a path on its own, as Pixi's. Pixi shrinks such a stroke's bounds by half the width, and its rounded rectangle's stroke is never hit; island's bounds and hit test take the band as it is drawn: what you see is what is hit.
- **Pixi, SVG export:** `graphicsContextToSvg(context, precision)` is `svgOf(g, { precision })`. Pixi leaves textures out without a word; here they are written through `href`, or it throws. Pixi writes a hole's circle as 64 straight segments and places gradients over the whole element's box; here arcs stay arcs and each shape is a `<path>` with its paint over its own box, as island draws it.
- **Pixi, textures in graphics:** `GraphicsContext.texture` is `image`. Its `translate`, `scale`, `rotate`, `setTransform`, `save` and `restore` aren't here: a graphics node holds no transform that changes what is drawn after it; a node, or a child node, is placed instead.
- **Pixi, patterns:** `pattern` is `FillPattern`, `global` by default as there; its `setTransform(matrix)` is the `matrix` option, given once, since a pattern is frozen.
- **Pixi, tint:** `tint` is on every node and multiplies down the tree, as Pixi's; a colour with an alpha of its own throws (Pixi drops the alpha), and the colours are multiplied as numbers, not rounded to 8 bits on the way.
- **Pixi, defaults:** a filter's `blendMode`, `resolution` and `antialias` default to `inherit` (Pixi: `normal`, 1 and `off`).
- **Pixi, blend modes:** all of Pixi's names, the GPU ones with its factors; the advanced ones mix as W3C's, so Pixi's `linear-light`, `vivid-light` (dividing by 0) and saturation modes differ from the W3C formulas used here.
- **Pixi, masks:** grey masks: `channel: 'luminance'` (or `'red'`). `channel: 'red'` is exactly Pixi's default mask: the red times the alpha, so a see-through red picture (a blurred red circle drawn into a texture) masks as its alpha squared, as there; `channel: 'alpha'` is island's default. A particle with no alpha covers nothing, not even a mask's stencil.
- **Pixi, events:** they differ as line lists (enter and leave as the DOM, a fresh event per dispatch, `wheel` not passive, …). In island's hit test, inverse masks and whole mask groups count.
- **Pixi, text placement:** the lines of a `text` and of a font `bitmapFont` draws are placed by the font's own ascent and descent (Canvas 2D's `fontBoundingBox`, what CSS lays the same font out with), so they line up with the page's text. Pixi measures the ink of `'|ÉqÅM'` instead, so a line sits apart from Pixi's by as much as the font's accents and descents reach past its own box: a pixel in Arial at 16 px (17 pixels a line here, 18 in Pixi), 10 in Grandstander at 36 px (36 here, 46 in Pixi), so a text centred on its anchor moves by half that. In a text of several lines the difference adds up, line after line.
- **Pixi, text gradients:** a `FillGradient` in a text's `fill` is island's `linearGradient` or `radialGradient`. Pixi spreads a `local` one over the whole block, except a nearly vertical one (its x changing less than a tenth of its y), which it runs over each line; island runs every `local` one over each line's band, so vertical and horizontal ones match Pixi's and a slanted one runs per line where Pixi's spans the block.
- **Pixi, hit areas:** `Rectangle`, `Circle`, `Ellipse`, `Polygon` and `RoundedRectangle` as a `hitArea` are `hitRect`, `hitCircle`, `hitEllipse`, `hitPoly` and `hitRoundRect`, functions that give plain data; `app.screen` as one is `hitScreen(view)`. Their edges follow the top-left rule (Pixi's circle and ellipse take their rim in).
- **Pixi, meshes with a shader:** `Mesh({ geometry, shader })` is `shaderMesh(program, { attributes, uniforms, samplers, vertices, primitive, indices, instances, positions })`, its program, buffers, indices and textures made by cable (`program`, `buffer`, `indices`, `texture`). It is given, where its program reads them, Pixi's `uProjectionMatrix`, `uWorldTransformMatrix` (the identity: its whole matrix is in the next one), `uTransformMatrix` and `uColor` (tint times alpha, premultiplied), so a Pixi shader runs once written as GLSL ES 3.00 (cable adds `#version` and the precision when they are missing; Pixi's GLSL ES 1.00 words, `attribute`, `varying`, `gl_FragColor`, `texture2D`, aren't translated). It is drawn apart from the batch, live inside a render group, and its bounds and hit test are its `positions`, the triangles it says it covers, since its program's output can't be read back. Pixi's instanced geometry (an attribute with `instance: true`, `instanceCount`) is an attribute with `instance: true` and `instances`, its `positions` covering every copy; Pixi's `buffer.update()` is cable's `upload(gpu, buffer)`.
- **Pixi, edges in hit tests:** Pixi's graphics test a rectangle half open (right and bottom edges out) but a sprite's bounds closed (every edge in); island tests every node by its triangles with the GPU's top-left rule, so a sprite's right and bottom edges miss where Pixi's hit.
- **Pixi, bitmap text height:** Pixi draws a `.fnt` font's lines `lineHeight - base` down and counts that room in its anchor, but its `height` and bounds leave it out; island's `height` and bounds count it, as drawn. A layout that centres a bitmap text by `-height / 2` sits half that room apart. Pixi's `breakWords` also keeps the kerning across a cut (the first character of the new line takes the pair with the last of the line above); island's doesn't.
- **Pixi, bitmap kerning:** Pixi's `BitmapFont.install` measures each pair too, but stores it under both orders, so a pair may take the kerning of its reverse (`DynamicBitmapFont._applyKerning`): a word may sit some pixels narrower than the browser's text. `bitmapFont` keeps each pair's own, so its words are as wide as the browser's.
- **Pixi, tagged text:** `tagStyles` with tags in the string is `tagged(string, tagStyles)`, called where the text is made, its runs the content; it reads tags as Pixi's `parseTaggedText` does. A run's style may change everything about its letters but the shadow, which is the text's (Pixi lets a tag change it too).
- **Pixi, trim:** Pixi trims the painted canvas to its pixels, shadow included, and warns it is slow for text that changes; island measures the letters' ink with the browser and keeps the shadow out, as everywhere, so a trimmed text with a shadow is smaller than Pixi's and its edges may sit a pixel apart.
- **Pixi, text shadows:** a `text`'s `dropShadow` is kept out of its size, as CSS's `text-shadow` stays out of layout: its width, height, `anchor`, bounds and hit test are the letters' and half its stroke around them (as Pixi counts the stroke), whatever the anchor; the shadow is painted past that box. Pixi adds the shadow's `distance` to both, so a label sits up to `distance` apart from Pixi's (`distance / 2` anchored at 0.5). `dropShadow` takes its four fields, `color`, `blur`, `distance` and `angle`, all given: the colour carries its own alpha (`'rgb(0 0 0 / 45%)'`), where Pixi has a separate `alpha` and defaults.
- **Pixi, generated sizes:** `generateTexture` and `cacheAsTexture` round a fractional size up, so the whole picture is kept (230.4 pixels make 231). Pixi cuts it down to 230 and loses the last edge; with `anchor` 0.5 the picture may sit half a pixel apart from Pixi's.
- **Pixi, HTML in the canvas:** `HTMLSource` (an element inside the canvas, uploaded as a texture by the browser's HTML-in-Canvas) has no match yet: HTML stays real, over the canvas. `domPlacementOf(view, node)` places it where a node is, and CSS bends and blurs it (`perspective(…) rotateX(…)`, `filter: blur(…)`), so it stays sharp, accessible and hit where it is drawn; glass's filters don't reach it. HTML-in-Canvas is only in Chrome (157 on), not in Firefox or WebKit: cable will take an element as a texture source once they ship it by default, as WebGPU waits for WebKitGTK.
- **Pixi, tiling and nine-slice of a frame:** a `TilingSprite` of a texture that isn't a whole one is drawn by its tiling shader (`uMapCoord`, `uClampFrame`; `TilingSpritePipe` batches only a simple texture matrix), and so is island's tiling of a `frame`; island's mip level comes from the pattern before it is cut into tiles, so no seam shows where a tile starts again (Pixi turns mipmaps off only at the clamped edge). Pixi stretches a trimmed texture's edge pixels over its see-through border in each tile; island leaves that border see-through, as a sprite of that frame shows it. A `NineSliceSprite` of a trimmed texture reads its uvs from the trim (`NineSliceGeometry`), and island's nine-slice of a trimmed frame reads the same pixels; a turned frame is read upright, as a sprite's corners read it.
- **Pixi, particles:** the benchmark runs Pixi's two cases; Pixi takes about 3.9 and 7.7 ms for them on the same machine.
- **Unity:** `pixelPerfect` is Unity's Pixel Perfect Camera, with Unity's names for `referenceResolution`, `cropFrame`, `gridSnapping` and `filterMode`.

## Why it works this way

- **A node is plain data; drawing is a call.** Fields you can read and change, no class hierarchy, no automatic rendering. What a frame does is the code in your ticker: move, then `draw`. A tree of classes that renders by itself was set aside, and so was a JSX-only scene, which would tie the scene to omino.
- **Two levels: groups and leaves.** Groups nest to any depth, but there are only two kinds of node: what holds and what is drawn. Leaves are batched by kind, so the order you see is the order they are drawn.
- **The GPU arrives as a value.** island holds no WebGL code and no GLSL, so it is tested without a GPU. The connection is declared (`QuadBackend`), so any library with that shape works. One type is the backend's own: `GeneratedTexture` is cable's framebuffer as it is (WebGL's types, cable's field names), so `readPixels` takes it with no cast. A WebGPU backend one day would change that one type, and the test that checks it against `readPixels` would point at it.
- **Lifetimes are signals.** A node leaves its group when `add`'s signal aborts; a renderer, a font, a texture end with theirs. Nothing is freed in a destructor behind your back.
- **Particles are columns, decided by measurement.** A benchmark ships with them (10 000 and 100 000 particles against a 16 ms frame): typed arrays inside the container, each copied as it is into a GPU buffer of its own and read once per particle (instanced), with corners worked out in the vertex shader, keep 100 000 under 2 ms of CPU. The rest of the scene stays objects, since nothing measured asked otherwise.
- **The canvas is decoration.** What matters lives in the page's HTML (layer 0), so there is no hidden HTML layer copying the canvas for accessibility and no HTML text inside the canvas.
