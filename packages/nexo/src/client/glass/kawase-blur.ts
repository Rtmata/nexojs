import type { Filter, FilterPass, FilterPlan } from '../line/nodes'
import { filterBase, type FilterOptions } from './filter'
import { pairOf, shown } from './point'

/** A fast blur, as pixi-filters' `KawaseBlurFilter`: change any field whenever you like. */
export interface KawaseBlurFilter extends Filter {
  /** How far it spreads, in scene pixels: 4 by default. */
  strength: number
  /** Passes: more is smoother and slower. 3 by default; rounded, at least 1. */
  quality: number
  /** Each pass's reach, in scene pixels, one pass each; `null` (the default) works them out from `strength` and `quality`. `kernels` wins while it isn't null; set it back to null to use strength and quality. */
  kernels: number[] | null
  /** How far apart, `[x, y]` in scene pixels (a number is both), the samples are read: `[1, 1]` by default. */
  pixelSize: number | [number, number]
  /** Reads no further than the node's own edge, so nothing fades in from outside: false by default. */
  clamp: boolean
}

export interface KawaseBlurOptions extends FilterOptions {
  readonly strength?: number
  readonly quality?: number
  readonly kernels?: readonly number[] | null
  readonly pixelSize?: number | readonly [number, number]
  readonly clamp?: boolean
}

/**
 * The node blurred, as pixi-filters' `KawaseBlurFilter` (its defaults,
 * its shaders): each pass averages four samples diagonally around each
 * pixel, a little nearer each time. Cheaper than `blur` for the same
 * spread.
 *
 *   const soft = kawaseBlur({ strength: 8 })
 *   cabinet.filters = [soft]
 *   soft.quality = 5 // smoother on the next draw
 */
export function kawaseBlur(options: KawaseBlurOptions = {}): KawaseBlurFilter {
  const { strength = 4, quality = 3, kernels = null, ...rest } = options
  const { pixelSize = 1, clamp = false, ...settings } = rest
  const fields = { strength, quality, kernels: kernels && [...kernels] }
  const size = pairOf(pixelSize, "kawaseBlur's pixelSize")
  return { ...filterBase(settings), ...fields, pixelSize: size, clamp, make }
}

/**
 * One pass per kernel; the padding is every pass's reach added up, each
 * read `pixelSize` apart (pixi-filters leaves `pixelSize` out, and cuts
 * the blur at the node's edge).
 */
function make(soft: KawaseBlurFilter): FilterPlan {
  const kernels = kernelsFor(soft, soft.strength, 'kawaseBlur')
  const pixelSize = pairOf(soft.pixelSize, "kawaseBlur's pixelSize")
  const padding = kawaseReach(kernels, pixelSize)
  return { passes: kawasePasses(kernels, pixelSize, soft.clamp), padding }
}

/**
 * How far the passes for `kernels` reach past a pixel at most, added up,
 * in whole scene pixels: each reads |kernel + 0.5| × `pixelSize` away
 * (both ways), and a read between two pixels blends in the farther one,
 * so each is rounded up (a read on a whole pixel reaches that pixel
 * only). The drop shadow pads by it too.
 *
 * shortcut: counted in scene pixels; a filter run at a resolution below
 * 1 reads in larger texels, so a pass can reach up to one texel more
 * (under 1/255 of alpha, per the review). Count in texels if a case
 * ever shows the edge.
 */
export function kawaseReach(
  kernels: readonly number[],
  pixelSize: readonly [number, number],
): number {
  const step = Math.max(...pixelSize.map(Math.abs))
  return kernels.reduce(
    (sum, k) => sum + Math.ceil(Math.abs(k + 0.5) * step),
    0,
  )
}

/**
 * The kernels a filter draws: its `kernels` while they aren't null, or
 * pixi-filters' from `strength` and its `quality`. An empty list throws,
 * naming `owner`: there would be no passes, and no blur; so does one
 * with a kernel that isn't finite: the padding would be NaN. kawaseBlur,
 * advancedBloom and dropShadow take theirs here.
 *
 *   kernelsFor(soft, soft.strength, 'kawaseBlur') // [4, 2.666…, 1.333…]
 */
export function kernelsFor(
  blurring: {
    readonly kernels: readonly number[] | null
    readonly quality: number
  },
  strength: number,
  owner: string,
): readonly number[] {
  if (blurring.kernels?.length === 0)
    throw new Error(
      `glass: ${owner}'s kernels is []; write one kernel or more, or null`,
    )
  if (blurring.kernels?.some((kernel) => !Number.isFinite(kernel)))
    throw new Error(
      `glass: ${owner}'s kernels is ${shown(blurring.kernels)}; write finite numbers, or null`,
    )
  return blurring.kernels ?? kernelsOf(strength, blurring.quality, owner)
}

/**
 * pixi-filters' kernels: `strength` first, each next one `strength /
 * quality` nearer; one kernel of 0 when the strength is 0. `owner` names
 * the filter in what throws. A `quality` that isn't finite would make no
 * kernels, and no blur. A strength that isn't finite would make the
 * padding NaN, and the node wouldn't draw. Both throw.
 *
 *   kernelsOf(4, 3, 'kawaseBlur') // [4, 2.666…, 1.333…]
 */
export function kernelsOf(
  strength: number,
  quality: number,
  owner: string,
): number[] {
  if (!Number.isFinite(quality))
    throw new Error(
      `glass: ${owner}'s quality is ${shown(quality)}; write a number of passes, 1 or more`,
    )
  if (!Number.isFinite(strength))
    throw new Error(
      `glass: ${owner}'s blur strength is ${shown(strength)}; write a number of scene pixels`,
    )
  const count = Math.max(1, Math.round(quality))
  if (strength <= 0) return [strength]
  const step = strength / count
  return Array.from({ length: count }, (_, i) => strength - i * step)
}

/**
 * The passes for `kernels`, each reading half a pixel past its kernel:
 * the drop shadow blurs its shadow with them too. pixi-filters works the
 * offset out per draw from the input's size; here the pass gets it in
 * pixels and the shader turns it with `uInputSize`, the same size.
 */
export function kawasePasses(
  kernels: readonly number[],
  pixelSize: readonly [number, number],
  clamp: boolean,
): FilterPass[] {
  const fragment = clamp ? KAWASE_CLAMP : KAWASE
  return kernels.map((k) => ({
    fragment,
    uniforms: { uOffset: [(k + 0.5) * pixelSize[0], (k + 0.5) * pixelSize[1]] },
  }))
}

/** pixi-filters' Kawase fragment: four diagonal samples averaged (it reads the same either way up). */
const KAWASE = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform vec2 uOffset;
uniform vec4 uInputSize;
void main(void) {
  vec2 offset = uOffset * uInputSize.zw;
  vec4 color = vec4(0.0);
  color += texture(uTexture, vec2(vTextureCoord.x - offset.x, vTextureCoord.y + offset.y));
  color += texture(uTexture, vec2(vTextureCoord.x + offset.x, vTextureCoord.y + offset.y));
  color += texture(uTexture, vec2(vTextureCoord.x + offset.x, vTextureCoord.y - offset.y));
  color += texture(uTexture, vec2(vTextureCoord.x - offset.x, vTextureCoord.y - offset.y));
  finalColor = color * 0.25;
}`

/** The same, each sample read no further than the input's edge. */
const KAWASE_CLAMP = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform vec2 uOffset;
uniform vec4 uInputSize;
uniform vec4 uInputClamp;
void main(void) {
  vec2 offset = uOffset * uInputSize.zw;
  vec4 color = vec4(0.0);
  color += texture(uTexture, clamp(vec2(vTextureCoord.x - offset.x, vTextureCoord.y + offset.y), uInputClamp.xy, uInputClamp.zw));
  color += texture(uTexture, clamp(vec2(vTextureCoord.x + offset.x, vTextureCoord.y + offset.y), uInputClamp.xy, uInputClamp.zw));
  color += texture(uTexture, clamp(vec2(vTextureCoord.x + offset.x, vTextureCoord.y - offset.y), uInputClamp.xy, uInputClamp.zw));
  color += texture(uTexture, clamp(vec2(vTextureCoord.x - offset.x, vTextureCoord.y - offset.y), uInputClamp.xy, uInputClamp.zw));
  finalColor = color * 0.25;
}`
