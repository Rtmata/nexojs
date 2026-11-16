import { rgb } from '../color/css'
import type { ColorSource } from '../line/nodes'

/**
 * The colour and alpha a node is drawn in: its parents' `tint` and
 * `alpha` and its own, multiplied down the tree, as Pixi's group colour.
 * Red, green, blue and alpha from 0 to 1, not premultiplied.
 */
export type Tint = readonly [number, number, number, number]

/** What the root's parent passes down: nothing changed. */
export const WHITE: Tint = [1, 1, 1, 1]

/**
 * A node's tint, from its parent's: its `tint` (opaque: its alpha is
 * `alpha`, so a colour with an alpha of its own throws, and so does a
 * fractional number) and its `alpha` multiplied in.
 *
 *   tintOf([1, 1, 1, 0.5], { tint: 0xff0000, alpha: 0.5 }) // [1, 0, 0, 0.25]
 */
export function tintOf(
  parent: Tint,
  node: { readonly tint: ColorSource; readonly alpha: number },
): Tint {
  const [r, g, b] = rgb(node.tint, 'island: tint', 'alpha') // a tint has no alpha: the node's own `alpha` is it
  const [pr, pg, pb, pa] = parent
  return [pr * r, pg * g, pb * b, pa * node.alpha]
}

/** As a quad's or a triangle's tint: premultiplied, as the backend takes colours. */
export function premultipliedTint([r, g, b, a]: Tint): Tint {
  return [r * a, g * a, b * a, a]
}
