import type { Filter, FilterPlan } from '../line/nodes'
import { filterBase, type FilterOptions } from './filter'

/** Black lines on white, as pixi-filters' `CrossHatchFilter`: it has no fields of its own. */
export interface CrossHatchFilter extends Filter {}

export interface CrossHatchOptions extends FilterOptions {}

/**
 * The node drawn as a pen's cross-hatching, as pixi-filters'
 * `CrossHatchFilter`: white paper, and diagonal black lines that cross
 * more the darker the colour underneath.
 *
 *   sketch.filters = [crossHatch()]
 */
export function crossHatch(options: CrossHatchOptions = {}): CrossHatchFilter {
  return { ...filterBase(options), make }
}

/** One pass; no padding, as pixi-filters'. */
function make(_sketch: CrossHatchFilter): FilterPlan {
  return { passes: [{ fragment: CROSS_HATCH }], padding: 0 }
}

/** pixi-filters' cross-hatch fragment: a line every 10 screen pixels, more of them below each brightness step. */
const CROSS_HATCH = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
void main(void) {
  float lum = length(texture(uTexture, vTextureCoord.xy).rgb);
  finalColor = vec4(1.0, 1.0, 1.0, 1.0);
  if (lum < 1.00) {
    if (mod(gl_FragCoord.x + gl_FragCoord.y, 10.0) == 0.0) finalColor = vec4(0.0, 0.0, 0.0, 1.0);
  }
  if (lum < 0.75) {
    if (mod(gl_FragCoord.x - gl_FragCoord.y, 10.0) == 0.0) finalColor = vec4(0.0, 0.0, 0.0, 1.0);
  }
  if (lum < 0.50) {
    if (mod(gl_FragCoord.x + gl_FragCoord.y - 5.0, 10.0) == 0.0) finalColor = vec4(0.0, 0.0, 0.0, 1.0);
  }
  if (lum < 0.3) {
    if (mod(gl_FragCoord.x - gl_FragCoord.y - 5.0, 10.0) == 0.0) finalColor = vec4(0.0, 0.0, 0.0, 1.0);
  }
}`
