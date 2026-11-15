# glass

Filters for Nexo's graphics: blur, colour matrices, displacement, noise, the CRT screen and the rest of pixi-filters, and filters of your own from a fragment shader. A filter is plain data a node lists in its `filters`; the same filter works on a 2D node and, later, a 3D one. The name is from The Witness: in the bunker, panels are read through tinted glass, and the colour you read depends on the glass in front of you; a filter changes what you see without changing what is there.

## At a glance

```ts
import * as cable from '@nexoamigos/nexo/cable'
import { add, loadImage, ticker } from '@nexoamigos/nexo/line'
import { draw, group, renderer, sprite } from '@nexoamigos/nexo/island'
import { blur, colorMatrix, crt, filter, sepia } from '@nexoamigos/nexo/glass'

const controller = new AbortController()
const { signal } = controller
const gpu = cable.cable(canvas, { signal })
const view = renderer(gpu, { signal, backend: cable })
const stage = group()
const shot = cable.texture(gpu, await loadImage('/img/pacman.png', { signal }))

// A filter is plain fields: change them whenever you like, the next draw shows it
const soft = blur({ strength: 4 })
const film = colorMatrix()
sepia(film)
const screen = crt({ noise: 0.2, lineContrast: 0.3 })

const cabinet = sprite(shot, { filters: [film, screen] })
add(stage, cabinet, { signal })

// A filter of your own: a fragment shader as Pixi writes one
const fade = filter({
  fragment: `in vec2 vTextureCoord;
uniform sampler2D uTexture;
uniform float uAmount;
out vec4 finalColor;
void main() { finalColor = texture(uTexture, vTextureCoord) * uAmount; }`,
  uniforms: { uAmount: 1 },
})

ticker(
  ({ dt }) => {
    screen.time += dt / 1000 // the lines roll
    screen.seed = Math.random() // new grain
    cable.clear(gpu, [0, 0, 0, 1])
    draw(view, stage)
  },
  { signal },
)

// Swap the list at any time
cabinet.filters = [soft, fade]
fade.uniforms.uAmount = 0.5

controller.abort()
```

## Setup

Every filter has its own import path: `@nexoamigos/nexo/glass/blur`, `glass/crt`, `glass/filter`, … The index `@nexoamigos/nexo/glass` lists them all. Nothing runs at import.

glass imports no other module's code; its filters have line's `Filter` shape (`import type`). It draws nothing itself: island, given cable as its backend, runs a node's filters with cable's `applyFilters`. So glass carries no WebGL calls, only shader text and plain fields.

## How a filter works

- A filter is an object with fields named as Pixi names them (`soft.strength = 12`) and a `make` function. On every draw, the renderer calls `make(filter)`, which turns the fields as they are now into a plan: the passes to run, the padding, and uniforms. Nothing is recomputed behind your back.
- A node's `filters` run in order, each reading what the last one drew, over the node and everything in it. The node is drawn into a lent framebuffer (its measured box plus the filters' padding, or line's `filterArea`), filtered, then drawn back, mixed and masked as the node.
- Every filter takes these options, all with defaults:

| Option           | Default   | What it does                                                                                      |
| ---------------- | --------- | ------------------------------------------------------------------------------------------------- |
| `enabled`        | `true`    | `false` skips it.                                                                                 |
| `resolution`     | `inherit` | Real pixels per scene pixel for its work: lower is cheaper and softer. `inherit`: the renderer's. |
| `blendMode`      | `inherit` | How the filtered node mixes with what's below. `inherit`: the node's.                             |
| `antialias`      | `inherit` | Draws the node multisampled first. `inherit`: as the surface. Any filter's `false` turns it off.  |
| `clipToViewport` | `true`    | Only the part on the screen (or framebuffer) is filtered.                                         |
| `backdrop`       | `false`   | The shader also gets what is already drawn below the node, as `uBackTexture`.                     |
| `uniforms`       | `{}`      | Values given to every pass.                                                                       |

## Your own filters

`filter({ fragment, vertex, uniforms, samplers, padding, …options })` makes a filter from one fragment shader; `filter({ passes: [...] })` from several, run one after another. Shaders are written as Pixi's: GLSL ES 3.00, reading `uTexture` at `vTextureCoord` and writing `finalColor`. Each pass also gets Pixi's `uInputSize`, `uInputPixel`, `uInputClamp`, `uOutputFrame` and `uOutputTexture`, and, when it declares it, `uFilterInput`: what the filter received before its first pass, so a later pass can lay the node back over what the earlier ones drew (Pixi keeps that input inside a filter's `apply()`; the name is provisional). `padding` is the room around the node the filter spreads into, in scene pixels.

## The filters

| Kind                | Filters                                                                                                                                                                                        |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Basic               | `alpha` (the node faded as one flat picture), `passthrough`                                                                                                                                    |
| Blur                | `blur` (Pixi's Gaussian: `strength`, `strengthX`, `strengthY`, `quality`, `kernelSize`, `repeatEdgePixels`), `kawaseBlur`, `motionBlur`, `radialBlur`, `zoomBlur`, `tiltShift`, `backdropBlur` |
| Colour              | `colorMatrix`, `adjustment`, `hslAdjustment`, `luma`, `colorOverlay`, `colorReplace`, `multiColorReplace`, `colorMap`, `colorGradient`, `simpleLightmap`                                       |
| Distortion          | `displacement`, `bulgePinch`, `twist`, `shockwave`, `reflection`, `rgbSplit`, `glitch`                                                                                                         |
| Light and edges     | `glow`, `bloom`, `advancedBloom`, `outline`, `bevel`, `emboss`, `dropShadow`, `godray`, `convolution`                                                                                          |
| Texture and screens | `crt`, `oldFilm`, `noise`, `simplexNoise`, `pixelate`, `dot`, `crossHatch`, `ascii`, `fxaa`                                                                                                    |

Each has pixi-filters' (or Pixi's) defaults and shaders, and a doc comment with an example. A few work differently:

- **`colorMatrix`** holds a 5 × 4 `matrix` and an `alpha`. Its 21 helpers set the matrix, verb and object, as Pixi's methods: `sepia(film)`, `brightness(film, 1.5)`, `hue(film, radians(90))`, `tint(film, 'tomato')`, … Most take `multiply` to combine with the matrix already there; `reset(film)` goes back to no change.
- **`displacement({ map, scale })`**: `map` is a sprite placed in the filtered node's own space, as a mask is, and never drawn itself. Move it and the ripples drift; turn the node and the push turns with it.
- **`crt` and `noise`** move nothing by themselves: advance `time` and `seed` in your ticker. A CRT whose `seed` stays at its default 0 shows flat grain, as pixi-filters'.
- **`luma()`** is pixi-filters' `GrayscaleFilter`; `colorMatrix`'s `grayscale(film, scale)` helper is Pixi's, a grey you can mix or fade.
- **`bloom`, `advancedBloom` and `backdropBlur`** have no padding, as pixi-filters': the glow and the frost stay inside the node's box. `backdropBlur` turns `backdrop` on and needs see-through parts in the node to show what is behind; it can't run at a filter `resolution` below the renderer's (a backdrop copy can't scale).
- **Angles are in radians**, as a node's `rotation` is: `hue`'s rotation, `hslAdjustment`'s `hue`, the `angle` of `godray`, `colorGradient` and `radialBlur`, `bevel`'s `rotation`, `glitch`'s `direction` (`dot` and `twist` already took radians in pixi-filters). pixi-filters and Pixi take degrees for these: wrap a ported number in line's `radians()`, as `godray({ angle: radians(30) })`.
- **Colours** in `tint`, `colorTone` and the pixi-filters ports take any `ColorSource` (line's): `0xRRGGBB`, a CSS colour or `[r, g, b, a?]` from 0 to 1. Where a filter has an `alpha` of its own beside its colour, the colour's own alpha is left out, as in Pixi. Points are `[x, y]` tuples (no `centerX` aliases); sizes are in filter pixels.

## In a worker

Filters are plain data and shader text: they run wherever island and cable run, an `OffscreenCanvas` in a worker included.

## Known limits

- **One pass more than pixi-filters** in `bloom`, `backdropBlur` and `dropShadow`: pixi-filters mixes in a pass's blend mode or blurs its back texture directly; here a pass of its own does it, reading `uFilterInput` (or `uBackTexture`). The picture is the same.
- **Effects that need depth** (SSAO, depth of field, motion blur from velocities) come with the 3D phase.
- **Provisional names:** `uFilterInput`, `luma` (beside `colorMatrix`'s `grayscale`), `refreshGlitch` and `shuffleGlitch` (Pixi's `refresh()` and `shuffle()`), `GlitchFillMode`, `ColorStop`.
- `colorGradient` takes its stops as values, with no CSS-gradient string; `simpleLightmap` and `colorMap` need their texture.
- Blend modes are line's and island's: their formulas follow the W3C spec, not Pixi's.

## Why it works this way

- **Its own module.** Inside cable, dozens of effects would bury the GPU core; inside island, a 3D module would have to import 2D to filter, and the scene would hold GLSL. On its own, glass works on any module's nodes, as pixi-filters and Three's post-processing do.
- **Fields plus `make`.** A filter keeps Pixi's field names, so `soft.strength = 12` reads as it does there. A setter per setting would mean hundreds of functions; making a new filter on each change would make garbage and lose its state. `make` is called by the renderer on every draw, in sight.
- **Per node, not per screen.** A node's `filters` field gives one object a CRT without layers, material swaps or a second composer, which is what Three's selective post-processing asks for.
- **pixi-filters' shaders and defaults.** Someone who knows pixi-filters finds the same names, fields and picture, and the two can be compared side by side. Where glass differs (a framebuffer's rows run bottom up, a read is premultiplied), the filter's doc comment says so and why.
