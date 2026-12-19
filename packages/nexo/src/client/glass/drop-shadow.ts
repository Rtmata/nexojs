import type { ColorSource, Filter, FilterPlan } from '../line/nodes'
import { filterBase, type FilterOptions } from './filter'
import { kawasePasses, kawaseReach, kernelsFor } from './kawase-blur'
import { pairOf, pointOf, shown } from './point'
import { rgb } from '../color/css'

/** A soft shadow, as pixi-filters' `DropShadowFilter`: change any field whenever you like. */
export interface DropShadowFilter extends Filter {
  /** Where the shadow falls from the node, `[x, y]` in scene pixels, y down: `[4, 4]` by default. */
  offset: [number, number]
  /** The shadow's colour: any `ColorSource` (opaque: its alpha goes in `alpha`). Black (0) by default. */
  color: ColorSource
  /** How dark the shadow is, 0 to 1: 0.5 by default. */
  alpha: number
  /** The shadow alone, without the node: false by default. */
  shadowOnly: boolean
  /** How far the shadow's blur spreads (a Kawase blur's `strength`): 2 by default. */
  blur: number
  /** The blur's passes: 3 by default. */
  quality: number
  /** The blur's kernels, one pass each; `null` (the default) works them out from `blur` and `quality`. `kernels` wins while it isn't null; set it back to null to use blur and quality. */
  kernels: number[] | null
  /** The blur's `pixelSize`, `[x, y]` (a number is both): `[1, 1]` by default. */
  pixelSize: number | [number, number]
}

export interface DropShadowOptions extends FilterOptions {
  readonly offset?: readonly [number, number]
  readonly color?: ColorSource
  readonly alpha?: number
  readonly shadowOnly?: boolean
  readonly blur?: number
  readonly quality?: number
  readonly kernels?: readonly number[] | null
  readonly pixelSize?: number | readonly [number, number]
}

/**
 * A soft shadow under the node, as pixi-filters' `DropShadowFilter`
 * (its defaults, its shaders): the node's shape in `color`, moved by
 * `offset` and blurred with `kawaseBlur`'s passes, then the node over
 * it (unless `shadowOnly`).
 *
 *   const shadow = dropShadow({ offset: [6, 6], alpha: 0.4 })
 *   card.filters = [shadow]
 *   shadow.blur = 4 // softer on the next draw
 */
export function dropShadow(options: DropShadowOptions = {}): DropShadowFilter {
  const { offset = [4, 4], color = 0, alpha = 0.5, ...rest } = options
  const { shadowOnly = false, blur = 2, quality = 3, ...more } = rest
  const { kernels = null, pixelSize = 1, ...settings } = more
  const at = pointOf(offset, "dropShadow's offset")
  const shadow = { offset: at, color, alpha, shadowOnly }
  const blurring = { blur, quality, kernels: kernels && [...kernels] }
  const size = pairOf(pixelSize, "dropShadow's pixelSize")
  return {
    ...filterBase(settings),
    ...shadow,
    ...blurring,
    pixelSize: size,
    make,
  }
}

/**
 * The shadow pass, the blur's, then the node over them (`uFilterInput`,
 * what the filter received), as pixi-filters' base pass draws it. The
 * padding is the larger offset and the blur's passes' reach
 * (`kawaseReach`, `pixelSize` included: pixi-filters leaves it out, and
 * cuts the shadow). Without kernels given, pixi-filters' formula (twice
 * the blur and four pixels a pass, times `pixelSize`) where it gives
 * more, as it does unless a strong blur runs in many passes. A blur
 * below 0 or not finite throws (the padding would be below 0).
 */
function make(shadow: DropShadowFilter): FilterPlan {
  if (!shadow.kernels && !(Number.isFinite(shadow.blur) && shadow.blur >= 0))
    throw new Error(
      `glass: dropShadow's blur is ${shown(shadow.blur)}; write a number of scene pixels, 0 or more`,
    )
  const kernels = kernelsFor(shadow, shadow.blur, 'dropShadow')
  const [x, y] = pointOf(shadow.offset, "dropShadow's offset")
  const pixelSize = pairOf(shadow.pixelSize, "dropShadow's pixelSize")
  const uniforms = {
    uOffset: [x, y],
    uColor: rgb(shadow.color, 'glass', 'alpha'),
    uAlpha: shadow.alpha,
  }
  const clamp = false // reads past the node's edge, as pixi-filters'
  const passes = [
    { fragment: DROP_SHADOW, uniforms },
    ...kawasePasses(kernels, pixelSize, clamp),
    ...(shadow.shadowOnly ? [] : [{ fragment: OVER }]),
  ]
  const reach = kawaseReach(kernels, pixelSize, shadow.resolution)
  const pixiReach =
    (shadow.blur * 2 + Math.max(1, Math.round(shadow.quality)) * 4) *
    Math.max(...pixelSize.map(Math.abs))
  const blurReach = shadow.kernels ? reach : Math.max(pixiReach, reach)
  const padding = Math.ceil(Math.max(Math.abs(x), Math.abs(y)) + blurReach) // whole: island truncates a fraction
  return { passes, padding }
}

/**
 * pixi-filters' drop shadow fragment: the node's alpha read `uOffset`
 * back, in `uColor` (its `sample` is `color` here: GLSL ES 3.00 reserves the word). The offset is y down, as the scene.
 */
const DROP_SHADOW = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform float uAlpha;
uniform vec3 uColor;
uniform vec2 uOffset;
uniform vec4 uInputSize;
void main(void) {
  vec4 color = texture(uTexture, vTextureCoord - uOffset * uInputSize.zw);
  color.rgb = uColor.rgb * color.a;
  color *= uAlpha;
  finalColor = color;
}`

/** The node over its shadow, premultiplied as Pixi's normal blend: the shadow shows where the node doesn't cover it. */
const OVER = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform sampler2D uFilterInput;
void main(void) {
  vec4 node = texture(uFilterInput, vTextureCoord);
  finalColor = node + texture(uTexture, vTextureCoord) * (1.0 - node.a);
}`
