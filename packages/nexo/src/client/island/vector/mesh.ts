import { uvsOf, type Paint } from '../fills'
import type { Color, Drawn, Graphics } from '../graphics'
import { fillTriangles } from './fill'
import { flatten, type Command, type Contour } from './path'
import { strokeTriangles, type StrokeStyle } from './stroke'

/** One fill's or stroke's triangles, in the node's own pixels; where each point reads its paint, if it has one. */
export interface Mesh {
  readonly positions: number[]
  readonly color: Color
  readonly paint: Paint | null
  readonly uvs: number[] | null
}

/** The furthest a curve's segments stray from it on screen, in surface pixels. */
const SCREEN_TOLERANCE = 0.25

/** What was made for a node: for which version, and by size on screen. */
const made = new WeakMap<
  Graphics,
  { version: number; byBucket: Map<number, Mesh[]> }
>()

/**
 * The node's triangles for its size on screen (`scale`): made once per
 * version and per doubling of size, so a still shape costs nothing and a
 * growing one gets finer curves as it grows. Each size is kept until the
 * shape changes: a draw at one and a hit test at another don't remake
 * each other's.
 */
export function meshesOf(g: Graphics, scale: number): Mesh[] {
  const bucket = 2 ** Math.round(Math.log2(Math.max(scale, 1e-6)))
  let known = made.get(g)
  if (known?.version !== g.version) {
    known = { version: g.version, byBucket: new Map() }
    made.set(g, known)
  }
  const meshes = known.byBucket.get(bucket)
  if (meshes) return meshes
  const fresh = g.drawn.map((drawn) => meshOf(drawn, SCREEN_TOLERANCE / bucket))
  known.byBucket.set(bucket, fresh)
  return fresh
}

/**
 * A fill's or a stroke's triangles, and where they read their paint. A
 * stroke is as Pixi v8.23 draws one: its width taken without its sign
 * (Pixi's line builder puts a negative half-width on the other side of
 * the path, the same band), and a `local` gradient spans the path's box
 * grown by the width on every side, sign included, so a negative width
 * shrinks it and, past half the shape, turns the gradient around.
 */
function meshOf(drawn: Drawn, tolerance: number): Mesh {
  const contours = flatten(drawn.path, tolerance)
  const shape =
    drawn.kind === 'stroke'
      ? (c: Contour) =>
          strokeTriangles(c.points, c.closed, banded(drawn.style), tolerance)
      : (c: Contour) =>
          fillTriangles(c.points, holesIn(c, holesOf(drawn, tolerance)))
  const positions = contours.flatMap(shape)
  const { color, paint } = drawn
  let uvs: number[] | null = null
  if (paint && drawn.kind === 'stroke') {
    const [left, top, width, height] = boxOf(contours)
    const w = drawn.style.width
    const grown = [left - w, top - w, width + 2 * w, height + 2 * w] as const
    uvs = uvsOf(positions, paint, grown)
  } else if (paint) uvs = uvsOf(positions, paint)
  return { color, paint, positions, uvs }
}

/** The style with its width's sign dropped: the band it covers either way. */
const banded = (style: StrokeStyle): StrokeStyle => ({
  ...style,
  width: Math.abs(style.width),
})

/** The box around every point of the contours, `[left, top, width, height]`. */
function boxOf(contours: readonly Contour[]): [number, number, number, number] {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const { points } of contours)
    for (let i = 0; i < points.length; i += 2) {
      left = Math.min(left, points[i]!)
      right = Math.max(right, points[i]!)
      top = Math.min(top, points[i + 1]!)
      bottom = Math.max(bottom, points[i + 1]!)
    }
  return [left, top, right - left, bottom - top]
}

function holesOf(
  drawn: Extract<Drawn, { kind: 'fill' }>,
  tolerance: number,
): Contour[] {
  return drawn.holes.flatMap((h) => flatten(h, tolerance))
}

/** The holes whose first point lies inside this contour. */
function holesIn(outline: Contour, holes: Contour[]): number[][] {
  return holes
    .filter((h) => contains(outline.points, h.points[0]!, h.points[1]!))
    .map((h) => h.points)
}

/** Whether (x, y) is inside the polygon, by counting edge crossings. */
export function contains(
  points: readonly number[],
  x: number,
  y: number,
): boolean {
  let inside = false
  for (let i = 0, j = points.length - 2; i < points.length; j = i, i += 2)
    if (crossing(points, i, j, x, y)) inside = !inside
  return inside
}

/** Whether the edge from point j to point i crosses the ray going right from (x, y). */
function crossing(
  points: readonly number[],
  i: number,
  j: number,
  x: number,
  y: number,
): boolean {
  const [xi, yi, xj, yj] = [
    points[i]!,
    points[i + 1]!,
    points[j]!,
    points[j + 1]!,
  ]
  return yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi
}

export type { Command }
