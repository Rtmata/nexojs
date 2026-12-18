import type { Filter, FilterPlan } from '../line/nodes'
import { filterBase, type FilterOptions } from './filter'
import { pointOf, shown } from './point'

/** A blur turning around a point, as pixi-filters' `RadialBlurFilter`: change any field whenever you like. */
export interface RadialBlurFilter extends Filter {
  /** How far around each pixel is smeared, in radians: 0 (no blur) by default. pixi-filters takes degrees: wrap a ported number in `radians()`. */
  angle: number
  /** The point it turns around, `[x, y]` in scene pixels from the top-left: `[0, 0]` by default. */
  center: [number, number]
  /** How many reads along the turn: an odd number, 3 or more. 5 by default. */
  kernelSize: number
  /** How far from `center` the blur reaches, in scene pixels; below 0 (`-1`, the default) is everywhere. */
  radius: number
}

export interface RadialBlurOptions extends FilterOptions {
  readonly angle?: number
  readonly center?: readonly [number, number]
  readonly kernelSize?: number
  readonly radius?: number
}

/**
 * The node blurred around a point, as pixi-filters' `RadialBlurFilter`
 * (its defaults, its shader): each pixel is the average of `kernelSize`
 * reads along an arc of `angle` radians around `center`.
 *
 *   const spin = radialBlur({ angle: radians(20), center: [80, 60] })
 *   wheel.filters = [spin]
 *   spin.angle = radians(40) // a faster spin
 */
export function radialBlur(options: RadialBlurOptions = {}): RadialBlurFilter {
  const {
    angle = 0,
    center = [0, 0],
    kernelSize = 5,
    radius = -1,
    ...settings
  } = options
  const fields = { angle, center: pointOf(center, "radialBlur's center") }
  return { ...filterBase(settings), ...fields, kernelSize, radius, make }
}

/**
 * One pass, the fields turned into Pixi's uniforms as its setters do:
 * no reads at all at angle 0, every radius below 0
 * (or infinite) as -1. A kernel no larger than the shader's
 * `MAX_KERNEL_SIZE` (it divides by the kernel, so more would darken).
 * No padding, as Pixi's.
 */
function make(spin: RadialBlurFilter): FilterPlan {
  const everywhere = spin.radius < 0 || spin.radius === Infinity
  if (
    spin.angle !== 0 &&
    !(Number.isFinite(spin.kernelSize) && spin.kernelSize >= 1)
  )
    throw new Error(
      `glass: radialBlur's kernelSize is ${shown(spin.kernelSize)}; write a number of samples, 1 or more`,
    )
  const kernelSize = Math.min(spin.kernelSize, MAX_KERNEL_SIZE)
  const uniforms = {
    uRadian: spin.angle,
    uCenter: pointOf(spin.center, "radialBlur's center"),
    uKernelSize: spin.angle !== 0 ? kernelSize : 0,
    uRadius: everywhere ? -1 : spin.radius,
  }
  return { passes: [{ fragment: RADIAL_BLUR, uniforms }], padding: 0 }
}

/** The most samples the shader reads. */
const MAX_KERNEL_SIZE = 2048

/**
 * pixi-filters' radial blur fragment: `center` is measured from the top
 * and the blur turns the way Pixi's does.
 */
const RADIAL_BLUR = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform float uRadian;
uniform vec2 uCenter;
uniform float uRadius;
uniform int uKernelSize;
uniform vec4 uInputSize;
const int MAX_KERNEL_SIZE = ${MAX_KERNEL_SIZE};
void main(void) {
  vec4 color = texture(uTexture, vTextureCoord);
  if (uKernelSize == 0) {
    finalColor = color;
    return;
  }
  float aspect = uInputSize.y / uInputSize.x;
  vec2 center = uCenter.xy / uInputSize.xy;
  float gradient = uRadius / uInputSize.x * 0.3;
  float radius = uRadius / uInputSize.x - gradient * 0.5;
  int k = uKernelSize - 1;
  vec2 coord = vTextureCoord;
  vec2 dir = vec2(center - coord);
  float dist = length(vec2(dir.x, dir.y * aspect));
  float radianStep = uRadian;
  if (radius >= 0.0 && dist > radius) {
    float delta = dist - radius;
    float gap = gradient;
    float scale = 1.0 - abs(delta / gap);
    if (scale <= 0.0) {
      finalColor = color;
      return;
    }
    radianStep *= scale;
  }
  radianStep /= float(k);
  float s = sin(radianStep);
  float c = cos(radianStep);
  mat2 rotationMatrix = mat2(vec2(c, -s), vec2(s, c));
  for (int i = 0; i < MAX_KERNEL_SIZE - 1; i++) {
    if (i == k) {
      break;
    }
    coord -= center;
    coord.y *= aspect;
    coord = rotationMatrix * coord;
    coord.y /= aspect;
    coord += center;
    vec4 sampled = texture(uTexture, coord);
    color += sampled;
  }
  finalColor = color / float(uKernelSize);
}`
