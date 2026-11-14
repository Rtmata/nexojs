import type { Filter, FilterPlan } from '../line/nodes'
import { filterBase, type FilterOptions } from './filter'

/** Gamma, contrast, saturation and the rest, as pixi-filters' `AdjustmentFilter`: change any field whenever you like. */
export interface AdjustmentFilter extends Filter {
  /** Luminance: above 1 lightens the mid-tones, below darkens them. 1 by default. */
  gamma: number
  /** Contrast: 0 is flat grey, 1 leaves it. 1 by default. */
  contrast: number
  /** Saturation: 0 is grey, 1 leaves it. 1 by default. */
  saturation: number
  /** The overall brightness: 1 by default. */
  brightness: number
  /** Red multiplied by it: 1 by default. */
  red: number
  /** Green multiplied by it: 1 by default. */
  green: number
  /** Blue multiplied by it: 1 by default. */
  blue: number
  /** The whole picture's alpha: 1 by default. */
  alpha: number
}

export interface AdjustmentOptions extends FilterOptions {
  readonly gamma?: number
  readonly contrast?: number
  readonly saturation?: number
  readonly brightness?: number
  readonly red?: number
  readonly green?: number
  readonly blue?: number
  readonly alpha?: number
}

/**
 * Colours adjusted one setting at a time, as pixi-filters'
 * `AdjustmentFilter` (its defaults, its shader): every field at 1 leaves
 * the picture as it was.
 *
 *   const look = adjustment({ saturation: 0.5, contrast: 1.2 })
 *   cabinet.filters = [look]
 *   look.brightness = 0.8 // the next draw is darker
 */
export function adjustment(options: AdjustmentOptions = {}): AdjustmentFilter {
  const {
    gamma = 1,
    contrast = 1,
    saturation = 1,
    brightness = 1,
    ...rest
  } = options
  const { red = 1, green = 1, blue = 1, alpha = 1, ...settings } = rest
  const tones = { gamma, contrast, saturation, brightness }
  const fields = { ...tones, red, green, blue, alpha }
  return { ...filterBase(settings), ...fields, make }
}

/** One pass, no padding, as Pixi's: red, green, blue and alpha packed into `uColor`, as its setters pack them. */
function make(look: AdjustmentFilter): FilterPlan {
  const uniforms = {
    uGamma: look.gamma,
    uContrast: look.contrast,
    uSaturation: look.saturation,
    uBrightness: look.brightness,
    uColor: [look.red, look.green, look.blue, look.alpha],
  }
  return { passes: [{ fragment: ADJUSTMENT, uniforms }], padding: 0 }
}

/** pixi-filters' adjustment fragment, on colours un-premultiplied. */
const ADJUSTMENT = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform float uGamma;
uniform float uContrast;
uniform float uSaturation;
uniform float uBrightness;
uniform vec4 uColor;
void main() {
  vec4 c = texture(uTexture, vTextureCoord);
  if (c.a > 0.0) {
    c.rgb /= c.a;
    vec3 rgb = pow(c.rgb, vec3(1. / uGamma));
    rgb = mix(vec3(.5), mix(vec3(dot(vec3(.2125, .7154, .0721), rgb)), rgb, uSaturation), uContrast);
    rgb.r *= uColor.r;
    rgb.g *= uColor.g;
    rgb.b *= uColor.b;
    c.rgb = rgb * uBrightness;
    c.rgb *= c.a;
  }
  finalColor = c * uColor.a;
}`
