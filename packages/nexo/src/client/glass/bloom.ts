import type { Filter, FilterPlan } from '../line/nodes'
import { blurPasses } from './blur'
import { filterBase, type FilterOptions } from './filter'
import { pairOf } from './point'

/** A soft glow from the node's own light, as pixi-filters' `BloomFilter`: change any field whenever you like. */
export interface BloomFilter extends Filter {
  /** How far the blur spreads, `[x, y]` in scene pixels (a number is both): `[2, 2]` by default. */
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
 * A glow around what is bright, as pixi-filters' `BloomFilter` (its
 * defaults, `blur`'s passes): the node is drawn as it is, and its blur
 * is laid over it and over whatever is below it in `screen` mode, so the
 * halo only lightens, the background included. No padding, as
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
 * The node untouched, and the blur's passes as `screened`: the renderer
 * lays the blur over the drawn node and what is below it with the GPU's
 * `screen` blend. pixi-filters screens it over the node alone, inside
 * the filter, and draws that normally, so over a background its halo
 * darkened what it covered. No padding, as pixi-filters'.
 */
function make(shine: BloomFilter): FilterPlan {
  const strength = pairOf(shine.strength, "bloom's strength")
  const { quality, kernelSize } = shine
  const blurred = blurPasses(strength, quality, kernelSize, 'bloom')
  return { passes: [], screened: blurred, padding: 0 }
}
