import { apply, IDENTITY, inverse, local, times, type Matrix } from './matrix'
import type { Node } from './nodes'

/**
 * Where a scene point (in the space `root` sits in: scene pixels) is in
 * `node`'s own space, as Pixi's `toLocal`. `node` is found under `root`:
 * nodes are plain data and don't know their parent. With `from`, the
 * point is in that node's own space instead (also under `root`): a point
 * carried from one node to another.
 *
 *   const [x, y] = toLocal(card, [event.global[0], event.global[1]], { root: stage })
 *   const [hx, hy] = toLocal(hand, [0, 0], { root: stage, from: card }) // the card's origin, seen from the hand
 */
export function toLocal(
  node: Node,
  [x, y]: readonly [number, number],
  options: { readonly root: Node; readonly from?: Node },
): [number, number] {
  const { root, from } = options
  const [sx, sy] = from ? apply(worldOf(from, root), x, y) : [x, y]
  return apply(inverse(worldOf(node, root)), sx, sy)
}

/**
 * Where a point in `node`'s own space is in the scene (the space `root`
 * sits in), as Pixi's `toGlobal`.
 *
 *   const [x, y] = toGlobal(ship, [0, -20], { root: stage }) // the tip of its nose
 */
export function toGlobal(
  node: Node,
  [x, y]: readonly [number, number],
  options: { readonly root: Node },
): [number, number] {
  return apply(worldOf(node, options.root), x, y)
}

/** `node`'s transform to the scene: each one's from `root` down to it. */
function worldOf(node: Node, root: Node): Matrix {
  const path = pathTo(root, node)
  if (!path)
    throw new Error(
      "island: toLocal and toGlobal take a node under root; this one isn't there (add it, or pass the root it is under)",
    )
  return path.reduce((world, step) => times(world, local(step)), IDENTITY)
}

/** The nodes from `root` down to `node`, both included, or null if it isn't under it. */
export function pathTo(root: Node, node: Node): Node[] | null {
  if (root === node) return [root]
  if (root.kind !== 'group') return null
  for (const child of root.children) {
    const below = pathTo(child, node)
    if (below) return [root, ...below]
  }
  return null
}
