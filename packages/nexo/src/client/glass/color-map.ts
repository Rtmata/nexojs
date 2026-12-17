import type { Filter, FilterPlan, TextureLike } from '../line/nodes'
import { filterBase, type FilterOptions } from './filter'

/** Colours looked up in a colour table, as pixi-filters' `ColorMapFilter`: change any field whenever you like. */
export interface ColorMapFilter extends Filter {
  /**
   * The table, a texture `size` high and `size × size` wide: `size`
   * squares side by side, one for each step of blue, each with red
   * across and green down. Made with `scaleMode: 'nearest'` its colours
   * stay flat (Pixi's `nearest`); `linear` blends between them.
   */
  colorMap: TextureLike
  /** How much of the looked-up colour shows, 0 (the picture as it was) to 1: 1 by default. */
  mix: number
}

export interface ColorMapOptions extends FilterOptions {
  readonly colorMap: TextureLike
  readonly mix?: number
}

/**
 * Every colour replaced by the one a colour table gives it, as
 * pixi-filters' `ColorMapFilter` (its shader): a colour grade made in
 * any image editor as a strip of squares.
 *
 *   const grade = colorMap({ colorMap: texture(gpu, warmLut) })
 *   scene.filters = [grade]
 *   grade.mix = 0.5 // halfway, on the next draw
 */
export function colorMap(options: ColorMapOptions): ColorMapFilter {
  const { colorMap, mix = 1, ...settings } = options
  return { ...filterBase(settings), colorMap, mix, make }
}

/** One pass, no padding, as Pixi's: the slice sizes worked out from the table's height, as its setter does. */
function make(grade: ColorMapFilter): FilterPlan {
  const size = grade.colorMap.height
  const sliceSize = 1 / size
  const slicePixelSize = sliceSize / size
  const uniforms = {
    uMix: grade.mix,
    uSize: size,
    uSliceSize: sliceSize,
    uSlicePixelSize: slicePixelSize,
    uSliceInnerSize: slicePixelSize * (size - 1),
  }
  const samplers = { uMapTexture: grade.colorMap }
  return { passes: [{ fragment: COLOR_MAP, uniforms, samplers }], padding: 0 }
}

/**
 * pixi-filters' colour map fragment. The table is a texture as it was
 * loaded, its first row at the top as in Pixi, so it is read as Pixi
 * reads it. `adjusted` starts at zero (Pixi's leaves it unset where the
 * picture is transparent), and the table's colour is premultiplied by
 * the picture's alpha before the mix (Pixi's mixes it in straight, and
 * brightens every see-through pixel).
 */
const COLOR_MAP = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform sampler2D uMapTexture;
uniform float uMix;
uniform float uSize;
uniform float uSliceSize;
uniform float uSlicePixelSize;
uniform float uSliceInnerSize;
void main() {
  vec4 color = texture(uTexture, vTextureCoord.xy);
  vec4 adjusted = vec4(0.0);
  if (color.a > 0.0) {
    color.rgb /= color.a;
    float innerWidth = uSize - 1.0;
    float zSlice0 = min(floor(color.b * innerWidth), innerWidth);
    float zSlice1 = min(zSlice0 + 1.0, innerWidth);
    float xOffset = uSlicePixelSize * 0.5 + color.r * uSliceInnerSize;
    float s0 = xOffset + (zSlice0 * uSliceSize);
    float s1 = xOffset + (zSlice1 * uSliceSize);
    float yOffset = uSliceSize * 0.5 + color.g * (1.0 - uSliceSize);
    vec4 slice0Color = texture(uMapTexture, vec2(s0, yOffset));
    vec4 slice1Color = texture(uMapTexture, vec2(s1, yOffset));
    float zOffset = fract(color.b * innerWidth);
    adjusted = mix(slice0Color, slice1Color, zOffset);
    adjusted.rgb *= color.a;
    color.rgb *= color.a;
  }
  finalColor = vec4(mix(color, adjusted, uMix).rgb, color.a);
}`
