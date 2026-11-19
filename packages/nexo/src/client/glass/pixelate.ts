import type { Filter, FilterPlan } from '../line/nodes'
import { filterBase, type FilterOptions } from './filter'
import { pairOf } from './point'

/** The node in big square pixels, as pixi-filters' `PixelateFilter`: change `size` whenever you like. */
export interface PixelateFilter extends Filter {
  /** Each big pixel's `[width, height]`, in scene pixels (a number is both): 10 each by default. */
  size: number | [number, number]
}

export interface PixelateOptions extends FilterOptions {
  readonly size?: number | readonly [number, number]
}

/**
 * The node in big pixels, as pixi-filters' `PixelateFilter` (its
 * default, its shader): each block takes one colour, read at its
 * top-left corner. A number is both sides.
 *
 *   const blocky = pixelate({ size: 4 })
 *   cabinet.filters = [blocky]
 *   blocky.size = [8, 2] // wide, flat blocks on the next draw
 */
export function pixelate(options: PixelateOptions = {}): PixelateFilter {
  const { size = 10, ...settings } = options
  const both = pairOf(size, "pixelate's size")
  return { ...filterBase(settings), size: both, make }
}

/** One pass; no padding, as Pixi's. */
function make(blocky: PixelateFilter): FilterPlan {
  const uniforms = { uSize: pairOf(blocky.size, "pixelate's size") }
  return { passes: [{ fragment: PIXELATE, uniforms }], padding: 0 }
}

/**
 * pixi-filters' pixelate fragment: the blocks start at the top-left
 * corner, as Pixi's. Each block is read at its corner, between texels,
 * kept inside the area with `uInputClamp`: the top row's blocks read the
 * edge pixel, as Pixi's do through the texture's own edge.
 */
const PIXELATE = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform vec2 uSize;
uniform sampler2D uTexture;
uniform vec4 uInputSize;
uniform vec4 uInputClamp;
vec2 mapCoord(vec2 coord) {
  coord *= uInputSize.xy;
  coord += uInputSize.zw;
  return coord;
}
vec2 unmapCoord(vec2 coord) {
  coord -= uInputSize.zw;
  coord /= uInputSize.xy;
  return coord;
}
vec2 pixelate(vec2 coord, vec2 uSize) {
  return floor(coord / uSize) * uSize;
}
void main(void) {
  vec2 coord = mapCoord(vTextureCoord);
  coord = pixelate(coord, uSize);
  coord = unmapCoord(coord);
  finalColor = texture(uTexture, clamp(coord, uInputClamp.xy, uInputClamp.zw));
}`
