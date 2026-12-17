import type { Filter, FilterPlan } from '../line/nodes'
import { filterBase, type FilterOptions } from './filter'
import { pointOf, shown } from './point'

/** A blur rushing out from a point, as pixi-filters' `ZoomBlurFilter`: change any field whenever you like. */
export interface ZoomBlurFilter extends Filter {
  /** How far each pixel is smeared towards `center`, as a part of the way there: 0.1 by default. */
  strength: number
  /** The point the blur rushes from, `[x, y]` in scene pixels from the top-left: `[0, 0]` by default. */
  center: [number, number]
  /** Around `center`, a circle of this radius (in scene pixels) stays sharp: 0 by default. */
  innerRadius: number
  /** How far from `center` the blur reaches, in scene pixels; below 0 (`-1`, the default) is everywhere. */
  radius: number
  /** Reads per pixel at most, 1 or more: 32 by default. A constant of the shader: a new value is a new shader. */
  maxKernelSize: number
}

export interface ZoomBlurOptions extends FilterOptions {
  readonly strength?: number
  readonly center?: readonly [number, number]
  readonly innerRadius?: number
  readonly radius?: number
  readonly maxKernelSize?: number
}

/**
 * The node blurred towards a point, as pixi-filters' `ZoomBlurFilter`
 * (its defaults, its shader): speed, a warp, a punch.
 *
 *   const rush = zoomBlur({ center: [80, 60], innerRadius: 20 })
 *   screen.filters = [rush]
 *   rush.strength = 0.3 // faster on the next draw
 */
export function zoomBlur(options: ZoomBlurOptions = {}): ZoomBlurFilter {
  const {
    strength = 0.1,
    center = [0, 0],
    innerRadius = 0,
    radius = -1,
    maxKernelSize = 32,
    ...settings
  } = options
  const at = { center: pointOf(center, "zoomBlur's center") }
  const reach = { innerRadius, radius, maxKernelSize }
  return { ...filterBase(settings), strength, ...at, ...reach, make }
}

/**
 * One pass, every radius below 0 (or infinite) as -1, as Pixi's setter;
 * no padding, as Pixi's. A `maxKernelSize` below 1 throws: with no reads
 * the shader divides 0 by 0.
 */
function make(rush: ZoomBlurFilter): FilterPlan {
  const { maxKernelSize } = rush
  if (!(Number.isFinite(maxKernelSize) && maxKernelSize >= 1))
    throw new Error(
      `glass: zoomBlur's maxKernelSize is ${shown(maxKernelSize)}; write a number of reads, 1 or more`,
    )
  const everywhere = rush.radius < 0 || rush.radius === Infinity
  const uniforms = {
    uStrength: rush.strength,
    uCenter: pointOf(rush.center, "zoomBlur's center"),
    uRadii: [rush.innerRadius, everywhere ? -1 : rush.radius],
  }
  const fragment = ZOOM_BLUR(maxKernelSize.toFixed(1))
  return { passes: [{ fragment, uniforms }], padding: 0 }
}

/**
 * pixi-filters' zoom blur fragment. Its WebGL version writes
 * `gl_FragColor`, which a WebGL 2 shader doesn't have: here it writes
 * `finalColor`: `center` is measured from the top.
 */
const ZOOM_BLUR = (maxKernelSize: string) => `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform float uStrength;
uniform vec2 uCenter;
uniform vec2 uRadii;
uniform vec4 uInputSize;
const float MAX_KERNEL_SIZE = ${maxKernelSize};
highp float rand(vec2 co, float seed) {
  const highp float a = 12.9898, b = 78.233, c = 43758.5453;
  highp float dt = dot(co + seed, vec2(a, b)), sn = mod(dt, 3.14159);
  return fract(sin(sn) * c + seed);
}
void main() {
  float minGradient = uRadii[0] * 0.3;
  float innerRadius = (uRadii[0] + minGradient * 0.5) / uInputSize.x;
  float gradient = uRadii[1] * 0.3;
  float radius = (uRadii[1] - gradient * 0.5) / uInputSize.x;
  float countLimit = MAX_KERNEL_SIZE;
  vec2 uv = vTextureCoord;
  vec2 dir = vec2(uCenter.xy / uInputSize.xy - uv);
  float dist = length(vec2(dir.x, dir.y * uInputSize.y / uInputSize.x));
  float strength = uStrength;
  float delta = 0.0;
  float gap;
  if (dist < innerRadius) {
    delta = innerRadius - dist;
    gap = minGradient;
  } else if (radius >= 0.0 && dist > radius) {
    delta = dist - radius;
    gap = gradient;
  }
  if (delta > 0.0) {
    float normalCount = gap / uInputSize.x;
    delta = (normalCount - delta) / normalCount;
    countLimit *= delta;
    strength *= delta;
    if (countLimit < 1.0) {
      finalColor = texture(uTexture, vTextureCoord);
      return;
    }
  }
  float offset = rand(uv, 0.0);
  float total = 0.0;
  vec4 color = vec4(0.0);
  dir *= strength;
  for (float t = 0.0; t < MAX_KERNEL_SIZE; t++) {
    float percent = (t + offset) / MAX_KERNEL_SIZE;
    float weight = 4.0 * (percent - percent * percent);
    vec2 p = uv + dir * percent;
    vec4 sampled = texture(uTexture, p);
    color += sampled * weight;
    total += weight;
    if (t > countLimit) {
      break;
    }
  }
  color /= total;
  finalColor = color;
}`
