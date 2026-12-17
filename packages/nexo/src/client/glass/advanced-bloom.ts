import type { Filter, FilterPlan } from '../line/nodes'
import { filterBase, type FilterOptions } from './filter'
import { kawasePasses, kernelsFor } from './kawase-blur'
import { pairOf } from './point'

/** A bloom from the bright parts only, as pixi-filters' `AdvancedBloomFilter`: change any field whenever you like. */
export interface AdvancedBloomFilter extends Filter {
  /** How bright a colour must be to bloom, 0 to 1: 0.5 by default. */
  threshold: number
  /** How strong the bloom is: 1 by default. */
  bloomScale: number
  /** The node's own brightness under the bloom: lower is subtler, higher blown out. 1 by default. */
  brightness: number
  /** How far the bloom's blur spreads (a Kawase blur's `strength`): 8 by default. */
  blur: number
  /** The blur's passes: 4 by default. */
  quality: number
  /** The blur's kernels, one pass each; `null` (the default) works them out from `blur` and `quality`. `kernels` wins while it isn't null; set it back to null to use blur and quality. */
  kernels: number[] | null
  /** The blur's `pixelSize`, `[x, y]` (a number is both): `[1, 1]` by default. */
  pixelSize: number | [number, number]
}

export interface AdvancedBloomOptions extends FilterOptions {
  readonly threshold?: number
  readonly bloomScale?: number
  readonly brightness?: number
  readonly blur?: number
  readonly quality?: number
  readonly kernels?: readonly number[] | null
  readonly pixelSize?: number | readonly [number, number]
}

/**
 * A bloom from what is brighter than `threshold`, as pixi-filters'
 * `AdvancedBloomFilter` (its defaults, its shaders): the bright parts
 * kept, blurred with `kawaseBlur`'s passes, and added to the node. Dark
 * parts get no glow of their own.
 *
 *   const neon = advancedBloom({ threshold: 0.7, bloomScale: 1.5 })
 *   sign.filters = [neon]
 *   neon.brightness = 0.8 // subtler on the next draw
 */
export function advancedBloom(
  options: AdvancedBloomOptions = {},
): AdvancedBloomFilter {
  const { threshold = 0.5, bloomScale = 1, brightness = 1, ...rest } = options
  const { blur = 8, quality = 4, kernels = null, ...more } = rest
  const { pixelSize = 1, ...settings } = more
  const light = { threshold, bloomScale, brightness }
  const blurring = { blur, quality, kernels: kernels && [...kernels] }
  const size = pairOf(pixelSize, "advancedBloom's pixelSize")
  return {
    ...filterBase(settings),
    ...light,
    ...blurring,
    pixelSize: size,
    make,
  }
}

/**
 * The bright parts, their blur, then both added: pixi-filters gives its
 * last pass the input as `uTexture` and the blur as `uMapTexture`; here
 * the last pass reads the blur as `uTexture` and the input as
 * `uFilterInput`. No padding, as pixi-filters'.
 */
function make(neon: AdvancedBloomFilter): FilterPlan {
  const kernels = kernelsFor(neon, neon.blur, 'advancedBloom')
  const bright = { uThreshold: neon.threshold }
  const mix = { uBloomScale: neon.bloomScale, uBrightness: neon.brightness }
  const pixelSize = pairOf(neon.pixelSize, "advancedBloom's pixelSize")
  const clamp = false // reads past the node's edge, as pixi-filters'
  const passes = [
    { fragment: EXTRACT_BRIGHTNESS, uniforms: bright },
    ...kawasePasses(kernels, pixelSize, clamp),
    { fragment: ADVANCED_BLOOM, uniforms: mix },
  ]
  return { passes, padding: 0 }
}

/** pixi-filters' brightness extract: a colour kept when the middle of its lightest and darkest channels is above the threshold. */
const EXTRACT_BRIGHTNESS = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform float uThreshold;
void main() {
  vec4 color = texture(uTexture, vTextureCoord);
  float _max = max(max(color.r, color.g), color.b);
  float _min = min(min(color.r, color.g), color.b);
  float brightness = (_max + _min) * 0.5;
  if (brightness > uThreshold) {
    finalColor = color;
  } else {
    finalColor = vec4(0.0, 0.0, 0.0, 0.0);
  }
}`

/** pixi-filters' combine: the node at `uBrightness`, the bloom's colour added at `uBloomScale` (its alpha not). */
const ADVANCED_BLOOM = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform sampler2D uFilterInput;
uniform float uBloomScale;
uniform float uBrightness;
void main() {
  vec4 color = texture(uFilterInput, vTextureCoord);
  color.rgb *= uBrightness;
  vec4 bloomColor = vec4(texture(uTexture, vTextureCoord).rgb, 0.0);
  bloomColor.rgb *= uBloomScale;
  finalColor = color + bloomColor;
}`
