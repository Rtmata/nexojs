import type { Filter, FilterPlan } from '../line/nodes'
import { filterBase, type FilterOptions } from './filter'
import { pointOf } from './point'

/** Red, green and blue read from different places, as pixi-filters' `RGBSplitFilter`: change any field whenever you like. */
export interface RgbSplitFilter extends Filter {
  /** Where red is read from, `[x, y]` in the filter's pixels, y down: `[-10, 0]` by default. */
  red: [number, number]
  /** Where green is read from: `[0, 10]` by default. */
  green: [number, number]
  /** Where blue is read from: `[0, 0]` by default. */
  blue: [number, number]
}

export interface RgbSplitOptions extends FilterOptions {
  readonly red?: readonly [number, number]
  readonly green?: readonly [number, number]
  readonly blue?: readonly [number, number]
}

/**
 * Each colour channel read from its own offset, as pixi-filters'
 * `RGBSplitFilter` (its defaults, its shader): a pixel's red comes from
 * `red` pixels away, so with `[-10, 0]` the red picture shows 10 pixels
 * to the right.
 *
 *   const glitch = rgbSplit({ red: [-4, 0], green: [0, 0], blue: [4, 0] })
 *   screen.filters = [glitch]
 *   glitch.red = [-8, 0] // wider on the next draw
 */
export function rgbSplit(options: RgbSplitOptions = {}): RgbSplitFilter {
  const {
    red = [-10, 0],
    green = [0, 10],
    blue = [0, 0],
    ...settings
  } = options
  const fields = {
    red: pointOf(red, "rgbSplit's red"),
    green: pointOf(green, "rgbSplit's green"),
    blue: pointOf(blue, "rgbSplit's blue"),
  }
  return { ...filterBase(settings), ...fields, make }
}

/** One pass; no padding, as Pixi's. */
function make(glitch: RgbSplitFilter): FilterPlan {
  const uniforms = {
    uRed: pointOf(glitch.red, "rgbSplit's red"),
    uGreen: pointOf(glitch.green, "rgbSplit's green"),
    uBlue: pointOf(glitch.blue, "rgbSplit's blue"),
  }
  return { passes: [{ fragment: RGB_SPLIT, uniforms }], padding: 0 }
}

/**
 * pixi-filters' RGB split fragment. The offsets are y down, as the
 * scene runs, and the filter's texture rows run bottom up (Pixi's run
 * top down): hence the -1.
 */
const RGB_SPLIT = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform vec4 uInputSize;
uniform vec2 uRed;
uniform vec2 uGreen;
uniform vec2 uBlue;
void main(void) {
  vec2 down = vec2(1.0, -1.0) / uInputSize.xy;
  float r = texture(uTexture, vTextureCoord + uRed * down).r;
  float g = texture(uTexture, vTextureCoord + uGreen * down).g;
  float b = texture(uTexture, vTextureCoord + uBlue * down).b;
  float a = texture(uTexture, vTextureCoord).a;
  finalColor = vec4(r, g, b, a);
}`
