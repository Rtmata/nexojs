import type { Filter, FilterPlan } from '../line/nodes'
import { filterBase, type FilterOptions } from './filter'

/** Smooth noise over the node, as pixi-filters' `SimplexNoiseFilter`: change any field whenever you like. */
export interface SimplexNoiseFilter extends Filter {
  /** How much light the noise lets through, 0 to 1: 0.5 by default; 1 lets it all. */
  strength: number
  /** How many noise blobs across the texture: 10 by default; more is finer. */
  noiseScale: number
  /** Where the noise is read across: change it to slide the noise. 0 by default. */
  offsetX: number
  /** Where the noise is read down: 0 by default. */
  offsetY: number
  /** The noise's third dimension: change it to make the noise evolve. 0 by default. */
  offsetZ: number
  /** Above 0, the noise cut hard at this level into black and see-through: -1 (smooth) by default. */
  step: number
}

export interface SimplexNoiseOptions extends FilterOptions {
  readonly strength?: number
  readonly noiseScale?: number
  readonly offsetX?: number
  readonly offsetY?: number
  readonly offsetZ?: number
  readonly step?: number
}

/**
 * The node multiplied by smooth simplex noise, as pixi-filters'
 * `SimplexNoiseFilter` (its defaults, its shader): smoke, clouds, or with
 * `step` a dissolve.
 *
 *   const smoke = simplexNoise({ noiseScale: 4 })
 *   sky.filters = [smoke]
 *   ticker(({ dt }) => {
 *     smoke.offsetZ += dt / 4000 // the smoke churns
 *     draw(renderer, stage)
 *   }, { signal })
 */
export function simplexNoise(
  options: SimplexNoiseOptions = {},
): SimplexNoiseFilter {
  const {
    strength = 0.5,
    noiseScale = 10,
    offsetX = 0,
    offsetY = 0,
    offsetZ = 0,
    step = -1,
    ...settings
  } = options
  const offsets = { offsetX, offsetY, offsetZ }
  const fields = { strength, noiseScale, ...offsets, step }
  return { ...filterBase(settings), ...fields, make }
}

/** One pass; no padding, as Pixi's. */
function make(smoke: SimplexNoiseFilter): FilterPlan {
  const uniforms = {
    uStrength: smoke.strength,
    uNoiseScale: smoke.noiseScale,
    uOffsetX: smoke.offsetX,
    uOffsetY: smoke.offsetY,
    uOffsetZ: smoke.offsetZ,
    uStep: smoke.step,
  }
  return { passes: [{ fragment: SIMPLEX_NOISE, uniforms }], padding: 0 }
}

/**
 * pixi-filters' simplex noise fragment (its noise from
 * shadertoy.com/view/4sc3z2). The filter's texture rows run bottom up
 * (Pixi's run top down), so the noise is read at Pixi's coordinates,
 * `flipY`: the same pattern, the same way up.
 */
const SIMPLEX_NOISE = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform float uStrength;
uniform float uNoiseScale;
uniform float uOffsetX;
uniform float uOffsetY;
uniform float uOffsetZ;
uniform float uStep;
uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
vec2 flipY(vec2 coord) {
  return vec2(coord.x, uOutputFrame.w * uInputSize.w - coord.y);
}
const vec3 MOD3 = vec3(.1031, .11369, .13787);
vec3 hash33(vec3 p3) {
  p3 = fract(p3 * MOD3);
  p3 += dot(p3, p3.yxz + 19.19);
  return -1.0 + 2.0 * fract(vec3((p3.x + p3.y) * p3.z, (p3.x + p3.z) * p3.y, (p3.y + p3.z) * p3.x));
}
float simplex_noise(vec3 p) {
  const float K1 = 0.333333333;
  const float K2 = 0.166666667;
  vec3 i = floor(p + (p.x + p.y + p.z) * K1);
  vec3 d0 = p - (i - (i.x + i.y + i.z) * K2);
  vec3 e = step(vec3(0.0), d0 - d0.yzx);
  vec3 i1 = e * (1.0 - e.zxy);
  vec3 i2 = 1.0 - e.zxy * (1.0 - e);
  vec3 d1 = d0 - (i1 - 1.0 * K2);
  vec3 d2 = d0 - (i2 - 2.0 * K2);
  vec3 d3 = d0 - (1.0 - 3.0 * K2);
  vec4 h = max(0.6 - vec4(dot(d0, d0), dot(d1, d1), dot(d2, d2), dot(d3, d3)), 0.0);
  vec4 n = h * h * h * h * vec4(dot(d0, hash33(i)), dot(d1, hash33(i + i1)), dot(d2, hash33(i + i2)), dot(d3, hash33(i + 1.0)));
  return dot(vec4(31.316), n);
}
void main(void) {
  vec2 uv = flipY(vTextureCoord);
  float noise = simplex_noise(vec3(uv * uNoiseScale + vec2(uOffsetX, uOffsetY), uOffsetZ)) * 0.5 + 0.5;
  noise += 2.0 * uStrength - 1.0;
  noise = clamp(noise, 0.0, 1.0);
  if (uStep > 0.0) {
    noise = 1.0 - step(noise, uStep);
  }
  finalColor = texture(uTexture, vTextureCoord) * noise;
}`
