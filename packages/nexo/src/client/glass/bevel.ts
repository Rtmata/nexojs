import type { ColorSource, Filter, FilterPlan } from '../line/nodes'
import { rgb } from '../color/css'
import { filterBase, type FilterOptions } from './filter'

/** A raised edge, lit on one side and shaded on the other, as pixi-filters' `BevelFilter`. */
export interface BevelFilter extends Filter {
  /** Where the light comes from, in radians: π / 4 (45°) by default, from the top left. pixi-filters takes degrees: wrap a ported number in `radians()`. */
  rotation: number
  /** How wide the edge is, in scene pixels: 2 by default. */
  thickness: number
  /** The lit edge's colour, any `ColorSource`: white by default. */
  lightColor: ColorSource
  /** How strong the lit edge is, 0 to 1: 0.7 by default. */
  lightAlpha: number
  /** The shaded edge's colour, any `ColorSource`: black by default. */
  shadowColor: ColorSource
  /** How strong the shaded edge is, 0 to 1: 0.7 by default. */
  shadowAlpha: number
}

export interface BevelOptions extends FilterOptions {
  readonly rotation?: number
  readonly thickness?: number
  readonly lightColor?: ColorSource
  readonly lightAlpha?: number
  readonly shadowColor?: ColorSource
  readonly shadowAlpha?: number
}

/**
 * The node's edges bevelled, as pixi-filters' `BevelFilter` (its
 * defaults, its shader): where the picture's alpha drops toward the
 * light the edge takes `lightColor`, away from it `shadowColor`.
 *
 *   const button = bevel({ thickness: 3, rotation: radians(135) })
 *   panel.filters = [button]
 *   button.lightColor = 'gold' // the next draw lights it gold
 */
export function bevel(options: BevelOptions = {}): BevelFilter {
  const { rotation = Math.PI / 4, thickness = 2, ...rest } = options
  const { lightColor = 0xffffff, lightAlpha = 0.7, ...more } = rest
  const { shadowColor = 0x000000, shadowAlpha = 0.7, ...settings } = more
  const light = { lightColor, lightAlpha, shadowColor, shadowAlpha }
  return { ...filterBase(settings), rotation, thickness, ...light, make }
}

/**
 * One pass, as Pixi's: `uTransform` is the offset to the light, as its
 * setters work it out. A padding of 1, as Pixi's: the edge needs a
 * transparent pixel around the picture to show.
 */
function make(button: BevelFilter): FilterPlan {
  const uniforms = {
    uTransform: [
      button.thickness * Math.cos(button.rotation),
      button.thickness * Math.sin(button.rotation),
    ],
    uLightColor: rgb(button.lightColor, 'glass', 'lightAlpha'),
    uLightAlpha: button.lightAlpha,
    uShadowColor: rgb(button.shadowColor, 'glass', 'shadowAlpha'),
    uShadowAlpha: button.shadowAlpha,
  }
  return { passes: [{ fragment: BEVEL, uniforms }], padding: 1 }
}

/**
 * pixi-filters' bevel fragment. The offset is y down, as the scene runs:
 * the light comes from the top left at 45°, as in Pixi. The colour is
 * un-premultiplied before the light and shadow mix in, and
 * premultiplied again after (Pixi's mixes into the premultiplied colour
 * and multiplies by the alpha a second time, darkening every
 * see-through pixel).
 */
const BEVEL = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform vec2 uTransform;
uniform vec3 uLightColor;
uniform float uLightAlpha;
uniform vec3 uShadowColor;
uniform float uShadowAlpha;
uniform vec4 uInputSize;
void main(void) {
  vec2 transform = vec2(1.0 / uInputSize) * vec2(uTransform.x, uTransform.y);
  vec4 color = texture(uTexture, vTextureCoord);
  if (color.a > 0.0) color.rgb /= color.a;
  float light = texture(uTexture, vTextureCoord - transform).a;
  float shadow = texture(uTexture, vTextureCoord + transform).a;
  color.rgb = mix(color.rgb, uLightColor, clamp((color.a - light) * uLightAlpha, 0.0, 1.0));
  color.rgb = mix(color.rgb, uShadowColor, clamp((color.a - shadow) * uShadowAlpha, 0.0, 1.0));
  finalColor = vec4(color.rgb * color.a, color.a);
}`
