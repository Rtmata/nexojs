import type { Filter, FilterPlan } from '../line/nodes'
import { filterBase, type FilterOptions } from './filter'
import { pointOf, shown } from './point'

/** A blur along a direction, as pixi-filters' `MotionBlurFilter`: change any field whenever you like. */
export interface MotionBlurFilter extends Filter {
  /** How far and which way the node moves, `[x, y]` in scene pixels, y down: `[0, 0]` (no blur) by default. */
  velocity: [number, number]
  /** Samples along the way: more is smoother and slower. 5 by default; an odd number is best. */
  kernelSize: number
  /** Moves the blur along `velocity`, in pixels: 0 (centred on the node) by default. */
  offset: number
}

export interface MotionBlurOptions extends FilterOptions {
  readonly velocity?: readonly [number, number]
  readonly kernelSize?: number
  readonly offset?: number
}

/**
 * The node smeared along `velocity`, as pixi-filters' `MotionBlurFilter`
 * (its defaults, its shader): `kernelSize` copies spread over the way
 * it moves.
 *
 *   const speed = motionBlur({ velocity: [12, 0] })
 *   car.filters = [speed]
 *   speed.velocity = [car.x - lastX, car.y - lastY]
 */
export function motionBlur(options: MotionBlurOptions = {}): MotionBlurFilter {
  const { velocity = [0, 0], kernelSize = 5, offset = 0, ...rest } = options
  const moving = pointOf(velocity, "motionBlur's velocity")
  return { ...filterBase(rest), velocity: moving, kernelSize, offset, make }
}

/**
 * One pass; no samples when it doesn't move, as pixi-filters' setters
 * leave it, and no more than the shader's `MAX_KERNEL_SIZE` (it divides
 * by the kernel, so more would darken). The padding is the larger
 * velocity, whole, plus one.
 */
function make(speed: MotionBlurFilter): FilterPlan {
  const [x, y] = pointOf(speed.velocity, "motionBlur's velocity")
  const moving = x !== 0 || y !== 0
  if (moving && !(Number.isFinite(speed.kernelSize) && speed.kernelSize >= 1))
    throw new Error(
      `glass: motionBlur's kernelSize is ${shown(speed.kernelSize)}; write a number of samples, 1 or more`,
    )
  const kernelSize = Math.min(Math.trunc(speed.kernelSize), MAX_KERNEL_SIZE)
  const uniforms = {
    uVelocity: [x, y],
    uKernelSize: moving ? kernelSize : 0,
    uOffset: speed.offset,
  }
  const padding = Math.trunc(Math.max(Math.abs(x), Math.abs(y))) + 1
  return { passes: [{ fragment: MOTION_BLUR, uniforms }], padding }
}

/** The most samples the shader reads. */
const MAX_KERNEL_SIZE = 2048

/**
 * pixi-filters' motion blur fragment. The velocity is y down, as the
 * scene.
 */
const MOTION_BLUR = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform vec2 uVelocity;
uniform int uKernelSize;
uniform float uOffset;
uniform vec4 uInputSize;
const int MAX_KERNEL_SIZE = ${MAX_KERNEL_SIZE};
void main(void) {
  vec4 color = texture(uTexture, vTextureCoord);
  if (uKernelSize == 0) {
    finalColor = color;
    return;
  }
  vec2 velocity = uVelocity / uInputSize.xy;
  float offset = -uOffset / length(uVelocity) - 0.5;
  int k = uKernelSize - 1;
  for (int i = 0; i < MAX_KERNEL_SIZE - 1; i++) {
    if (i == k) break;
    vec2 bias = velocity * (float(i) / float(k) + offset);
    color += texture(uTexture, vTextureCoord + bias);
  }
  finalColor = color / float(uKernelSize);
}`
