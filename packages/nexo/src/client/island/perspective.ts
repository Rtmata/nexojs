import type { Triangles } from './triangles'

/** The perspective map from the unit square to four corners: (u, v) → (x, y). */
export type Homography = (u: number, v: number) => [number, number]

/**
 * Puts a `bendable` on four corners `[x0, y0, …, x3, y3]` (top-left,
 * top-right, bottom-right, bottom-left, in the node's pixels) with
 * perspective: every grid point is placed by the map from the square to
 * the corners, so the texture foreshortens as a card held at an angle.
 * The finer the grid, the truer between its points.
 *
 *   pinCorners(card, [10, 20, 190, 40, 170, 140, 30, 120])
 */
export function pinCorners(node: Triangles, corners: readonly number[]): void {
  checkPinnable(node, corners)
  const map = homography(corners)
  for (let i = 0; i < node.uvs.length; i += 2) {
    const [x, y] = map(node.uvs[i]!, node.uvs[i + 1]!)
    node.positions[i] = x
    node.positions[i + 1] = y
  }
}

function checkPinnable(node: Triangles, corners: readonly number[]): void {
  if (!node.grid)
    throw new Error(
      "island: pinCorners places a bendable's grid; this node isn't one",
    )
  if (corners.length !== 8)
    throw new Error('island: pinCorners takes four corners, eight numbers')
}

/**
 * The square-to-quad map (Heckbert, "Fundamentals of Texture Mapping",
 * 1989): (0,0), (1,0), (1,1), (0,1) go to the four corners exactly.
 */
export function homography(corners: readonly number[]): Homography {
  const [x0, y0, x1, y1, x2, y2, x3, y3] = corners as Eight
  const [g, h] = projective(corners as Eight)
  const [a, b] = [x1 - x0 + g * x1, x3 - x0 + h * x3]
  const [d, e] = [y1 - y0 + g * y1, y3 - y0 + h * y3]
  return (u, v) => {
    const w = g * u + h * v + 1
    return [(a * u + b * v + x0) / w, (d * u + e * v + y0) / w]
  }
}

type Eight = [number, number, number, number, number, number, number, number]

/** The two terms that make the map a perspective one (both 0 for a parallelogram). */
function projective([x0, y0, x1, y1, x2, y2, x3, y3]: Eight): [number, number] {
  const [dx1, dx2, dx3] = [x1 - x2, x3 - x2, x0 - x1 + x2 - x3]
  const [dy1, dy2, dy3] = [y1 - y2, y3 - y2, y0 - y1 + y2 - y3]
  const det = dx1 * dy2 - dx2 * dy1
  return [(dx3 * dy2 - dx2 * dy3) / det, (dx1 * dy3 - dx3 * dy1) / det]
}
