import type { ColorSource, Filter, FilterPlan } from '../line/nodes'
import { FILTER_POSITION } from '../shaders/filter-position'
import { rgb } from '../color/css'
import { filterBase, type FilterOptions } from './filter'
import { shown } from './point'

/** One colour of a gradient, as pixi-filters' `ColorStop`: where it is (0 to 1), which colour, how opaque. */
export interface ColorStop {
  readonly offset: number
  readonly color: ColorSource
  readonly alpha: number
}

/** A gradient over the picture, as pixi-filters' `ColorGradientFilter`: change any field whenever you like. */
export interface ColorGradientFilter extends Filter {
  /** `linear`, `radial` (out from the middle) or `conic` (around it): `linear` by default. */
  type: GradientType
  /** Two to 32 colours, in any order (they are drawn by `offset`): red to blue by default. */
  stops: ColorStop[]
  /** The gradient's angle in radians, turned as CSS's (`linear`, `conic`): π / 2 (90°) by default, left to right. pixi-filters takes degrees: wrap a ported number in `radians()`. */
  angle: number
  /** How much of the gradient shows, 0 to 1: 1 by default. */
  alpha: number
  /** At most this many flat bands of colour; 0 (the default) is a smooth gradient. */
  maxColors: number
  /** The gradient replaces the picture instead of lying over it: false by default. */
  replace: boolean
}

export interface ColorGradientOptions extends FilterOptions {
  readonly type?: GradientType
  readonly stops?: readonly ColorStop[]
  readonly angle?: number
  readonly alpha?: number
  readonly maxColors?: number
  readonly replace?: boolean
}

/**
 * A colour gradient over the node, as pixi-filters'
 * `ColorGradientFilter` (its defaults, its shaders): laid over the
 * picture by the stops' alpha, within the picture's own alpha, or in
 * its place with `replace`. Fewer than 2 stops or more than 32 throw.
 *
 *   const sunset = colorGradient({
 *     stops: [
 *       { offset: 0, color: 'orange', alpha: 1 },
 *       { offset: 1, color: 'purple', alpha: 0.5 },
 *     ],
 *     angle: radians(180),
 *   })
 *   sky.filters = [sunset]
 *   sunset.angle = radians(135) // the next draw turns it
 */
export function colorGradient(
  options: ColorGradientOptions = {},
): ColorGradientFilter {
  const {
    type = 'linear',
    stops = DEFAULT_STOPS,
    angle = Math.PI / 2,
    ...rest
  } = options
  const { alpha = 1, maxColors = 0, replace = false, ...settings } = rest
  sorted(stops) // fewer than 2 stops or more than 32 throw now, not on a draw
  typeIndex(type) // and so does a type it doesn't know
  const fields = { type, stops: [...stops], angle, alpha, maxColors, replace }
  return { ...filterBase(settings), ...fields, make }
}

const DEFAULT_STOPS: readonly ColorStop[] = [
  { offset: 0, color: 0xff0000, alpha: 1 },
  { offset: 1, color: 0x0000ff, alpha: 1 },
]

/**
 * One pass, no padding, as Pixi's. The stops are sorted by offset and
 * packed as its setter packs them; the rest of the 32 slots are zeros.
 * The angle is stored a quarter turn (π / 2) less, as Pixi's setter
 * stores it 90° less; the shader reads it in radians as it comes.
 */
function make(sunset: ColorGradientFilter): FilterPlan {
  const stops = sorted(sunset.stops)
  const empty = MAX_STOPS - stops.length
  const colors = stops.flatMap((stop) => rgb(stop.color, 'glass', 'alpha'))
  const offsets = stops.flatMap((stop) => [stop.offset, stop.alpha, 0, 0])
  const type = typeIndex(sunset.type)
  const uniforms = {
    uOptions: [
      type,
      sunset.angle - Math.PI / 2,
      sunset.alpha,
      sunset.replace ? 1 : 0,
    ],
    uCounts: [stops.length, sunset.maxColors],
    uColors: [...colors, ...Array<number>(empty * 3).fill(0)],
    uStops: [...offsets, ...Array<number>(empty * 4).fill(0)],
  }
  const pass = {
    vertex: GRADIENT_VERTEX,
    fragment: GRADIENT_FRAGMENT,
    uniforms,
  }
  return { passes: [pass], padding: 0 }
}

const TYPES = ['linear', 'radial', 'conic'] as const

/** How a gradient runs: along a line, out from the middle, or around it. */
type GradientType = (typeof TYPES)[number]

/** The type's number in the shader; one it doesn't know throws (it would draw a vertical gradient). */
function typeIndex(type: string): number {
  const index = (TYPES as readonly string[]).indexOf(type)
  if (index !== -1) return index
  throw new Error(
    `glass: colorGradient's type is ${shown(type)}; write 'linear', 'radial' or 'conic'`,
  )
}

const MAX_STOPS = 32

/** The stops by offset, as Pixi's setter sorts them; 2 to 32 of them, or it throws. */
function sorted(stops: readonly ColorStop[]): ColorStop[] {
  if (stops.length < 2 || stops.length > MAX_STOPS)
    throw new Error(
      `glass: colorGradient takes 2 to ${MAX_STOPS} stops, not ${stops.length}`,
    )
  return [...stops].sort((a, b) => a.offset - b.offset)
}

/**
 * pixi-filters' gradient vertex: Pixi's default, plus `vFilterCoord`, 0
 * to 1 over the filtered area, y down.
 */
const GRADIENT_VERTEX = `${FILTER_POSITION}
out vec2 vTextureCoord;
out vec2 vFilterCoord;
void main(void) {
  gl_Position = filterPosition();
  vTextureCoord = filterTextureCoord();
  vFilterCoord = vTextureCoord * uInputSize.xy / uOutputFrame.zw;
}`

/**
 * pixi-filters' gradient fragment. In bands, the band's middle is kept
 * between the first and last stops, and the segment starts at the first
 * stop, so every pixel has one (Pixi's can move the middle before the
 * first stop, where it finds no segment and mixes unset colours).
 */
const GRADIENT_FRAGMENT = `in vec2 vTextureCoord;
in vec2 vFilterCoord;
out vec4 finalColor;
const int TYPE_LINEAR = 0;
const int TYPE_RADIAL = 1;
const int TYPE_CONIC = 2;
const int MAX_STOPS = 32;
uniform sampler2D uTexture;
uniform vec4 uOptions;
uniform vec2 uCounts;
uniform vec3 uColors[MAX_STOPS];
uniform vec4 uStops[MAX_STOPS];
const float PI = 3.1415926538;
const float PI_2 = PI * 2.;
struct ColorStop {
  float offset;
  vec3 color;
  float alpha;
};
mat2 rotate2d(float angle) {
  return mat2(cos(angle), -sin(angle), sin(angle), cos(angle));
}
float projectLinearPosition(vec2 pos, float angle) {
  vec2 center = vec2(0.5);
  vec2 result = pos - center;
  result = rotate2d(angle) * result;
  result = result + center;
  return clamp(result.x, 0., 1.);
}
float projectRadialPosition(vec2 pos) {
  float r = distance(pos, vec2(0.5));
  return clamp(2. * r, 0., 1.);
}
float projectAnglePosition(vec2 pos, float angle) {
  vec2 center = pos - vec2(0.5);
  float polarAngle = atan(-center.y, center.x);
  return mod(polarAngle + angle, PI_2) / PI_2;
}
float projectPosition(vec2 pos, int type, float angle) {
  if (type == TYPE_LINEAR) {
    return projectLinearPosition(pos, angle);
  } else if (type == TYPE_RADIAL) {
    return projectRadialPosition(pos);
  } else if (type == TYPE_CONIC) {
    return projectAnglePosition(pos, angle);
  }
  return pos.y;
}
void main(void) {
  int uType = int(uOptions[0]);
  float uAngle = uOptions[1];
  float uAlpha = uOptions[2];
  float uReplace = uOptions[3];
  int uNumStops = int(uCounts[0]);
  float uMaxColors = uCounts[1];
  vec4 currentColor = texture(uTexture, vTextureCoord);
  if (0.0 == uAlpha) {
    finalColor = currentColor;
    return;
  }
  float y = projectPosition(vFilterCoord, int(uType), uAngle);
  float offsetMin = uStops[0][0];
  float offsetMax = 0.0;
  int numStops = int(uNumStops);
  for (int i = 0; i < MAX_STOPS; i++) {
    if (i == numStops - 1) {
      offsetMax = uStops[i][0];
    }
  }
  if (y < offsetMin || y > offsetMax) {
    finalColor = currentColor;
    return;
  }
  if (uMaxColors > 0.) {
    float stepSize = 1. / uMaxColors;
    float stepNumber = float(floor(y / stepSize));
    y = clamp(stepSize * (stepNumber + 0.5), offsetMin, offsetMax);
  }
  ColorStop from = ColorStop(uStops[0][0], uColors[0], uStops[0][1]);
  ColorStop to = ColorStop(uStops[1][0], uColors[1], uStops[1][1]);
  for (int i = 1; i < MAX_STOPS - 1; i++) {
    if (i >= numStops - 1) {
      break;
    }
    if (y >= uStops[i][0]) {
      from = ColorStop(uStops[i][0], uColors[i], uStops[i][1]);
      to = ColorStop(uStops[i + 1][0], uColors[i + 1], uStops[i + 1][1]);
    }
  }
  vec4 colorFrom = vec4(from.color * from.alpha, from.alpha);
  vec4 colorTo = vec4(to.color * to.alpha, to.alpha);
  float segmentHeight = to.offset - from.offset;
  float relativePos = y - from.offset;
  float relativePercent = segmentHeight > 0. ? relativePos / segmentHeight : 0.;
  float gradientAlpha = uAlpha * currentColor.a;
  vec4 gradientColor = mix(colorFrom, colorTo, relativePercent) * gradientAlpha;
  if (uReplace < 0.5) {
    finalColor = gradientColor + currentColor * (1. - gradientColor.a);
  } else {
    finalColor = gradientColor;
  }
}`
