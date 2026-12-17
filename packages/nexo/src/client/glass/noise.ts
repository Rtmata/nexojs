import type { Filter, FilterPlan } from '../line/nodes'
import { filterBase, type FilterOptions } from './filter'

/** Random grain over the colours, as Pixi's `NoiseFilter`. */
export interface NoiseFilter extends Filter {
  /** How strong the grain is, 0 to 1: 0.5 by default (Pixi's `noise`). */
  amount: number
  /** Which grain: the same seed gives the same pattern. */
  seed: number
}

export interface NoiseOptions extends FilterOptions {
  readonly amount?: number
  readonly seed?: number
}

/**
 * Grain over the node, as Pixi's `NoiseFilter`: each pixel lighter or
 * darker by up to half of `amount`. The seed is random unless given.
 *
 *   const grain = noise({ amount: 0.2 })
 *   screen.filters = [grain]
 *   grain.seed = Math.random() // new grain, every frame if you like
 */
export function noise(options: NoiseOptions = {}): NoiseFilter {
  const { amount = 0.5, seed = Math.random(), ...rest } = options
  return { ...filterBase(rest), amount, seed, make }
}

function make(grain: NoiseFilter): FilterPlan {
  const uniforms = { uNoise: grain.amount, uSeed: grain.seed }
  return { passes: [{ fragment: NOISE, uniforms }], padding: 0 }
}

/**
 * Pixi's noise fragment: the same shift on red, green and blue, on
 * colours un-premultiplied. The seed is added to where the grain is
 * read, as `crt`'s (Pixi's multiplies, so seed 0 gave one even
 * darkening and no grain).
 */
const NOISE = `in vec2 vTextureCoord;
uniform float uNoise;
uniform float uSeed;
uniform sampler2D uTexture;
uniform vec4 uGlobalFrame;
uniform vec4 uInputPixel;
out vec4 finalColor;
float rand(vec2 co) {
  return fract(sin(dot(co.xy, vec2(12.9898, 78.233))) * 43758.5453);
}
void main() {
  vec4 color = texture(uTexture, vTextureCoord);
  vec2 at = uGlobalFrame.xy + floor(vTextureCoord * uInputPixel.xy) + 0.5; // the whole target's pixel: the grain stays still while the node moves
  float diff = (rand(at + uSeed) - 0.5) * uNoise;
  if (color.a > 0.0) color.rgb /= color.a;
  color.rgb += diff;
  color.rgb *= color.a;
  finalColor = color;
}`
