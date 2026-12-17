import type { ColorSource, Filter, FilterPlan } from '../line/nodes'
import { filterBase, type FilterOptions } from './filter'
import { rgb } from '../color/css'

/** Colours swapped for others, as pixi-filters' `MultiColorReplaceFilter`: change any field whenever you like. */
export interface MultiColorReplaceFilter extends Filter {
  /** Pairs `[from, to]`, each any `ColorSource`: red to blue by default. */
  replacements: [ColorSource, ColorSource][]
  /** How near a colour must be to `from` to be swapped, 0 to 1: 0.05 by default. */
  tolerance: number
  /** How many pairs the shader has room for, a whole number from 1: the number given at first by default, 1 if none. */
  maxColors: number
}

export interface MultiColorReplaceOptions extends FilterOptions {
  readonly replacements?: readonly (readonly [ColorSource, ColorSource])[]
  readonly tolerance?: number
  readonly maxColors?: number
}

/**
 * Each colour near one of `replacements`' first colours turned into its
 * second, as pixi-filters' `MultiColorReplaceFilter` (its defaults, its
 * shader): a palette swap.
 *
 *   const team = multiColorReplace({ replacements: [[0xff0000, 'royalblue']], maxColors: 4 })
 *   player.filters = [team]
 *   team.replacements.push([0xffff00, 'white']) // room for 4
 */
export function multiColorReplace(
  options: MultiColorReplaceOptions = {},
): MultiColorReplaceFilter {
  const {
    replacements = [[0xff0000, 0x0000ff]],
    tolerance = 0.05,
    ...rest
  } = options
  const { maxColors = Math.max(1, replacements.length), ...settings } = rest
  const pairs = replacements.map(([from, to]): [ColorSource, ColorSource] => [
    from,
    to,
  ])
  return {
    ...filterBase(settings),
    replacements: pairs,
    tolerance,
    maxColors,
    make,
  }
}

/**
 * One pass, the shader sized for `maxColors` pairs as pixi-filters
 * writes it; after the last pair a red of -1 stops the shader's loop.
 * No padding.
 */
function make(team: MultiColorReplaceFilter): FilterPlan {
  const { replacements, maxColors } = team
  if (!Number.isInteger(maxColors) || maxColors < 1)
    throw new Error(
      `glass: multiColorReplace's maxColors is ${maxColors}; write a whole number, 1 or more`,
    )
  if (replacements.length > maxColors)
    throw new Error(
      `glass: multiColorReplace has ${replacements.length} replacements but room for maxColors ${maxColors}: raise maxColors`,
    )
  const originals = Array<number>(maxColors * 3).fill(0)
  const targets = Array<number>(maxColors * 3).fill(0)
  replacements.forEach(([from, to], i) => {
    originals.splice(i * 3, 3, ...rgb(from, 'glass'))
    targets.splice(i * 3, 3, ...rgb(to, 'glass'))
  })
  if (replacements.length < maxColors) originals[replacements.length * 3] = -1
  const uniforms = {
    uOriginalColors: originals,
    uTargetColors: targets,
    uTolerance: team.tolerance,
  }
  return {
    passes: [{ fragment: MULTI_COLOR_REPLACE(maxColors), uniforms }],
    padding: 0,
  }
}

/** pixi-filters' fragment: the first pair near enough wins; the difference to it is kept, so shading stays. */
const MULTI_COLOR_REPLACE = (maxColors: number) => `in vec2 vTextureCoord;
out vec4 finalColor;
const int MAX_COLORS = ${maxColors.toFixed(0)};
uniform sampler2D uTexture;
uniform vec3 uOriginalColors[MAX_COLORS];
uniform vec3 uTargetColors[MAX_COLORS];
uniform float uTolerance;
void main(void) {
  finalColor = texture(uTexture, vTextureCoord);
  float alpha = finalColor.a;
  if (alpha < 0.0001) return;
  vec3 color = finalColor.rgb / alpha;
  for (int i = 0; i < MAX_COLORS; i++) {
    vec3 origColor = uOriginalColors[i];
    if (origColor.r < 0.0) break;
    vec3 colorDiff = origColor - color;
    if (length(colorDiff) < uTolerance) {
      vec3 targetColor = uTargetColors[i];
      finalColor = vec4((targetColor + colorDiff) * alpha, alpha);
      return;
    }
  }
}`
