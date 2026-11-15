import type { Filter, FilterPass, FilterPlan } from '../line/nodes'
import { filterBase, type FilterOptions } from './filter'
import { pointOf } from './point'

/** A miniature's blur, sharp along a line, as pixi-filters' `TiltShiftFilter`: change any field whenever you like. */
export interface TiltShiftFilter extends Filter {
  /** How strong the blur is, in the filter's pixels: 100 by default. */
  blur: number
  /** How far from the line the blur reaches full strength, in the filter's pixels: 600 by default. */
  gradientBlur: number
  /** Where the sharp line starts, `[x, y]` in the filter's pixels from the top-left: `[0, 300]` by default. */
  start: [number, number]
  /** Where the sharp line ends: `[800, 300]` by default. */
  end: [number, number]
}

export interface TiltShiftOptions extends FilterOptions {
  readonly blur?: number
  readonly gradientBlur?: number
  readonly start?: readonly [number, number]
  readonly end?: readonly [number, number]
}

/**
 * The node sharp along the line from `start` to `end` and blurred more
 * the farther a pixel is from it, as pixi-filters' `TiltShiftFilter`
 * (its defaults, its shader): a scene that looks like a miniature. The
 * line's default runs across the middle of Pixi's default 800 × 600
 * screen.
 *
 *   const model = tiltShift({ start: [0, 120], end: [320, 120], blur: 30 })
 *   town.filters = [model]
 */
export function tiltShift(options: TiltShiftOptions = {}): TiltShiftFilter {
  const {
    blur = 100,
    gradientBlur = 600,
    start = [0, 300],
    end = [800, 300],
    ...settings
  } = options
  const line = {
    start: pointOf(start, "tiltShift's start"),
    end: pointOf(end, "tiltShift's end"),
  }
  return { ...filterBase(settings), blur, gradientBlur, ...line, make }
}

/**
 * Two passes, as Pixi's: along the line, then across it. Each blurs
 * along `uDelta`, the line's direction (or the normal to it) as one
 * pixel's step, as Pixi's `updateDelta` works it out. No padding.
 */
function make(model: TiltShiftFilter): FilterPlan {
  const start = pointOf(model.start, "tiltShift's start")
  const end = pointOf(model.end, "tiltShift's end")
  const [dx, dy] = [end[0] - start[0], end[1] - start[1]]
  const d = Math.hypot(dx, dy)
  const pass = (delta: [number, number]): FilterPass => ({
    fragment: TILT_SHIFT,
    uniforms: {
      uBlur: [model.blur, model.gradientBlur],
      uStart: start,
      uEnd: end,
      uDelta: delta,
    },
  })
  const along = pass([dx / d, dy / d])
  const across = pass([-dy / d, dx / d])
  return { passes: [along, across], padding: 0 }
}

/**
 * pixi-filters' tilt shift fragment. The filter's texture rows run
 * bottom up (Pixi's run top down), so the shader works in Pixi's
 * coordinates, `flipY`, and turns each read back: `start` and `end`
 * are measured from the top.
 */
const TILT_SHIFT = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform vec2 uBlur;
uniform vec2 uStart;
uniform vec2 uEnd;
uniform vec2 uDelta;
uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
vec2 flipY(vec2 coord) {
  return vec2(coord.x, uOutputFrame.w * uInputSize.w - coord.y);
}
float random(vec3 scale, float seed) {
  return fract(sin(dot(gl_FragCoord.xyz + seed, scale)) * 43758.5453 + seed);
}
void main(void) {
  vec4 color = vec4(0.0);
  float total = 0.0;
  float blur = uBlur[0];
  float gradientBlur = uBlur[1];
  vec2 uv = flipY(vTextureCoord);
  float offset = random(vec3(12.9898, 78.233, 151.7182), 0.0);
  vec2 normal = normalize(vec2(uStart.y - uEnd.y, uEnd.x - uStart.x));
  float radius = smoothstep(0.0, 1.0, abs(dot(uv * uInputSize.xy - uStart, normal)) / gradientBlur) * blur;
  for (float t = -30.0; t <= 30.0; t++) {
    float percent = (t + offset - 0.5) / 30.0;
    float weight = 1.0 - abs(percent);
    vec4 sampled = texture(uTexture, flipY(uv + uDelta / uInputSize.xy * percent * radius));
    sampled.rgb *= sampled.a;
    color += sampled * weight;
    total += weight;
  }
  color /= total;
  color.rgb /= color.a + 0.00001;
  finalColor = color;
}`
