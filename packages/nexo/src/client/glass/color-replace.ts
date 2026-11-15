import type { ColorSource, Filter, FilterPlan } from '../line/nodes'
import { rgb } from '../color/css'
import { filterBase, type FilterOptions } from './filter'

/** One colour swapped for another, as pixi-filters' `ColorReplaceFilter`. */
export interface ColorReplaceFilter extends Filter {
  /** The colour replaced, any `ColorSource`: red by default. */
  originalColor: ColorSource
  /** What it becomes, any `ColorSource`: black by default. */
  targetColor: ColorSource
  /** How far a colour may be from `originalColor` and still be replaced (lower is more exact): 0.4 by default. */
  tolerance: number
}

export interface ColorReplaceOptions extends FilterOptions {
  readonly originalColor?: ColorSource
  readonly targetColor?: ColorSource
  readonly tolerance?: number
}

/**
 * Colours near `originalColor` replaced by `targetColor`, as
 * pixi-filters' `ColorReplaceFilter` (its defaults, its shader): a
 * replaced colour keeps how far it was from the original, so shading
 * survives.
 *
 *   const team = colorReplace({ originalColor: 0xff0000, targetColor: 'royalblue' })
 *   player.filters = [team]
 *   team.tolerance = 0.2 // stricter on the next draw
 */
export function colorReplace(
  options: ColorReplaceOptions = {},
): ColorReplaceFilter {
  const { originalColor = 0xff0000, targetColor = 0x000000, ...rest } = options
  const { tolerance = 0.4, ...settings } = rest
  const fields = { originalColor, targetColor, tolerance }
  return { ...filterBase(settings), ...fields, make }
}

/** One pass, no padding, as Pixi's. */
function make(team: ColorReplaceFilter): FilterPlan {
  const uniforms = {
    uOriginalColor: rgb(team.originalColor, 'glass'),
    uTargetColor: rgb(team.targetColor, 'glass'),
    uTolerance: team.tolerance,
  }
  return { passes: [{ fragment: COLOR_REPLACE, uniforms }], padding: 0 }
}

/** pixi-filters' colour replace fragment, comparing colours un-premultiplied. */
const COLOR_REPLACE = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform vec3 uOriginalColor;
uniform vec3 uTargetColor;
uniform float uTolerance;
void main(void) {
  vec4 c = texture(uTexture, vTextureCoord);
  vec3 colorDiff = uOriginalColor - (c.rgb / max(c.a, 0.0000000001));
  float colorDistance = length(colorDiff);
  float doReplace = step(colorDistance, uTolerance);
  finalColor = vec4(mix(c.rgb, (uTargetColor + colorDiff) * c.a, doReplace), c.a);
}`
