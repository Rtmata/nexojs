import type { Filter, FilterPlan } from '../line/nodes'
import { filterBase, type FilterOptions } from './filter'
import { kawasePasses, kernelsOf, pairOf } from './kawase-blur'
import { channels } from './channels'

/** A soft shadow, as pixi-filters' `DropShadowFilter`: change any field whenever you like. */
export interface DropShadowFilter extends Filter {
  /** Where the shadow falls from the node, `[x, y]` in the filter's pixels, y down: `[4, 4]` by default. */
  offset: [number, number]
  /** The shadow's colour: `0xRRGGBB` or a CSS colour. Black (0) by default. */
  color: number | string
  /** How dark the shadow is, 0 to 1: 0.5 by default. */
  alpha: number
  /** The shadow alone, without the node: false by default (see `dropShadow`). */
  shadowOnly: boolean
  /** How far the shadow's blur spreads (a Kawase blur's `strength`): 2 by default. */
  blur: number
  /** The blur's passes: 3 by default. */
  quality: number
  /** The blur's kernels, one pass each; `null` (the default) works them out from `blur` and `quality`. */
  kernels: number[] | null
  /** The blur's `pixelSize`, `[x, y]`: `[1, 1]` by default. */
  pixelSize: [number, number]
}

export interface DropShadowOptions extends FilterOptions {
  readonly offset?: readonly [number, number]
  readonly color?: number | string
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
 * `offset` and blurred with `kawaseBlur`'s passes.
 *
 * pixi-filters then draws the node itself over its shadow, reading the
 * filter's input again; a glass pass reads only the pass before it, so
 * for now only `shadowOnly: true` draws (the default throws, saying
 * so): draw the node again above the one with the shadow.
 *
 *   const shadow = dropShadow({ shadowOnly: true, offset: [6, 6] })
 *   add(card, sprite(art, { filters: [shadow] }), { signal })
 *   add(card, sprite(art), { signal }) // the node, over its shadow
 */
export function dropShadow(options: DropShadowOptions = {}): DropShadowFilter {
  const { offset = [4, 4], color = 0, alpha = 0.5, ...rest } = options
  const { shadowOnly = false, blur = 2, quality = 3, ...more } = rest
  const { kernels = null, pixelSize = 1, ...settings } = more
  const shadow = { offset: pairOf(offset), color, alpha, shadowOnly }
  const blurring = { blur, quality, kernels: kernels && [...kernels] }
  const size = pairOf(pixelSize)
  return {
    ...filterBase(settings),
    ...shadow,
    ...blurring,
    pixelSize: size,
    make,
  }
}

/**
 * The shadow pass, then the blur's; the padding as pixi-filters works it
 * out: the larger offset, twice the blur and four pixels per pass.
 */
function make(shadow: DropShadowFilter): FilterPlan {
  if (!shadow.shadowOnly) throw new Error(OVER_SHADOW)
  const kernels = shadow.kernels ?? kernelsOf(shadow.blur, shadow.quality)
  const [blur, passCount] = shadow.kernels
    ? [Math.max(...kernels), kernels.length]
    : [shadow.blur, Math.max(1, Math.round(shadow.quality))]
  const [x, y] = shadow.offset
  const uniforms = {
    uOffset: [x, y],
    uColor: channels(shadow.color),
    uAlpha: shadow.alpha,
  }
  const passes = [
    { fragment: DROP_SHADOW, uniforms },
    ...kawasePasses(kernels, shadow.pixelSize, false),
  ]
  const padding = Math.max(Math.abs(x), Math.abs(y)) + blur * 2 + passCount * 4
  return { passes, padding }
}

const OVER_SHADOW =
  "glass: dropShadow can't draw the node over its shadow yet (a pass reads only the pass before it, not the filter's input): set shadowOnly to true and draw the node again above it"

/**
 * pixi-filters' drop shadow fragment: the node's alpha read `uOffset`
 * back, in `uColor` (its `sample` is `color` here: GLSL ES 3.00 reserves the word). The offset is y down, as the scene; the filter's
 * texture rows run bottom up (Pixi's run top down): hence the -1.
 */
const DROP_SHADOW = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform float uAlpha;
uniform vec3 uColor;
uniform vec2 uOffset;
uniform vec4 uInputSize;
void main(void) {
  vec4 color = texture(uTexture, vTextureCoord - uOffset * vec2(1.0, -1.0) * uInputSize.zw);
  color.rgb = uColor.rgb * color.a;
  color *= uAlpha;
  finalColor = color;
}`
