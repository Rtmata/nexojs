import type { Filter, FilterPass, FilterPlan } from '../line/nodes'
import { filterBase, type FilterOptions } from './filter'
import { shown } from './point'

/** A Gaussian blur, as Pixi's `BlurFilter`: change any field whenever you like. */
export interface BlurFilter extends Filter {
  /** How far it spreads, in the filter's pixels, both ways: 8 by default. */
  strength: number
  /** The horizontal strength; `null` takes `strength`. */
  strengthX: number | null
  /** The vertical strength; `null` takes `strength`. */
  strengthY: number | null
  /** Passes each way: more is smoother and slower. 4 by default. */
  quality: number
  /** Texels read per pass: 5, 7, 9, 11, 13 or 15. 5 by default. */
  kernelSize: number
  /** No padding: the edge pixels are repeated instead of spreading past the node. */
  repeatEdgePixels: boolean
}

export interface BlurOptions extends FilterOptions {
  readonly strength?: number
  readonly strengthX?: number | null
  readonly strengthY?: number | null
  readonly quality?: number
  readonly kernelSize?: number
  readonly repeatEdgePixels?: boolean
}

/**
 * The node blurred, as Pixi's `BlurFilter` (its defaults, its shaders):
 * `quality` passes across, then `quality` down, each half the last.
 *
 *   const soft = blur({ strength: 4 })
 *   cabinet.filters = [soft]
 *   soft.strength = 12 // the next draw is softer
 */
export function blur(options: BlurOptions = {}): BlurFilter {
  const { strength = 8, strengthX = null, strengthY = null, ...rest } = options
  const { quality = 4, kernelSize = 5, repeatEdgePixels = false } = rest
  const fields = { strength, strengthX, strengthY, quality, kernelSize }
  return { ...filterBase(settingsOf(rest)), ...fields, repeatEdgePixels, make }
}

/** The options any filter takes, without the blur's own. */
function settingsOf(options: BlurOptions): FilterOptions {
  const { quality: _q, kernelSize: _k, repeatEdgePixels: _r, ...rest } = options
  return rest
}

/** Across, then down; the padding is twice the larger strength (none when the edge repeats), as Pixi's. */
function make(soft: BlurFilter): FilterPlan {
  const x = soft.strengthX ?? soft.strength
  const y = soft.strengthY ?? soft.strength
  const passes = blurPasses([x, y], soft.quality, soft.kernelSize, 'blur')
  const padding = soft.repeatEdgePixels
    ? 0
    : Math.max(Math.abs(x), Math.abs(y)) * 2
  return { passes, padding }
}

/**
 * The blur's passes, across then down, for `[x, y]` strengths: `bloom`
 * and `backdropBlur` blur with them too, and `owner` names the filter
 * in what throws. A `quality` that isn't a finite number would make no
 * passes, and no blur: it throws.
 *
 *   blurPasses([8, 8], 4, 5, 'blur') // 8 passes, 4 each way
 */
export function blurPasses(
  [x, y]: readonly [number, number],
  quality: number,
  kernelSize: number,
  owner: string,
): FilterPass[] {
  if (!Number.isFinite(quality))
    throw new Error(
      `glass: ${owner}'s quality is ${shown(quality)}; write a number of passes, 1 or more`,
    )
  return [
    ...direction(x, quality, kernelSize, owner, true),
    ...direction(y, quality, kernelSize, owner, false),
  ]
}

/**
 * One direction's passes, none at strength 0. Gaussian blurs add up by
 * their variances, so with each pass half the last the first is
 * `strength / √(1 + ½² + ¼² …)` and together they spread `strength`.
 */
function direction(
  strength: number,
  quality: number,
  kernelSize: number,
  owner: string,
  horizontal: boolean,
) {
  if (strength === 0) return []
  const count = Math.max(1, Math.ceil(quality))
  const factors = Array.from({ length: count }, (_, i) => 0.5 ** i)
  const first = strength / Math.hypot(...factors)
  const shaders = shadersOf(kernelSize, owner, horizontal)
  return factors.map((f): FilterPass => ({
    ...shaders,
    uniforms: { uStrength: first * f },
  }))
}

/** One direction's shaders: every pass that way shares them, only `uStrength` differs. */
function shadersOf(kernelSize: number, owner: string, horizontal: boolean) {
  const vertex = blurVertex(kernelSize, horizontal)
  return { vertex, fragment: blurFragment(kernelSize, owner) }
}

/** Pixi's weights for each kernel size: the middle and one side (the other mirrors it). */
const GAUSSIAN_VALUES: Readonly<Record<number, readonly number[]>> = {
  5: [0.153388, 0.221461, 0.250301],
  7: [0.071303, 0.131514, 0.189879, 0.214607],
  9: [0.028532, 0.067234, 0.124009, 0.179044, 0.20236],
  11: [0.0093, 0.028002, 0.065984, 0.121703, 0.175713, 0.198596],
  13: [0.002406, 0.009255, 0.027867, 0.065666, 0.121117, 0.174868, 0.197641],
  15: [
    0.000489, 0.002403, 0.009246, 0.02784, 0.065602, 0.120999, 0.174697,
    0.197448,
  ],
}

/** Pixi's blur vertex: the neighbours' coordinates worked out once per corner, not per pixel. */
function blurVertex(kernelSize: number, horizontal: boolean): string {
  const half = Math.ceil(kernelSize / 2)
  const step = (i: number) => `${i - (half - 1)}.0 * pixelStrength`
  const offset = (i: number) =>
    horizontal ? `vec2(${step(i)}, 0.0)` : `vec2(0.0, ${step(i)})`
  const coords = Array.from(
    { length: kernelSize },
    (_, i) => `  vBlurTexCoords[${i}] = textureCoord + ${offset(i)};`,
  )
  return BLUR_VERTEX(kernelSize, horizontal ? 'z' : 'w', coords.join('\n'))
}

const BLUR_VERTEX = (
  size: number,
  axis: string,
  coords: string,
) => `in vec2 aPosition;
uniform float uStrength;
uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uOutputTexture;
out vec2 vBlurTexCoords[${size}];
void main() {
  vec2 position = aPosition * uOutputFrame.zw + uOutputFrame.xy;
  position.x = position.x * (2.0 / uOutputTexture.x) - 1.0;
  position.y = position.y * (2.0 * uOutputTexture.z / uOutputTexture.y) - uOutputTexture.z;
  gl_Position = vec4(position, 0.0, 1.0);
  float pixelStrength = uInputSize.${axis} * uStrength;
  vec2 textureCoord = aPosition * (uOutputFrame.zw * uInputSize.zw);
${coords}
}`

/** Pixi's blur fragment: the neighbours weighted, each read no further than the input's edge. */
function blurFragment(kernelSize: number, owner: string): string {
  const weights = weightsOf(kernelSize, owner)
  const weight = (i: number) => weights[Math.min(i, kernelSize - i - 1)]
  const terms = Array.from(
    { length: kernelSize },
    (_, i) =>
      `texture(uTexture, clamp(vBlurTexCoords[${i}], uInputClamp.xy, uInputClamp.zw)) * ${weight(i)}`,
  )
  return BLUR_FRAGMENT(kernelSize, terms.join('\n    + '))
}

function weightsOf(kernelSize: number, owner: string): readonly number[] {
  const weights = GAUSSIAN_VALUES[kernelSize]
  if (weights) return weights
  throw new Error(
    `glass: ${owner}'s kernelSize is 5, 7, 9, 11, 13 or 15, not ${kernelSize}`,
  )
}

const BLUR_FRAGMENT = (
  size: number,
  sum: string,
) => `in vec2 vBlurTexCoords[${size}];
uniform sampler2D uTexture;
uniform vec4 uInputClamp;
out vec4 finalColor;
void main() {
  finalColor = ${sum};
}`
