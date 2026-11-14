import type { Filter, FilterPlan } from '../line/nodes'
import { filterBase, type FilterOptions } from './filter'

/** A halftone of dots, as pixi-filters' `DotFilter`: change any field whenever you like. */
export interface DotFilter extends Filter {
  /** How close the dots are: bigger is closer and smaller. 1 by default. */
  scale: number
  /** How the grid of dots is turned, in radians: 5 by default. */
  angle: number
  /** Grey dots (true, the default) or dots in the node's colours. */
  grayscale: boolean
}

export interface DotOptions extends FilterOptions {
  readonly scale?: number
  readonly angle?: number
  readonly grayscale?: boolean
}

/**
 * The node printed as a newspaper's halftone, as pixi-filters'
 * `DotFilter`: a grid of dots, bigger where the colour is darker.
 *
 *   const print = dot({ scale: 0.8 })
 *   poster.filters = [print]
 *   print.grayscale = false // dots in colour
 */
export function dot(options: DotOptions = {}): DotFilter {
  const { scale = 1, angle = 5, grayscale = true, ...rest } = options
  return { ...filterBase(rest), scale, angle, grayscale, make }
}

/** One pass; no padding, as pixi-filters'. */
function make(print: DotFilter): FilterPlan {
  const uniforms = {
    uScale: print.scale,
    uAngle: print.angle,
    uGrayScale: print.grayscale ? 1 : 0,
  }
  return { passes: [{ fragment: DOT, uniforms }], padding: 0 }
}

/**
 * pixi-filters' dot fragment. The grid is laid from the area's top left
 * corner, in its pixels: the filter's texture rows run bottom up (Pixi's
 * run top down), so y is counted down from the top, `uOutputFrame.w`.
 */
const DOT = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform float uAngle;
uniform float uScale;
uniform bool uGrayScale;
uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
float pattern() {
  float s = sin(uAngle), c = cos(uAngle);
  vec2 tex = vTextureCoord * uInputSize.xy;
  tex.y = uOutputFrame.w - tex.y;
  vec2 point = vec2(c * tex.x - s * tex.y, s * tex.x + c * tex.y) * uScale;
  return (sin(point.x) * sin(point.y)) * 4.0;
}
void main() {
  vec4 color = texture(uTexture, vTextureCoord);
  vec3 colorRGB = vec3(color);
  if (uGrayScale) colorRGB = vec3(color.r + color.g + color.b) / 3.0;
  finalColor = vec4(colorRGB * 10.0 - 5.0 + pattern(), color.a);
}`
