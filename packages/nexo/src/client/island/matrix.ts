import type { Placement } from '../line/nodes'

/**
 * A 2D affine transform `[a, b, c, d, tx, ty]`: a point (x, y) goes to
 * (a·x + c·y + tx, b·x + d·y + ty). Plain numbers, made fresh each draw.
 */
export type Matrix = readonly [number, number, number, number, number, number]

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]

/**
 * The node's own transform: scale and turn around its origin, then move.
 * The origin stays where it would be unturned: at (x + originX, y + originY).
 */
export function local(placement: Placement): Matrix {
  const { x, y, rotation, scaleX, scaleY } = placement
  const { originX: ox, originY: oy } = placement
  const [cos, sin] = [Math.cos(rotation), Math.sin(rotation)]
  const [a, b, c, d] = [cos * scaleX, sin * scaleX, -sin * scaleY, cos * scaleY]
  return [a, b, c, d, x + ox - (a * ox + c * oy), y + oy - (b * ox + d * oy)]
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
