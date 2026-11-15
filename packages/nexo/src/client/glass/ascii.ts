import type { ColorSource, Filter, FilterPlan } from '../line/nodes'
import { rgb } from '../color/css'
import { filterBase, type FilterOptions } from './filter'

/** The picture drawn as text characters, as pixi-filters' `AsciiFilter`: change any field whenever you like. */
export interface AsciiFilter extends Filter {
  /** Each character's cell, in the filter's pixels: 8 by default. */
  size: number
  /** The characters' colour with `replaceColor`, any `ColorSource`: white by default. */
  color: ColorSource
  /** Draw the characters in `color` instead of the picture's own colours. */
  replaceColor: boolean
}

export interface AsciiOptions extends FilterOptions {
  readonly size?: number
  readonly color?: ColorSource
  /** Without it, giving a `color` turns it on, as in Pixi. */
  readonly replaceColor?: boolean
}

/**
 * The node drawn as text characters, as pixi-filters' `AsciiFilter` (its
 * defaults, its shader): the picture cut into `size` cells, each a
 * character from `.` (dark) to `#` (light) in the cell's colour, or in
 * `color` with `replaceColor`. Giving a `color` turns `replaceColor` on
 * unless it says otherwise, as Pixi does.
 *
 *   const terminal = ascii({ size: 6, color: 'lime' })
 *   screen.filters = [terminal]
 *   terminal.size = 10 // bigger characters on the next draw
 */
export function ascii(options: AsciiOptions = {}): AsciiFilter {
  const { size = 8, color, replaceColor, ...settings } = options
  const replace = replaceColor ?? color !== undefined
  const fields = { size, color: color ?? 0xffffff, replaceColor: replace }
  return { ...filterBase(settings), ...fields, make }
}

/** One pass, no padding, as Pixi's. */
function make(terminal: AsciiFilter): FilterPlan {
  const uniforms = {
    uSize: terminal.size,
    uColor: rgb(terminal.color, 'glass'),
    uReplaceColor: terminal.replaceColor ? 1 : 0,
  }
  return { passes: [{ fragment: ASCII, uniforms }], padding: 0 }
}

/**
 * pixi-filters' ascii fragment. Its cells and characters are laid out y
 * down from the top; the filter's texture rows run bottom up (Pixi's run
 * top down), so the pixel's y is turned to count from the top of the
 * area (`uOutputFrame.w` high) before the grid, and back after it: the
 * cells start at the top-left and the characters stand upright. A cell
 * reads its colour at its top-left corner; Pixi's top cells read it at
 * the texture's edge, which repeats the edge pixel, while here the top
 * is inside the texture, hence the clamp to `uInputClamp`: the same
 * edge pixel.
 */
const ASCII = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform float uSize;
uniform vec3 uColor;
uniform float uReplaceColor;
uniform vec4 uInputSize;
uniform vec4 uInputClamp;
uniform vec4 uOutputFrame;
vec2 mapCoord(vec2 coord) {
  coord *= uInputSize.xy;
  coord.y = uOutputFrame.w - coord.y;
  coord += uInputSize.zw;
  return coord;
}
vec2 unmapCoord(vec2 coord) {
  coord -= uInputSize.zw;
  coord.y = uOutputFrame.w - coord.y;
  coord /= uInputSize.xy;
  return coord;
}
vec2 pixelate(vec2 coord, vec2 size) {
  return floor(coord / size) * size;
}
vec2 getMod(vec2 coord, vec2 size) {
  return mod(coord, size) / size;
}
float character(float n, vec2 p) {
  p = floor(p * vec2(4.0, 4.0) + 2.5);
  if (clamp(p.x, 0.0, 4.0) == p.x) {
    if (clamp(p.y, 0.0, 4.0) == p.y) {
      if (int(mod(n / exp2(p.x + 5.0 * p.y), 2.0)) == 1) return 1.0;
    }
  }
  return 0.0;
}
void main() {
  vec2 coord = mapCoord(vTextureCoord);
  vec2 pixCoord = pixelate(coord, vec2(uSize));
  pixCoord = unmapCoord(pixCoord);
  vec4 color = texture(uTexture, clamp(pixCoord, uInputClamp.xy, uInputClamp.zw));
  float gray = 0.3 * color.r + 0.59 * color.g + 0.11 * color.b;
  float n = 65536.0;
  if (gray > 0.2) n = 65600.0;
  if (gray > 0.3) n = 332772.0;
  if (gray > 0.4) n = 15255086.0;
  if (gray > 0.5) n = 23385164.0;
  if (gray > 0.6) n = 15252014.0;
  if (gray > 0.7) n = 13199452.0;
  if (gray > 0.8) n = 11512810.0;
  vec2 modd = getMod(coord, vec2(uSize));
  finalColor = (uReplaceColor > 0.5 ? vec4(uColor, 1.) : color) * character(n, vec2(-1.0) + modd * 2.0);
}`
