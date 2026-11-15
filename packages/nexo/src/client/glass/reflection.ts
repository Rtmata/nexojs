import type { Filter, FilterPlan } from '../line/nodes'
import { filterBase, type FilterOptions } from './filter'
import { pointOf } from './point'

/** A reflection in water, as pixi-filters' `ReflectionFilter`: change any field whenever you like. */
export interface ReflectionFilter extends Filter {
  /** The top part mirrored into the bottom; false draws only the waves. True by default. */
  mirror: boolean
  /** Where the water starts, 0 (top) to 1 (bottom) of the filtered area: 0.5 by default. */
  boundary: number
  /** How far the waves sway, `[at the boundary, at the bottom]`, in the filter's pixels: `[0, 20]` by default. */
  amplitude: [number, number]
  /** How long the waves are, `[at the boundary, at the bottom]`, in the filter's pixels: `[30, 100]` by default. */
  waveLength: [number, number]
  /** How opaque the water is, `[at the boundary, at the bottom]`: `[1, 1]` by default. */
  alpha: [number, number]
  /** Where the waves are in their sway: advance it to move them. 0 by default. */
  time: number
}

export interface ReflectionOptions extends FilterOptions {
  readonly mirror?: boolean
  readonly boundary?: number
  readonly amplitude?: readonly [number, number]
  readonly waveLength?: readonly [number, number]
  readonly alpha?: readonly [number, number]
  readonly time?: number
}

/**
 * The node's top reflected below `boundary` as in water, as
 * pixi-filters' `ReflectionFilter` (its defaults, its shader): each of
 * `amplitude`, `waveLength` and `alpha` goes from its first value at the
 * boundary to its second at the bottom. Nothing moves by itself: advance
 * `time` in your ticker.
 *
 *   const lake = reflection({ boundary: 0.6 })
 *   scenery.filters = [lake]
 *   ticker(({ dt }) => {
 *     lake.time += dt / 1000 // the waves sway
 *     draw(renderer, stage)
 *   }, { signal })
 */
export function reflection(options: ReflectionOptions = {}): ReflectionFilter {
  const {
    mirror = true,
    boundary = 0.5,
    amplitude = [0, 20],
    waveLength = [30, 100],
    alpha = [1, 1],
    time = 0,
    ...settings
  } = options
  const waves = {
    amplitude: pointOf(amplitude, "reflection's amplitude", FROM_TO),
    waveLength: pointOf(waveLength, "reflection's waveLength", FROM_TO),
  }
  const opacity = { alpha: pointOf(alpha, "reflection's alpha", FROM_TO) }
  const fields = { mirror, boundary, ...waves, ...opacity, time }
  return { ...filterBase(settings), ...fields, make }
}

/** How each of the pairs is written. */
const FROM_TO = '[at the boundary, at the bottom]'

/** One pass; no padding, as Pixi's. */
function make(lake: ReflectionFilter): FilterPlan {
  const uniforms = {
    uMirror: lake.mirror ? 1 : 0,
    uBoundary: lake.boundary,
    uAmplitude: pointOf(lake.amplitude, "reflection's amplitude", FROM_TO),
    uWavelength: pointOf(lake.waveLength, "reflection's waveLength", FROM_TO),
    uAlpha: pointOf(lake.alpha, "reflection's alpha", FROM_TO),
    uTime: lake.time,
  }
  return { passes: [{ fragment: REFLECTION, uniforms }], padding: 0 }
}

/**
 * pixi-filters' reflection fragment. Pixi fills `uDimensions` with the
 * input's frame size on every draw; here that is the area being
 * filtered, `uOutputFrame.zw`. The filter's texture rows run bottom up
 * (Pixi's run top down), so the shader works in Pixi's coordinates,
 * `flipY`, and turns its read back: the water is at the bottom.
 */
const REFLECTION = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform float uMirror;
uniform float uBoundary;
uniform vec2 uAmplitude;
uniform vec2 uWavelength;
uniform vec2 uAlpha;
uniform float uTime;
uniform vec4 uInputSize;
uniform vec4 uInputClamp;
uniform vec4 uOutputFrame;
vec2 flipY(vec2 coord) {
  return vec2(coord.x, uOutputFrame.w * uInputSize.w - coord.y);
}
void main(void) {
  vec2 uv = flipY(vTextureCoord);
  vec2 pixelCoord = uv * uInputSize.xy;
  vec2 coord = pixelCoord / uOutputFrame.zw;
  if (coord.y < uBoundary) {
    finalColor = texture(uTexture, vTextureCoord);
    return;
  }
  float k = (coord.y - uBoundary) / (1. - uBoundary + 0.0001);
  float areaY = uBoundary * uOutputFrame.w / uInputSize.y;
  float v = areaY + areaY - uv.y;
  float y = uMirror > 0.5 ? v : uv.y;
  float _amplitude = ((uAmplitude.y - uAmplitude.x) * k + uAmplitude.x) / uInputSize.x;
  float _waveLength = ((uWavelength.y - uWavelength.x) * k + uWavelength.x) / uInputSize.y;
  float _alpha = (uAlpha.y - uAlpha.x) * k + uAlpha.x;
  float x = uv.x + cos(v * 6.28 / _waveLength - uTime) * _amplitude;
  x = clamp(x, uInputClamp.x, uInputClamp.z);
  vec4 color = texture(uTexture, flipY(vec2(x, y)));
  finalColor = color * _alpha;
}`
