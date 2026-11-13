/**
 * A 2D affine transform `[a, b, c, d, tx, ty]`: a point (x, y) goes to
 * (a·x + c·y + tx, b·x + d·y + ty). Plain numbers, made fresh each draw.
 */
export type Matrix = readonly [number, number, number, number, number, number]

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]

/** What a node says about its own place: position, rotation in radians, scale. */
export interface Placement {
  readonly x: number
  readonly y: number
  readonly rotation: number
  readonly scaleX: number
  readonly scaleY: number
}

/** The node's own transform: scale, then rotate, then move. */
export function local({ x, y, rotation, scaleX, scaleY }: Placement): Matrix {
  const [cos, sin] = [Math.cos(rotation), Math.sin(rotation)]
  return [cos * scaleX, sin * scaleX, -sin * scaleY, cos * scaleY, x, y]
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
