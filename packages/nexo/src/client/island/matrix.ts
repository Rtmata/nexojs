import type { Common } from './nodes'

/**
 * A 2D affine transform `[a, b, c, d, tx, ty]`: a point (x, y) goes to
 * (a·x + c·y + tx, b·x + d·y + ty). Plain numbers, made fresh each draw.
 */
export type Matrix = readonly [number, number, number, number, number, number]

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]

/**
 * The node's own transform: scale, slant and turn around its origin, then
 * move. The origin stays where it would be unturned: at (x + originX,
 * y + originY). The pivot is a point of its own placed at x, y: the
 * node moves by it and turns around it, as Pixi's (with both, its
 * `updateLocalTransform`). Slanting turns each axis on its own, as Pixi's
 * skew: the x axis by `rotation + skewY`, the y axis by `rotation - skewX`.
 */
export function local(node: Common): Matrix {
  const { x, y, rotation, scaleX, scaleY, skewX, skewY } = node
  const { originX: ox, originY: oy } = node
  const [kx, ky] = [ox + node.pivotX, oy + node.pivotY] // the point that goes through the turn: origin and pivot
  // plain numbers, not pairs: a draw makes one of these for every node, every frame
  const a = Math.cos(rotation + skewY) * scaleX
  const b = Math.sin(rotation + skewY) * scaleX
  const c = -Math.sin(rotation - skewX) * scaleY
  const d = Math.cos(rotation - skewX) * scaleY
  return [a, b, c, d, x + ox - (a * kx + c * ky), y + oy - (b * kx + d * ky)]
}

/** `child` seen through `parent`: the parent's transform applied after the child's. */
export function times(parent: Matrix, child: Matrix): Matrix {
  const [a, b, c, d, tx, ty] = parent
  const [e, f, g, h, ux, uy] = child
  return [
    a * e + c * f,
    b * e + d * f,
    a * g + c * h,
    b * g + d * h,
    a * ux + c * uy + tx,
    b * ux + d * uy + ty,
  ]
}

/** Where a point lands. */
export function apply(
  [a, b, c, d, tx, ty]: Matrix,
  x: number,
  y: number,
): [number, number] {
  return [a * x + c * y + tx, b * x + d * y + ty]
}

/** The transform that undoes `matrix`: a point it moved goes back where it was. */
export function inverse([a, b, c, d, tx, ty]: Matrix): Matrix {
  const det = a * d - b * c
  const [ia, ib, ic, id] = [d / det, -b / det, -c / det, a / det]
  return [ia, ib, ic, id, -(ia * tx + ic * ty), -(ib * tx + id * ty)]
}

/** How much the transform grows a length on screen: the square root of its area factor. */
export function scaleOf([a, b, c, d]: Matrix): number {
  return Math.sqrt(Math.abs(a * d - b * c))
}

/** Every point of `positions` (`[x0, y0, x1, y1, …]`) where `world` puts it. */
export function moved(positions: readonly number[], world: Matrix): number[] {
  const [a, b, c, d, tx, ty] = world
  const out = new Array<number>(positions.length)
  for (let i = 0; i < positions.length; i += 2) {
    // written in place, not through `apply`: a pair per point, every frame, is most of a shape's draw
    const x = positions[i]!
    const y = positions[i + 1]!
    out[i] = a * x + c * y + tx
    out[i + 1] = b * x + d * y + ty
  }
  return out
}
