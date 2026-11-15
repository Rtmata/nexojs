import type {
  ColorSource,
  Filter,
  FilterPlan,
  TextureLike,
} from '../line/nodes'
import { rgb } from '../color/css'
import { filterBase, type FilterOptions } from './filter'

/** The node lit by a lightmap, as pixi-filters' `SimpleLightmapFilter`: change any field whenever you like. */
export interface SimpleLightmapFilter extends Filter {
  /** The light: a texture stretched over the filtered area, its colours added to the ambient light. */
  lightMap: TextureLike
  /** The ambient light's colour, any `ColorSource` (opaque: its alpha goes in `alpha`): black (`0x000000`, none) by default. */
  color: ColorSource
  /** How strong the ambient light is, 0 to 1: 1 by default. */
  alpha: number
}

export interface SimpleLightmapOptions extends FilterOptions {
  readonly lightMap: TextureLike
  readonly color?: ColorSource
  readonly alpha?: number
}

/**
 * The node's colours multiplied by a light, as pixi-filters'
 * `SimpleLightmapFilter` (its defaults, its shader): the light at each
 * pixel is the lightmap's colour there plus `color` times `alpha`, so
 * black in the map with no ambient light is darkness and white keeps
 * the picture.
 *
 *   const night = simpleLightmap({ lightMap: torchlight, color: 0x101030 })
 *   level.filters = [night]
 *   night.alpha = 0.5 // a darker night on the next draw
 */
export function simpleLightmap(
  options: SimpleLightmapOptions,
): SimpleLightmapFilter {
  const { lightMap, color = 0x000000, alpha = 1, ...settings } = options
  return { ...filterBase(settings), lightMap, color, alpha, make }
}

/** One pass, the lightmap as a sampler; no padding, as Pixi's. */
function make(night: SimpleLightmapFilter): FilterPlan {
  const uniforms = {
    uColor: rgb(night.color, 'glass', 'alpha'),
    uAlpha: night.alpha,
  }
  const samplers = { uMapTexture: night.lightMap }
  return { passes: [{ fragment: LIGHTMAP, uniforms, samplers }], padding: 0 }
}

/**
 * pixi-filters' simple lightmap fragment. Pixi fills `uDimensions` with
 * the input's frame size on every draw; here that is the area being
 * filtered, `uOutputFrame.zw`. The filter's texture rows run bottom up
 * and the lightmap's top down, as an image's: `flipY` reads the map the
 * right way up.
 */
const LIGHTMAP = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform sampler2D uMapTexture;
uniform vec3 uColor;
uniform float uAlpha;
uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
vec2 flipY(vec2 coord) {
  return vec2(coord.x, uOutputFrame.w * uInputSize.w - coord.y);
}
void main() {
  vec4 diffuseColor = texture(uTexture, vTextureCoord);
  vec2 lightCoord = (flipY(vTextureCoord) * uInputSize.xy) / uOutputFrame.zw;
  vec4 light = texture(uMapTexture, lightCoord);
  vec3 ambient = uColor.rgb * uAlpha;
  vec3 intensity = ambient + light.rgb;
  vec3 color = diffuseColor.rgb * intensity;
  finalColor = vec4(color, diffuseColor.a);
}`
