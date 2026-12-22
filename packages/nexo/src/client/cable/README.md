# cable

The GPU for Nexo, through WebGL2: a context, textures, shaders, batches of quads and triangles, framebuffers, filter passes and the blends and masks they need. It draws what it is told, as plain function calls; it knows nothing of scenes. The name is from The Witness: the cables that carry a solved panel's power to the door or machine it drives, the channel from your code to the GPU.

## At a glance

```ts
import * as cable from '@nexoamigos/nexo/cable'
import { loadImage, ticker } from '@nexoamigos/nexo/line'
import { renderer } from '@nexoamigos/nexo/island'

const controller = new AbortController()
const { signal } = controller

// One context on the canvas, its buffer kept at CSS size × devicePixelRatio
const gpu = cable.cable(canvas, { signal })
cable.fitCanvas(canvas, { signal })

// A picture on the GPU, and room for many quads
const coin = cable.texture(gpu, await loadImage('/img/coin.png', { signal }), {
  scaleMode: 'nearest',
})
const sprites = cable.batch(gpu, { capacity: 1000, signal })

ticker(
  ({ now }) => {
    cable.clear(gpu, 'black')
    const x = 100 + 50 * Math.sin(now / 500)
    cable.addQuad(sprites, coin, {
      corners: [x, 40, x + 32, 40, x + 32, 72, x, 72],
    })
    cable.flush(sprites) // one draw call for everything added since the last flush
  },
  { signal },
)

// The same functions, as a value, are what island draws scenes with
const view = renderer(gpu, { signal, backend: cable })

// Leaving: the loop stops and the context and all it made are freed
controller.abort()
```

## Setup

Every piece has its own import path: `@nexoamigos/nexo/cable/cable`, `cable/texture`, `cable/batch`, `cable/render`, … The index `@nexoamigos/nexo/cable` lists them all. Nothing runs at import: `cable(canvas, { signal })` starts a context.

cable imports no other module's code; it takes a few types from line (`FilterPlan`, `Rect`, `AdvancedBlendMode`) with `import type`. Its default pass vertex starts with `FILTER_POSITION`, the shader text every filter vertex shares (a string, no code). cable takes it from an internal folder, as glass does; line exports it for filters of your own. island draws with it without importing it either: `renderer(gpu, { backend: cable })` takes the whole module as a value (`import * as cable`), and cable meets island's `QuadBackend` shape as it is.

## cable and fitCanvas

- `cable(surface, { signal, antialias, onContextLost, onContextRestored })` opens a WebGL2 context on a `<canvas>` or an `OffscreenCanvas`, with a stencil buffer (for masks). Aborting `signal` loses the context at once and frees everything made with it; a `signal` that had already aborted throws, saying so, before the canvas is asked for a context. That canvas's context stays lost: a later `cable` on the same canvas throws, saying to draw on a new canvas. `antialias` (off by default) smooths edges drawn straight to the surface; pixel art stays sharp without it. The two functions are called when the browser takes the GPU away and gives it back (see [A lost context](#a-lost-context)).
- What it returns is plain data: `{ gl, surface, signal, kept }`. `gl` is the platform's own context, for whatever cable doesn't wrap. `kept` (a `Kept`) is everything cable keeps for that context, so two contexts share nothing and all of it goes with the gpu: `recordingParts`, what every `recording` on it shares (one program and one white pixel), `null` until the first; `smoothRecordingParts`, the same for every `recordSmooth`, and `dashedSmoothRecordingParts` for those made with `dashes`; `contextRestores`, how many times the context came back (`contextRestoresOf` reads it); `remakes`, how each resource not yet freed is made again after a loss; `passPrograms` and `passQuad`, the programs and the square passes draw with, made on the first pass; `textureSources`, the pixels `upload` last gave each texture, uploaded again after a loss.
- **Colours are premultiplied everywhere.** Textures are uploaded so, and blending is `source + destination × (1 − source alpha)`, so transparent edges never show a dark fringe. A half-transparent red is `[0.5, 0, 0, 0.5]`. `clear` takes its colour as line's `ColorSource` (`'#1099bb'`, `0x1099bb`, `[r, g, b, a?]` not premultiplied) and premultiplies it itself; the tints of `addQuad`, `addTriangles` and `drawParticles` stay four premultiplied numbers, written into every vertex as they come: the renderer above reads its colours once, not once per quad.
- Without WebGL2 it throws, saying so; the page's HTML is what stays.
- `targetAntialias(gpu, target?)` says whether `target` was made with `antialias`, or, without one, whether the surface really got it (what its context reports), as `targetSize(gpu, target?)` gives the size: island's filters that `inherit` follow where they are drawn.
- `fitCanvas(canvas, { signal, renderer, worker })` sets the canvas's buffer to its CSS size × `devicePixelRatio`, rounded, when it is called (from the box it has then, so the size is right before the first frame), and keeps it so after resizes, zoom and moves to another monitor. The CSS size is its content box, inside any border and padding and before transforms, the one the resize observer measures, from the first sizing to every change of density. Size the canvas with CSS; read `canvas.width` for its pixels. With `renderer` (island's, or anything with a `resolution` field), its `resolution` follows `devicePixelRatio` too. `onResize` is called with `{ width, height, resolution }` on the first sizing and after each change of size or density, and only then: a new size blanks the canvas, so it is where to clear or draw again. `resolution: (devicePixelRatio) => number` sets the density used from the display's (`devicePixelRatio` itself by default), asked again on every change: the buffer, the renderer's `resolution`, `onResize` and a worker's message carry what it gives. `resolution: (dpr) => Math.max(dpr, 2)` is a floor (a 1x screen supersampled at 2); `resolution: (dpr) => Math.min(dpr, 2)` a cap (a 3x phone drawn at 2, fewer pixels to fill). What it gives that isn't a number above 0 throws, then or at the change of density that made it. Page only; for a canvas handed to a worker, see below.

## Drawing one call at a time

| Piece                                          | What it is                                                                                                                                                                                                                                                                                                                                           |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `program(gpu, { vertex, fragment })`           | GLSL ES 3.00 shaders, compiled and linked; one without `#version` gets it and `precision highp float;`, as a pass's (a float is highp unless the shader says otherwise; Pixi's fragments are mediump). A `#version` past the first line throws: WebGL2 takes it there only. A mistake throws with the driver's message and the source line it names. |
| `buffer(gpu, data)`                            | A `Float32Array` copied to the GPU, for `render`'s `attributes`; it keeps the array, for `upload`.                                                                                                                                                                                                                                                   |
| `indices(gpu, data)`                           | A `Uint32Array` copied to the GPU, for `render`'s `indices`: which vertices make each shape.                                                                                                                                                                                                                                                         |
| `texture(gpu, source, options)`                | An image, canvas, video frame or pixels on the GPU, at its own size (an `<img>`'s natural one, whatever size the page shows it at; a video's frame, none before it has one); `{ width, height }`, or anything else with a size that isn't a source of pixels (a measured `DOMRect`), makes an empty one.                                             |
| `upload(gpu, texture, source)`                 | New pixels of the same size: a video's frame, a canvas that changed. Another size throws: make a new texture. `upload(gpu, buffer)` sends a buffer's `data` again, after you wrote into it.                                                                                                                                                          |
| `followVideo(gpu, texture, video, { signal })` | Keeps a texture showing a video: every new frame it presents, playing or after a seek, uploaded once, until `signal` or the gpu's ends. A paused video costs nothing.                                                                                                                                                                                |
| `render(gpu, draw)`                            | One draw call: `program`, `attributes`, `uniforms`, `samplers`, `vertices`, `primitive`, `indices`, `instances`, `target`, `blend`, `stencil`; an attribute with `instance: true` is read once per instance, not per vertex; it leaves the GPU's state as it found it, also when it throws partway.                                                  |
| `clear(gpu, color, { target })`                | Fills the surface or a framebuffer with one colour, any `ColorSource`, and empties its stencil.                                                                                                                                                                                                                                                      |

- `texture` options: `scaleMode` (`linear` by default; `nearest` keeps pixel art sharp; `sharp` is sharp-bilinear, even blocks at any zoom, read by a batch), `wrap` (`clamp`, `repeat`, `mirror`; both ways), `wrapS` and `wrapT` (each way apart: across, and down; a texture keeps both as fields), `mipmaps` (for textures drawn much smaller than their size: no shimmer), `resolution` (how many of its pixels make one scene pixel, 1 by default, kept as a field: 0.5 for a sheet packed at half size, as line's atlas gives it, so island draws it at its full-size twin's size; not above 0 throws), `signal`.
- A texture or framebuffer larger than the GPU allows on a side (`MAX_TEXTURE_SIZE`: 16384 on most desktops, 4096 on some phones) throws, saying its size and the most the GPU takes, and nothing is made: WebGL would make nothing and say nothing, and it would draw black.
- A shader that doesn't compile and has GLSL ES 1.00 words (`texture2D`, `gl_FragColor`, `varying`, `attribute`), as older Pixi filters do, is also told what each becomes in 3.00.
- A name `render` doesn't find in the program (an attribute, uniform or sampler) throws, naming the ones it has: a typo would otherwise draw nothing, silently.
- Everything made takes an optional `signal` of its own, and is freed with the context anyway. Made with a signal that had already aborted (its own or the gpu's), it throws, saying so, and what it had made on the GPU is deleted at once: nothing would ever free it. Used after its signal freed it (a texture drawn, given pixels or copied into; a batch, recording, framebuffer or program drawn with), it throws, saying so, instead of drawing nothing or the wrong thing: take the nodes that use it out of the scene first, or make it again. A texture remade after a lost context is not freed: it draws as before.

## Batches

`batch(gpu, { capacity, signal, fragment })` is room for `capacity` quads, made once, drawn in as few calls as the textures allow (up to 16 textures per call, or as many units as the GPU has). `capacity` is a whole number of 1 or more; another throws.

- `addQuad(batch, texture, { corners, uv, tint })` adds one quad. Corners are four points in surface pixels, y down, already transformed; `uv` is where each corner reads the texture, a pair per corner in the same order (the whole texture, upright, by default), so a quad can show its rectangle turned or mirrored. When the batch is full, or out of texture units, it draws what it has first, as its `draw` says (below).
- `addTriangles(batch, texture, { positions, uvs, tint, gradient })` adds loose triangles to the same batch, so shapes and sprites keep their order. `null` as the texture draws in the tint alone. `uvs` has one `[u, v]` per point, or throws. With `gradient`, the texture is a gradient's colours, a strip from its start (left) to its end (right), and every pixel works out where along it it is from its `uvs`, as Canvas 2D does: `{ kind: 'linear', spread }` reads `u` as how far along; `{ kind: 'radial', spread, r0, dr }` reads (u, v) as a point where the start circle is centred on (0, 0) with radius `r0` and the end circle on (1, 0) with radius `r0 + dr`, and takes the largest t whose circle (centre (t, 0), radius r0 + t·dr above 0) passes through it; `{ kind: 'concentric', spread, r0, dr }` is the same with both circles centred on (0, 0); where none does (outside a cone) it paints nothing. `spread` says what lies past the start and the end: `clamp` (the end colours), `repeat` or `mirror`. A batch keeps, beside each unit's texture, how it is read (`gradients`: `null` for a picture), so the same texture read two ways takes two units, and gradients whose radii are equal as the GPU's 32-bit floats share one.
- `batch.draw` (`FlushOptions`: `{ target, uniforms, blend, stencil, pixelGrid }`, plain data, `{}` at first) says how its flushes draw: into a framebuffer (`target`) or the surface, mixed by `blend`, masked by `stencil`, snapped to `pixelGrid`, with `uniforms` for its own fragment. Every flush reads it, the one a full batch makes by itself too, so set it before adding what goes there: `sprites.draw = { target: layer, blend: 'add' }`. `blend` is one of Pixi's GPU blends, with its factors: `normal`, `add`, `multiply`, `screen`, `erase`, `none` (replace), `min`, `max`, and `normal-npm`, `add-npm`, `screen-npm` for colours whose alpha isn't premultiplied; `stencil` is `{ mode: 'increment' | 'decrement' | 'test', level }`; `pixelGrid` snaps every vertex to a grid.
- `flush(batch)` draws what was added, as `batch.draw` says, and empties the batch, also when the draw throws (a texture freed while the batch held it): what it held would throw again on every flush after.
- `recording(gpu, { signal })` is room to record quads and triangles once and keep them on the GPU: `addQuad` and `addTriangles` write into it as into a batch, in the same layout, but it grows instead of drawing, and starts another draw call only for a 17th texture or past 16 384 quads' room in one (65 536 vertices, as a static batch in Unity holds). `seal(recording)` copies it to the GPU (32-bit indices) and keeps no copy on the CPU; adding to it after throws. `rerecord(recording)` empties a sealed one to record other triangles into it, with the same `addQuad` and `addTriangles`, then `seal`: its vertex array and buffers (and where each attribute is read in them) are kept, so a shape that changes every frame makes no new GL objects. `seal` writes over its buffers what fits in them (`bufferSubData`, as Pixi updates a buffer) and makes them larger, to exactly its size, only for more than they hold (`bufferData`). Rerecording one not sealed, freed by its signal, or made before a lost context came back throws, saying so, and so does replaying one freed by its signal. `replay(gpu, recording, { matrix, tint, target, blend, stencil, pixelGrid })` draws it, on the gpu it was recorded on (another throws), as a flush would, every point moved by `matrix` (`[a, b, c, d, tx, ty]`, before `pixelGrid` snaps it) and every tint multiplied by `tint`, on the GPU: a shape that doesn't change is copied once, not every frame. Its draw calls are its own, so flush a batch before replaying, to keep the order. A recording has a batch's fields but `draw` (`replay` takes its own options), and `recorded` (`Recorded`): where the draw call being recorded starts, the draw calls recorded (each its textures, how each is read, and its run of indices), whether it is sealed, and how many bytes its buffers hold. A batch's flush draws with the same shader, no matrix and a white tint. After a lost context comes back, a recording can't be made again (it kept nothing): `replay` and `rerecord` throw, saying to make another; count `contextRestoresOf` to know when.
- `fragment` is a batch's own fragment shader: cable writes the header and `sampleTexture(uv)`, you write uniforms and `main`; one that reads no texture (`color = v_tint;`) draws its tint. `SDF_FRAGMENT` is the one island's `bitmapText` uses.
- The four kinds are types of their own, one shape at runtime: `Batch` and `SmoothBatch` are flushed, `Recording` and `SmoothRecording` replayed; `addQuad` and `addTriangles` take a `Batch` or a `Recording`, `addSmooth` a `SmoothBatch` or a `SmoothRecording`. Passing another doesn't compile, and still throws, saying so, from JavaScript.

- `recordSmooth(gpu, shapes, { signal, dashes })` records smooth shapes once (Pixi's `SmoothGraphics`) and gives a sealed recording, drawn with `replay` as any other: each shape (`SmoothShape`) is its points as joints, nine numbers a vertex (the previous point, the segment's two, the next point or a fill edge's bisector, and Pixi's `16 × joint + vertex number`), the triangles over them, a stroke's `width` (scaled by `replay`'s matrix, or in target pixels with `pixelLine`), its `miterLimit`, its premultiplied `tint`, and a `texture` read at `uv` (`[a, b, c, d, tx, ty]` from the shape's own pixels), as a gradient when `gradient` says, as `addTriangles` reads one; `travel`, one number a vertex, how far along its run its segment starts, and `dash` (`{ dash, gap }`, or `null` for a solid line or a fill): dashes measured along it, scaled as the width is, Pixi's DashLineShader's rule worked out for each pixel. Dashes are drawn only by a recording or batch made with `dashes: true`, whose program works them out and whose vertices carry three numbers more; without it (the default) a shape with a `dash` throws, and solid shapes pay nothing for them, as Pixi's DashLineShader is a shader of its own (measured: dashes in the program cost 1,000 small solid shapes about a tenth more). The vertex shader places each joint where it lands and the fragment shader keeps each pixel as much as the shape covers it, about one pixel across every edge, so its edges are smooth without multisampling. It starts another draw call past 16 textures; `replay`'s `pixelGrid` doesn't snap it. After a lost context, `replay` throws until it is recorded again. island builds the shapes (`smoothGraphics`).
- `smoothBatch(gpu, { capacity, signal, dashes })` is room for many small smooth shapes drawn in one call, as `batch` is for quads: `addSmooth(smooth, shapes, { matrix, tint, dash })` moves each shape on the CPU on its way in (its joints, a fill edge's bisector turned with its length kept, a stroke's width scaled as the vertex shader scales it unless `pixelLine`, where its paint is read) and multiplies its tint, and `flush` draws what it holds. `dash` (`StrokeDash`: `{ dash, gap, resolution }`) gives every stroke those dashes over its own, in the shapes' own pixels (a pixel line's in CSS pixels, `resolution` target pixels each); `replay`'s `dash` does the same for a smooth recording on the GPU, a uniform, so dashes that change every frame build and record nothing again (both need one made with `dashes`; on another it throws). For shapes that move every frame and are too small to be worth a draw call each; a shape larger than the whole batch, in vertices or in indices, throws (record it instead). `smoothRecording(gpu, { signal, dashes })` is an empty smooth recording that `addSmooth` writes into the same way, then `seal` and `replay`: `recordSmooth` is that, with the shapes where they are. `addQuad` and `addTriangles` throw for a smooth batch or recording, and `addSmooth` for a plain one.

## Particles

`particleBuffers(gpu, { capacity, signal })` is particles' own room on the GPU: a buffer per column (`x`, `y`, `rotation`, `scaleX`, `scaleY`, `anchorX`, `anchorY`, `tint`, `alpha`, `frame`), each read once per particle, and the frames.

- `drawParticles(buffers, texture, { columns, count, upload, frames, matrix, tint, target, blend, stencil, pixelGrid })` draws `count` particles in one call, in order. `upload` names the columns copied first, as they are, with no packing; the others keep what was copied before. The first draw copies every column and the frames, whatever `upload` says (the buffers' `filled` turns true then). Each quad's corners are worked out in the vertex shader: the frame's size scaled, around the anchor, turned, placed, then through `matrix`. A particle with no alpha covers nothing.

## A tiling of a frame

`renderTiling(gpu, texture, { corners, tiles, map, trim, frame, tint, target, blend, stencil })` repeats one frame of a texture over a quad, in a draw call of its own: the GPU's repeat (`wrap: 'repeat'`) can only repeat a whole texture, so a frame of a sheet is repeated by its shader, as Pixi's tiling shader repeats a texture that isn't a whole one. `corners` are the quad's in target pixels (top-left first, clockwise) and `tiles` where each falls in the pattern, in tiles; each pixel takes its place in its tile (`fract`), and `map` (`[a, b, c, d, tx, ty]`) carries that place, 0 to 1 over the picture upright and before trimming, to where the texture holds it, turned as the frame is. Outside `trim` (the part of a tile a trimmed frame holds, 0 to 1) nothing is drawn; reads stay half a texel inside `frame` (its rectangle in the texture, 0 to 1), so the frames packed around it never bleed in. The mip level is worked out from the pattern before it is cut into tiles, so no seam shows where a tile starts again, and a `sharp` texture is read sharp-bilinear. island draws its `tiling` of a frame with it; a tiling of a whole texture stays in the batch, on the GPU's repeat.

`prepareTiling(gpu)` compiles its shader now, drawing nothing, as `prepareFilters` does for filters: compiling stalls the frame it lands in, so island's `prepare` does it on a loading screen when a tiling of a frame is in the scene.

## Framebuffers and passes

- `framebuffer(gpu, size, { scaleMode, wrap, wrapS, wrapT, antialias, topRowFirst, resolution, signal })` is a texture to draw into instead of the surface, then read like any other. `wrap`, `wrapS` and `wrapT` are its texture's, as `texture`'s (`clamp` by default): one drawn into once with `wrap: 'repeat'` can then be repeated. With `antialias`, draws go to a multisampled twin, and `resolveSamples(gpu, target)` turns them into the texture before it is read. Its rows run bottom up, as the surface's; with `topRowFirst` its top row is stored first, as an image's, so what is drawn into it is upright when its texture is drawn as a picture (a sprite). Its texture says which in `rowsBottomUp` (true only for a framebuffer made without `topRowFirst`; false for images), and batches, particles, passes, `upscale`, `copyToTexture` and `readPixels` follow it. Filters read top row first, as Pixi's (`vTextureCoord` y 0 at the top): `pass` throws when its `input` or `filterInput` is a framebuffer whose rows run bottom up, and `applyFilters` when its `input` is; an image, or a framebuffer made with `topRowFirst`, is read the right way up.
- `readPixels(gpu, { target, rect })` reads `rect` (y down, from the top-left; all of it by default) of a framebuffer or of the surface as a `Uint8Array` of RGBA bytes, premultiplied as drawn, the top row first whichever way the target stores its rows. A `rect` past the edge throws.
- `pass(gpu, { fragment, vertex, input, filterInput, target, area, at, resolution, targetResolution, blend, stencil, globalFrame, uniforms, samplers })` draws a texture through a fragment shader: it reads `uTexture` at `vTextureCoord` (the top-left at 0, 0, as a Pixi filter's) and writes `finalColor`, upright into a framebuffer of either row order or the surface (`uOutputTexture.z` is 1 or -1, as Pixi sets it), `area` of the input landing at `at` (y down, in the target's real pixels; its corner by default), mixed by `blend` and masked by `stencil` as `render`'s. It gets `uInputSize` and `uOutputFrame.zw` in units of `resolution` real pixels of the input, `uOutputFrame.xy` (`at`) and `uOutputTexture` in units of `targetResolution` real pixels of the target (`resolution` by default, 1 by default; either not a number above 0 throws; island passes the real pixels per scene pixel, so filters measure in scene pixels whatever resolution each side is drawn at), `uInputPixel` in real pixels, `uInputClamp`, and `uGlobalFrame`: `globalFrame`, `[x, y, width, height]` in real pixels, where `area`'s top-left sits in the whole target the picture ends up in and that target's size (the pass's own target, from its corner, when left out). A pattern fixed to the screen reads its pixel there, the same in every pass: `uGlobalFrame.xy + floor(vTextureCoord * uInputPixel.xy) + 0.5`; `gl_FragCoord` is the pixel of whichever target this pass draws into. `applyFilters` hands its `globalFrame` to every pass. The reserved samplers `uTexture`, `uFilterInput` and `uBackTexture` are bound only when the shader declares them; any other sampler or uniform it lacks throws.
- `pool(gpu, { signal })`, `borrow(pool, size, { antialias })` and `giveBack(pool, target)` lend framebuffers, each side the next power of two, their top row first (`topRowFirst`) as filters read them, so a filter doesn't make new ones every frame. Giving back one the pool didn't lend, or one given back already, throws: lent twice, two passes would draw into it at once.
- `applyFilters(gpu, plans, { input, target, pool, area, resolution, at, targetResolution, blend, stencil })` runs every pass of every filter's plan, each reading what the last one drew, all at the same `resolution`. The passes before the last draw into framebuffers borrowed from `pool`, from their corner, so their `uOutputFrame.xy` is 0; the last draws straight into `target` (the surface when left out) at `at`, at `targetResolution`, mixed by `blend` over what it holds and masked by `stencil`, as Pixi draws a filter's last pass where the picture ends up: there its `uOutputFrame.xy` is the area's corner, and a Pixi shader that adds it to `vTextureCoord * uInputSize.xy` finds its place on the screen. A plan's `screened` passes are not run: they go over what is below the node, which is the scene renderer's (island's) to draw. Every pass of a plan can also read what that filter received, before its first pass, as `uFilterInput`: a bloom adds the node back over its blur. It is read at the pass's own `vTextureCoord`, so an `input` of another size than the framebuffers lent for `area` is first copied into one. When a pass throws (a shader that doesn't compile), what was borrowed is given back before the error goes on.
- `prepareFilters(gpu, plans)` compiles now every shader `applyFilters` would compile the first time it draws `plans` (the `screened` passes' too), and draws nothing: compiling one stalls the frame it lands in, so island's `prepare` does it on a loading screen.
- `copyToTexture(gpu, { source, rect, destination })` copies what is already drawn (for a blend mode that mixes with it) from `destination`'s first row, in its own order, whichever way `source` stores them: upright either way. Same size only: a copy doesn't scale.
- `upscale(gpu, { input, area, target, rect, filterMode })` draws a small picture bigger, `retroAA` or `point`, upright whichever way its input and target store their rows: the last step of a pixel-perfect scene.
- `targetSize(gpu, target)` is the size draws go into, in real pixels.
- `BLEND_FRAGMENTS` holds each advanced blend mode as a pass's fragment, and `MASK_FRAGMENT` a soft mask's (`uChannel` 1 reads the mask's alpha, 2 its luminance, 0 its red times its alpha, as Pixi's default mask). island reaches them through the backend value.

## In a worker

cable runs on an `OffscreenCanvas` the page hands over, and so do line's `loadImage` and `ticker`, island's scenes and glass's filters. `fitCanvas` needs the page: `fitCanvas(canvas, { signal, worker })` measures the canvas there and posts `{ type: 'cable:size', width, height, resolution }` to the worker, where `followSize(gpu, self, { signal, renderer })` sets the `OffscreenCanvas`'s `width` and `height` and the renderer's `resolution`. Your own `onmessage` sees those messages too: skip the `cable:` ones.

```ts
// page.ts
const offscreen = canvas.transferControlToOffscreen()
const worker = new Worker(new URL('./scene.ts', import.meta.url), {
  type: 'module',
})
worker.postMessage({ canvas: offscreen }, [offscreen])
cable.fitCanvas(canvas, { signal, worker })

// scene.ts, the worker
import * as cable from '@nexoamigos/nexo/cable'
import { ticker } from '@nexoamigos/nexo/line'
import { draw, group, renderer } from '@nexoamigos/nexo/island'

self.onmessage = ({ data }) => {
  if (!data.canvas) return // fitCanvas's own messages, read by followSize
  const { signal } = new AbortController()
  const gpu = cable.cable(data.canvas, { signal })
  const view = renderer(gpu, { signal, backend: cable })
  cable.followSize(gpu, self, { signal, renderer: view })
  const stage = group()
  ticker(() => draw(view, stage), { signal })
}
```

WebKit on Linux (and Safari before 17) gives a worker's `OffscreenCanvas` no WebGL2: there cable throws saying so, and the same code runs on the page's thread, on the same `OffscreenCanvas`.

Chromium sometimes refuses the first context in a worker while its GPU process is still settling, and reports the failure as one that can be retried: cable asks once more, at once, on the same canvas. Refused twice, it throws with the reason the browser gave (`webglcontextcreationerror`'s `statusMessage`), when it gave one.

## A lost context

The browser can take the GPU away: a driver reset, too many contexts on one page, a phone putting the tab to sleep. cable cancels the loss (the WebGL way of asking for the context back) and waits; on a `<canvas>` and on an `OffscreenCanvas`, in a worker too.

```ts
const gpu = cable.cable(canvas, {
  signal,
  onContextLost: () => console.warn('the GPU is gone for now'),
  onContextRestored: () => drawMinimap(), // what you drew into your own framebuffer, drawn again
})
```

- **While it is lost**, every cable call draws nothing and none throws or logs, so the frame loop goes on as it was: `clear`, `render`, `flush` (which still empties the batch), `drawParticles`, `renderTiling`, `pass`, `copyToTexture` and `upload` do nothing, `readPixels` gives zeros. What is made meanwhile (a text's texture, a batch) is made when the context is back.
- **When it is back**, everything cable made comes back on its next use, from what cable kept, as Pixi does: a texture is uploaded again from its source (the image, `ImageBitmap`, canvas, video or pixels it was made from, or the last one `upload` gave it), a program compiled again from its shaders, a buffer copied again from its `data`, a batch and particles' buffers made again (the first `drawParticles` after copies every column). The context's state (premultiplied uploads, blending) is set again.
- **What doesn't come back:** what was drawn into a framebuffer, since only the GPU had it. A framebuffer comes back empty, the right size. A sealed `recording` doesn't either: it kept no copy, so `replay` throws until another is recorded (a replay while the context is still gone draws nothing), and so does `rerecord`, whose buffers went with the context. island draws its own caches again by itself (`cacheAsTexture`) and records its kept graphics again; what you drew yourself (a `generateTexture`, a framebuffer you filled) you draw again in `onContextRestored`. A source you closed after making the texture (`bitmap.close()`, a `VideoFrame`'s `close()`) can't be uploaded again: keep it open while the texture lives.
- `contextRestoresOf(gpu)` says how many times the context came back: a cache of drawings keeps the count it was drawn at, and draws again when it changes.
- What you make with `gpu.gl` yourself is yours to make again in `onContextRestored`.

## Known limits

- WebGL2 only. There is no Canvas 2D fallback and no WebGPU backend yet; WebGPU is planned when Linux and WebKitGTK ship it by default.
- Provisional names, not yet approved: the `antialias` option of `framebuffer` and `borrow`, and `ParticleColumn`.

## Coming from Pixi and RetroArch

- **Pixi:** `fitCanvas` rounds the buffer as Pixi does; `pixelGrid` is `roundPixels`; `particleBuffers` is `ParticleBuffer`; `renderTiling` is the tiling shader of a `TilingSprite` whose texture isn't a whole one (`uMapCoord`, `uClampFrame`); `pool` lends as `TexturePool`, by powers of two. A `pass` shader is written as a Pixi filter's, with the same `uInput*` and `uOutput*` uniforms.
- **RetroArch:** `scaleMode: 'sharp'` is its sharp-bilinear.

## Why it works this way

- **A GPU core apart from the scene.** The scene knows no WebGL, so it can be tested without a GPU, and only this module changes when WebGPU arrives. 3D and AR will use the same core, as a value.
- **WebGL2-shaped, not abstract.** An interface general enough for WebGPU would be designed before its second case exists. It is designed when WebGPU arrives; until then cable says what WebGL2 does, in fewer words.
- **WebGL2 only.** A Canvas 2D fallback would duplicate the renderer for about 3% of browsers, and Safari's Canvas 2D has no `ctx.filter`. Without WebGL2 the page's HTML is the answer: what matters lives there.
- **Plain data and a signal.** A context, a texture, a batch are plain objects; one signal frees them all, in a visible call, never in a destructor. `gl` stays in reach for what cable doesn't wrap.
- **Premultiplied alpha everywhere.** One rule for uploads, blending and filters, so a see-through edge is never darkened and filters compose without fixing colours between steps.
- **A lost context comes back by itself.** Every resource keeps what it was made from, and is made again on its next use, as Pixi's are: the app's frame loop doesn't change, and nothing is made again that isn't drawn. Only what the GPU alone held, a framebuffer's pixels, is the app's to redraw.
- **A typo throws.** WebGL ignores a uniform or attribute it doesn't have; cable names the one you wrote and the ones there are.
