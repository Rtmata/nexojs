import type { Filter, FilterPlan } from '../line/nodes'
import { blurPasses } from './blur'
import { filterBase, type FilterOptions } from './filter'
import { pairOf } from './point'

/** A soft glow from the node's own light, as pixi-filters' `BloomFilter`: change any field whenever you like. */
export interface BloomFilter extends Filter {
  /** How far the blur spreads, `[x, y]` in the filter's pixels (a number is both): `[2, 2]` by default. */
  strength: number | [number, number]
  /** The blur's passes each way: more is smoother and slower. 4 by default. */
  quality: number
  /** Texels the blur reads per pass: 5, 7, 9, 11, 13 or 15. 5 by default. */
  kernelSize: number
}

export interface BloomOptions extends FilterOptions {
  readonly strength?: number | readonly [number, number]
  readonly quality?: number
  readonly kernelSize?: number
}

/**
 * The node blurred, then laid over itself in `screen` mode, as
 * pixi-filters' `BloomFilter` (its defaults, `blur`'s passes): what is
 * bright spreads a glow around it, what is dark stays. No padding, as
 * pixi-filters': the glow stays inside the node's box.
 *
 *   const shine = bloom({ strength: 6 })
 *   marquee.filters = [shine]
 *   shine.strength = [10, 2] // wider than tall on the next draw
 */
export function bloom(options: BloomOptions = {}): BloomFilter {
  const { strength = 2, quality = 4, kernelSize = 5, ...settings } = options
  const fields = {
    strength: pairOf(strength, "bloom's strength"),
    quality,
    kernelSize,
  }
  return { ...filterBase(settings), ...fields, make }
}

/**
 * The blur's passes, then the screen: pixi-filters copies the input to
 * the output first and blends its last blur pass over it in `screen`
 * mode; here the blur comes first and a last pass does the same mix,
 * reading the input as `uFilterInput` (as many passes, the same
 * picture). No padding, as pixi-filters'.
 */
function make(shine: BloomFilter): FilterPlan {
  const strength = pairOf(shine.strength, "bloom's strength")
  const { quality, kernelSize } = shine
  const blurred = blurPasses(strength, quality, kernelSize, 'bloom')
  return { passes: [...blurred, { fragment: SCREEN }], padding: 0 }
}

/** Pixi's `screen` blend (one plus one minus the source, colour by colour), the blur over the node. */
const SCREEN = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform sampler2D uFilterInput;
void main(void) {
  vec4 blurred = texture(uTexture, vTextureCoord);
  vec4 node = texture(uFilterInput, vTextureCoord);
  finalColor = vec4(
    blurred.rgb + node.rgb * (1.0 - blurred.rgb),
    blurred.a + node.a * (1.0 - blurred.a)
  );
}`
