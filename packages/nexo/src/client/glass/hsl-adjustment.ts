import type { Filter, FilterPlan } from '../line/nodes'
import { filterBase, type FilterOptions } from './filter'

/** Hue, saturation and lightness changed, as pixi-filters' `HslAdjustmentFilter`. */
export interface HslAdjustmentFilter extends Filter {
  /** Every hue turned by this much, in radians, -π to π: 0 by default. pixi-filters takes degrees: wrap a ported number in `radians()`. */
  hue: number
  /** -1 (grey) to 1 (fullest): 0 by default, no change. */
  saturation: number
  /** -1 (black) to 1 (white): 0 by default, no change. */
  lightness: number
  /** One hue over the whole node (`hue` picks it), as a tinted photo: false by default. */
  colorize: boolean
  /** How much of the change shows, 0 to 1: 1 by default. */
  alpha: number
}

export interface HslAdjustmentOptions extends FilterOptions {
  readonly hue?: number
  readonly saturation?: number
  readonly lightness?: number
  readonly colorize?: boolean
  readonly alpha?: number
}

/**
 * The node's hue, saturation and lightness changed, as pixi-filters'
 * `HslAdjustmentFilter`; no change by default.
 *
 *   const night = hslAdjustment({ hue: radians(200), colorize: true, lightness: -0.3 })
 *   street.filters = [night]
 */
export function hslAdjustment(
  options: HslAdjustmentOptions = {},
): HslAdjustmentFilter {
  const { hue = 0, saturation = 0, lightness = 0, ...rest } = options
  const { colorize = false, alpha = 1, ...settings } = rest
  const fields = { hue, saturation, lightness, colorize, alpha }
  return { ...filterBase(settings), ...fields, make }
}

/** One pass; no padding. */
function make(shift: HslAdjustmentFilter): FilterPlan {
  const uniforms = {
    uHsl: [shift.hue, shift.saturation, shift.lightness],
    uColorize: shift.colorize ? 1 : 0,
    uAlpha: shift.alpha,
  }
  return { passes: [{ fragment: HSL_ADJUSTMENT, uniforms }], padding: 0 }
}

/** pixi-filters' HSL fragment: the hue turned about grey's axis, saturation as glfx.js's, lightness mixed toward black or white. */
const HSL_ADJUSTMENT = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform vec3 uHsl;
uniform float uAlpha;
uniform float uColorize;
const vec3 weight = vec3(0.299, 0.587, 0.114);
float getWeightedAverage(vec3 rgb) {
  return rgb.r * weight.r + rgb.g * weight.g + rgb.b * weight.b;
}
const vec3 k = vec3(0.57735, 0.57735, 0.57735);
vec3 hueShift(vec3 color, float angle) {
  float cosAngle = cos(angle);
  return vec3(color * cosAngle + cross(k, color) * sin(angle) + k * dot(k, color) * (1.0 - cosAngle));
}
void main() {
  vec4 color = texture(uTexture, vTextureCoord);
  vec3 resultRGB = color.rgb;
  float hue = uHsl[0];
  float saturation = uHsl[1];
  float lightness = uHsl[2];
  if (uColorize > 0.5) resultRGB = vec3(getWeightedAverage(resultRGB), 0., 0.);
  resultRGB = hueShift(resultRGB, hue);
  float average = (resultRGB.r + resultRGB.g + resultRGB.b) / 3.0;
  if (saturation > 0.) {
    resultRGB += (average - resultRGB) * (1. - 1. / (1.001 - saturation));
  } else {
    resultRGB -= (average - resultRGB) * saturation;
  }
  resultRGB = mix(resultRGB, vec3(ceil(lightness)) * color.a, abs(lightness));
  finalColor = mix(color, vec4(resultRGB, color.a), uAlpha);
}`
