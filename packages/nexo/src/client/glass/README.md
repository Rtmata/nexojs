# glass

Filters for Nexo's graphics: blur, colour matrices, displacement, noise, the CRT screen and some forty more, and filters of your own from a fragment shader. A filter is plain data a node lists in its `filters`; the same filter works on a 2D node and, later, a 3D one. The name is from The Witness: in the bunker, panels are read through tinted glass, and the colour you read depends on the glass in front of you; a filter changes what you see without changing what is there.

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

// A filter of your own, from a fragment shader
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

glass imports no other module's code; its filters have line's `Filter` shape (`import type`), and the vertex shaders it writes start with `FILTER_POSITION`, the shader text every filter vertex shares, which line exports and glass takes from an internal folder (a string, no code). It draws nothing itself: island, given cable as its backend, runs a node's filters with cable's `applyFilters`. So glass carries no WebGL calls, only shader text and plain fields.

## How a filter works

- A filter is an object with plain fields (`soft.strength = 12`) and a `make` function. On every draw, the renderer calls `make(filter)`, which turns the fields as they are now into a plan: the passes to run, the padding, and uniforms. Nothing is recomputed behind your back.
- A node's `filters` run in order, each reading what the last one drew, over the node and everything in it. The node is drawn into a lent framebuffer (its measured box plus the filters' padding, or line's `filterArea`) and filtered; the last pass draws straight where the node is drawn, mixed and masked as the node, as Pixi's does.
- Every filter takes these options, all with defaults:

| Option           | Default   | What it does                                                                                                 |
| ---------------- | --------- | ------------------------------------------------------------------------------------------------------------ |
| `enabled`        | `true`    | `false` skips it.                                                                                            |
| `resolution`     | `inherit` | Real pixels per scene pixel for its work: lower is cheaper and softer. `inherit`: the renderer's.            |
| `blendMode`      | `inherit` | How the filtered node mixes with what's below. `inherit`: the node's.                                        |
| `antialias`      | `inherit` | Draws the node multisampled first. `inherit`: as the surface. Any filter's `false` turns it off.             |
| `clipToViewport` | `true`    | Only the part on the screen (or framebuffer) is filtered.                                                    |
| `backdrop`       | `false`   | The shader also gets what is already drawn below the node, as `uBackTexture`.                                |
| `padding`        | `0`       | Room around the node, in scene pixels. A filter that needs more (a blur's reach) gets the larger of the two. |
| `uniforms`       | `{}`      | Values given to every pass. A name the filter also sets itself, in its plan or a pass, throws on the draw.   |

A colour goes into a uniform through `rgbOf(color)` (red, green and blue, 0 to 1; a colour with an alpha of its own throws, as glass's own filters do) or `rgbaOf(color)` (with its alpha, straight): `uniforms: { uColor: rgbOf(0xed427c) }`, where Pixi passes a `Color`.

## Your own filters

`filter({ fragment, vertex, uniforms, samplers, padding, …options })` makes a filter from one fragment shader; `filter({ passes: [...] })` from several, run one after another. Shaders are GLSL ES 3.00, reading `uTexture` at `vTextureCoord` and writing `finalColor`; a `vertex` of your own starts with line's `FILTER_POSITION` (see line's README), as glass's do. Each pass also gets `uInputSize`, `uOutputFrame` and `uOutputTexture` in scene pixels (so a distance in the shader is one too; `uOutputFrame.xy` is 0 but on the last pass, where it is the area's corner in the target it draws into, as Pixi's), `uInputPixel` (the input's size in real pixels, for a shader that reads the very next texel, as `fxaa`), `uInputClamp`, `uGlobalFrame` (where the filter's area sits in the draw's whole target, in real pixels: a pattern fixed to the screen, as `crossHatch`'s lines and `noise`'s grain, reads its pixel at `uGlobalFrame.xy + floor(vTextureCoord * uInputPixel.xy) + 0.5`, in any pass and inside other filters), and, when it declares it, `uFilterInput`: what the filter received before its first pass, so a later pass can lay the node back over what the earlier ones drew (the name is provisional). Its `padding` is the room around the node it spreads into, in scene pixels.

## The filters

| Kind                | Filters                                                                                                                                                                                 |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Basic               | `alpha` (the node faded as one flat picture), `passthrough`                                                                                                                             |
| Blur                | `blur` (Gaussian: `strength`, `strengthX`, `strengthY`, `quality`, `kernelSize`, `repeatEdgePixels`), `kawaseBlur`, `motionBlur`, `radialBlur`, `zoomBlur`, `tiltShift`, `backdropBlur` |
| Colour              | `colorMatrix`, `adjustment`, `hslAdjustment`, `luma`, `colorOverlay`, `colorReplace`, `multiColorReplace`, `colorMap`, `colorGradient`, `simpleLightmap`                                |
| Distortion          | `displacement`, `bulgePinch`, `twist`, `shockwave`, `reflection`, `rgbSplit`, `glitch`                                                                                                  |
| Light and edges     | `glow`, `bloom`, `advancedBloom`, `outline`, `bevel`, `emboss`, `dropShadow`, `godray`, `convolution`                                                                                   |
| Texture and screens | `crt`, `oldFilm`, `noise`, `simplexNoise`, `pixelate`, `dot`, `crossHatch`, `ascii`, `fxaa`                                                                                             |

Each has a doc comment with an example. A few need a word more:

- **`colorMatrix`** holds a 5 × 4 `matrix` and an `alpha`. Its 21 helpers set the matrix, verb and object, their numbers by name in an options object: `sepia(film)`, `brightness(film, { b: 1.5 })`, `hue(film, { rotation: radians(90) })`, `tint(film, { color: 'tomato' })`, `colorTone(film, { darkColor: 0x000040 })`, … Most also take `multiply`, to combine with the matrix already there: `sepia(film, { multiply: true })`; `reset(film)` goes back to no change.
- **`displacement({ map, scale })`**: `map` is a sprite placed in the filtered node's own space, as a mask is, and never drawn itself. Move it and the ripples drift; turn the node and the push turns with it.
- **`crt`, `noise` and `oldFilm`** move nothing by themselves: advance `time` and `seed` in your ticker. Their `seed` moves where the grain falls (0 has grain too). A CRT's grain and vignette, and old film's grain, change the colour only: a see-through node stays as see-through, and what shows through it gets no grain.
- **`luma()`** is a plain grey, in one pass (Rec. 601 luma); `colorMatrix`'s `grayscale(film, { scale })` helper is a grey you can mix or fade.
- **`bloom`** draws the node as it is and lays its blur over the node and whatever is below it in `screen` mode, wherever it is in the node's `filters`: the halo only lightens, the background included, and the filters after it don't change it.
- **`bloom`, `advancedBloom` and `backdropBlur`** have no padding: the glow and the frost stay inside the node's box. `backdropBlur` turns `backdrop` on and needs see-through parts in the node to show what is behind; it can't run at a filter `resolution` below the renderer's (a backdrop copy can't scale).
- **Angles are in radians**, as a node's `rotation` is: `hue`'s rotation, `hslAdjustment`'s `hue`, the `angle` of `godray`, `colorGradient` and `radialBlur`, `bevel`'s `rotation`, `glitch`'s `direction`, `dot`'s and `twist`'s angles. From degrees, wrap the number in line's `radians()`, as `godray({ angle: radians(30) })`.
- **Colours** in `tint`, `colorTone` and every filter take any `ColorSource` (line's): `0xRRGGBB`, a CSS colour or `[r, g, b, a?]` from 0 to 1. A filter's colours are opaque: one with an alpha below 1 throws, and where the filter has an `alpha` (or `lightAlpha`, `shadowAlpha`) beside the colour, the message says to put it there. `colorTone` and `night` take 0 as a value (black, no tone, no change); only what is left out takes the default.
- **Points** are `[x, y]` tuples. Every distance a filter takes (a thickness, an offset, a radius, a point, the padding) is in scene pixels, at any renderer `resolution` and any filter `resolution`: `outline({ thickness: 4 })` is 4 scene pixels wide everywhere; a lower `resolution` only draws it softer. Anything else (`{ x, y }`, a NaN) throws when the filter is made or on the next draw, saying how to write it. A distance that can't be below 0 (`glow`'s `distance`, `outline`'s `thickness`, `dropShadow`'s `blur`) throws on the next draw when it is. Where a number is taken for both (`bloom`'s `strength`, `pixelate`'s `size`, `displacement`'s `scale`, `bulgePinch`'s `center`, the `pixelSize` of `kawaseBlur`, `advancedBloom` and `dropShadow`), the field takes one too.
- **`kernels`** in `kawaseBlur`, `advancedBloom` and `dropShadow` wins while it isn't null; set it back to null to use blur (or `strength`) and quality. An empty list throws: it would draw no blur; so does a kernel that isn't a finite number.
- **`glitch`**: `slices` is a whole number from 1 to 64 (the shader keeps two arrays of them). After changing it, call `refreshGlitch(filter)` for sizes and offsets of the new count (a draw before that throws, naming it); it also gives new ones at the same count. Drawing never changes the filter.

## In a worker

Filters are plain data and shader text: they run wherever island and cable run, an `OffscreenCanvas` in a worker included.

## Known limits

- **Effects that need depth** (SSAO, depth of field, motion blur from velocities) come with the 3D phase.
- `colorGradient` takes its stops as values, with no CSS-gradient string; `simpleLightmap` and `colorMap` need their texture.
- Blend modes are line's and island's: their formulas follow the W3C spec.

## Coming from Pixi

- **pixi-filters' shaders and defaults** are kept, with the same names and fields, so the two can be compared side by side. Where glass differs (a read is premultiplied), the filter's doc comment says so and why. A shader of Pixi's runs here as it is: `vTextureCoord` has its top-left at 0, 0, as there.
- **Fields are named as Pixi names them**, so `soft.strength = 12` reads as it does there. Shaders are written as Pixi's, with the same `uInput*`, `uOutput*` and `uGlobalFrame` uniforms; `uFilterInput` is what Pixi keeps inside a filter's `apply()`. Pixi's `uGlobalFrame.xy` is the corner of the target the last pass draws into, meant to be added to `gl_FragCoord` there; here it is the filter area's corner in the whole target, the same in every pass. `crossHatch`, `noise` and `tiltShift`'s jitter lay their pattern on the whole target's pixels from the top: as Pixi's in a render texture; on the screen Pixi counts rows from the bottom, and inside another filter from that filter's area, so there its lines and grain fall elsewhere.
- **Name mappings:** `luma()` is pixi-filters' `GrayscaleFilter`, and `colorMatrix`'s `grayscale` helper is Pixi's method. The `colorMatrix` helpers are Pixi's `ColorMatrixFilter` methods as functions, their arguments named in an options object (`brightness(film, { b: 1.5, multiply: true })` for Pixi's `brightness(1.5, true)`). `refreshGlitch` and `shuffleGlitch` are the glitch filter's `refresh()` and `shuffle()`.
- **Angles:** pixi-filters and Pixi take degrees for `hue`, `hslAdjustment`, `godray`, `colorGradient`, `radialBlur`, `bevel` and `glitch`; glass takes radians, so wrap a ported number in `radians()`. `dot` and `twist` already took radians.
- **Points** are `[x, y]` tuples, with no `centerX` aliases. Every `center` is in scene pixels from the area's top-left, `bulgePinch`'s too, where pixi-filters takes 0 to 1 over the area; left out (`null`), `bulgePinch`'s is the middle of the area, as Pixi's default. `twist`'s `offset` is `center` here, as the other filters call the same point.
- **Units:** scene pixels are Pixi's points, so a number ported from Pixi measures the same. `fxaa` is the one shader that reads the very next real texel (`uInputPixel`), where Pixi's reads the next point, two texels away at a resolution of 2.
- **One pass more** in `backdropBlur` only: pixi-filters blurs its back texture directly; here a first pass copies it in from `uBackTexture`, since a pass reads its picture from `uTexture`. `advancedBloom` and `dropShadow` draw as many passes as pixi-filters', with the mix over the node as a last pass reading `uFilterInput`. The picture is the same.
- **`bloom`'s halo** is screened over what is below the node too: pixi-filters screens it over the node alone and draws that normally, so over a background its halo darkens it (red over blue gives (0.5, 0, 0.5) where here the blue stays, (0.5, 0, 1)).
- **`crt`** differs from pixi-filters' in three places: its grain and vignette leave the alpha alone (Pixi's grain doubled it and its vignette squared it), and its `seed` is added to where the grain is read, so seed 0 has grain (Pixi's multiplies it: 0 gave none). `noise` and `oldFilm` add their seed the same way, and `oldFilm`'s grain is added times the alpha (Pixi's lightens what shows through a see-through node).
- **Where pixi-filters' shaders go wrong, glass doesn't copy them,** so a comparison with Pixi differs there: `bevel` and `colorMap` keep a see-through colour premultiplied once (Pixi's `bevel` darkens it, its `colorMap` brightens it); `colorGradient` in bands keeps each band's middle between the first and last stops (Pixi's can fall before the first and mix unset colours); `glitch` moves a slice up and down by `offset` scene pixels as it does sideways (Pixi's scales the vertical move by the aspect twice), and its `original` fill shows the node as it was (Pixi's reads past the node); the padding of `kawaseBlur` and `dropShadow` counts `pixelSize` (Pixi's leaves it out and cuts the blur at the node's edge), and `dropShadow`'s is its passes' reach where pixi-filters' formula falls short (kernels given, or a strong blur in many passes); `motionBlur` and `radialBlur` send at most the 2048 reads their shader makes (Pixi's divides by more and darkens), and a `kernelSize` below 1 or not a number throws (Pixi's reads 2048 samples and divides by it).
- **0 in `colorTone` and `night`** is a value here; Pixi's take 0 as left out and use the default.
- **Blend mode formulas** follow the W3C spec, not Pixi's (see island).
- **`antialias`** follows the surface by default (`'inherit'`): a node filtered on an antialiased surface keeps soft edges. Pixi's filters default to `antialias: 'off'`, drawing it without multisampling, hard-edged; `antialias: false` gives Pixi's.

## Why it works this way

- **Its own module.** Inside cable, dozens of effects would bury the GPU core; inside island, a 3D module would have to import 2D to filter, and the scene would hold GLSL. On its own, glass works on any module's nodes.
- **Fields plus `make`.** A filter is fields you set, as `soft.strength = 12`. A setter per setting would mean hundreds of functions; making a new filter on each change would make garbage and lose its state. `make` is called by the renderer on every draw, in sight.
- **Per node, not per screen.** A node's `filters` field gives one object a CRT without layers, material swaps or a second composer, which is what a post-process made for the whole screen asks for when only one object should get it.
