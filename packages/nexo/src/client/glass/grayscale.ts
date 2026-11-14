import type { Filter, FilterPlan } from '../line/nodes'
import { filterBase, type FilterOptions } from './filter'

/** Grey by luma, as pixi-filters' `GrayscaleFilter`: it has no fields of its own. */
export interface GrayscaleFilter extends Filter {}

export interface GrayscaleOptions extends FilterOptions {}

/**
 * The node in grey, as pixi-filters' `GrayscaleFilter`: each colour
 * becomes its luma (29.9 % red, 58.7 % green, 11.4 % blue). For a grey
 * you can mix or fade, `colorMatrix` has its own `grayscale` helper.
 *
 *   photo.filters = [luma()]
 */
export function luma(options: GrayscaleOptions = {}): GrayscaleFilter {
  return { ...filterBase(options), make }
}

/** One pass; no padding, as pixi-filters'. */
function make(_grey: GrayscaleFilter): FilterPlan {
  return { passes: [{ fragment: GRAYSCALE }], padding: 0 }
}

/** pixi-filters' grayscale fragment: Rec. 601 luma (https://en.wikipedia.org/wiki/Luma_(video)). */
const GRAYSCALE = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
const vec3 weight = vec3(0.299, 0.587, 0.114);
void main() {
  vec4 c = texture(uTexture, vTextureCoord);
  finalColor = vec4(vec3(c.r * weight.r + c.g * weight.g + c.b * weight.b), c.a);
}`
