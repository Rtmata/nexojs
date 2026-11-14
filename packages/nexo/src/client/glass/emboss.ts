import type { Filter, FilterPlan } from '../line/nodes'
import { filterBase, type FilterOptions } from './filter'

/** A grey relief, as pixi-filters' `EmbossFilter`: change `strength` whenever you like. */
export interface EmbossFilter extends Filter {
  /** How deep the relief is: 5 by default. */
  strength: number
}

export interface EmbossOptions extends FilterOptions {
  readonly strength?: number
}

/**
 * The node pressed into grey metal, as pixi-filters' `EmbossFilter`:
 * mid grey where the colour is flat, lighter or darker where it changes
 * from the pixel up and left to the one down and right.
 *
 *   const relief = emboss({ strength: 3 })
 *   coin.filters = [relief]
 */
export function emboss(options: EmbossOptions = {}): EmbossFilter {
  const { strength = 5, ...rest } = options
  return { ...filterBase(rest), strength, make }
}

/** One pass; no padding, as pixi-filters'. */
function make(relief: EmbossFilter): FilterPlan {
  const uniforms = { uStrength: relief.strength }
  return { passes: [{ fragment: EMBOSS, uniforms }], padding: 0 }
}

/**
 * pixi-filters' emboss fragment. Its neighbours are the pixel up and
 * left and the one down and right; the filter's texture rows run bottom
 * up (Pixi's run top down), so "up" is +y here: hence the -1 on y.
 */
const EMBOSS = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform float uStrength;
uniform vec4 uInputSize;
void main(void) {
  vec2 onePixel = vec2(1.0 / uInputSize.x, -1.0 / uInputSize.y);
  vec4 color;
  color.rgb = vec3(0.5);
  color -= texture(uTexture, vTextureCoord - onePixel) * uStrength;
  color += texture(uTexture, vTextureCoord + onePixel) * uStrength;
  color.rgb = vec3((color.r + color.g + color.b) / 3.0);
  float alpha = texture(uTexture, vTextureCoord).a;
  finalColor = vec4(color.rgb * alpha, alpha);
}`
