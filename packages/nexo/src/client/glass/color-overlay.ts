import type { ColorSource, Filter, FilterPlan } from '../line/nodes'
import { rgb } from '../color/css'
import { filterBase, type FilterOptions } from './filter'

/** One colour laid over the picture, as pixi-filters' `ColorOverlayFilter`. */
export interface ColorOverlayFilter extends Filter {
  /** The colour, any `ColorSource` (opaque: its alpha goes in `alpha`): black by default. */
  color: ColorSource
  /** How much of it shows, 0 to 1: 1 by default. */
  alpha: number
}

export interface ColorOverlayOptions extends FilterOptions {
  readonly color?: ColorSource
  readonly alpha?: number
}

/**
 * The node in one colour, keeping its shape, as pixi-filters'
 * `ColorOverlayFilter` (its defaults, its shader): `alpha` 1 is the
 * colour alone, less shows the picture through.
 *
 *   const hit = colorOverlay({ color: 'white', alpha: 0.6 })
 *   enemy.filters = [hit]
 *   hit.alpha = 0 // the flash is over on the next draw
 */
export function colorOverlay(
  options: ColorOverlayOptions = {},
): ColorOverlayFilter {
  const { color = 0x000000, alpha = 1, ...settings } = options
  return { ...filterBase(settings), color, alpha, make }
}

/** One pass, no padding, as Pixi's. */
function make(hit: ColorOverlayFilter): FilterPlan {
  const uniforms = {
    uColor: rgb(hit.color, 'glass', 'alpha'),
    uAlpha: hit.alpha,
  }
  return { passes: [{ fragment: COLOR_OVERLAY, uniforms }], padding: 0 }
}

/** pixi-filters' colour overlay fragment. */
const COLOR_OVERLAY = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform vec3 uColor;
uniform float uAlpha;
void main(void) {
  vec4 c = texture(uTexture, vTextureCoord);
  finalColor = vec4(mix(c.rgb, uColor * c.a, uAlpha), c.a);
}`
