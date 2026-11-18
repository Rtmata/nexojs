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
  /** What the triangles were made from: the same shapes painted anew keep them. */
  readonly shape: Shape
}

/**
 * A fill's or stroke's geometry as its triangles were made: its path,
 * holes (as they were then: a cut adds to the fill's own list) and
 * stroke style, and where each run's triangles end in `positions`, with
 * the box a `local` paint spans over it.
 */
interface Shape {
  readonly kind: 'fill' | 'stroke'
  readonly path: readonly Command[]
  readonly holes: readonly (readonly Command[])[]
  readonly style: StrokeStyle | null
  readonly runs: readonly {
    readonly end: number
    readonly box: readonly [number, number, number, number]
  }[]
}

/**
 * The furthest a curve's segments stray from it on screen, in surface
 * pixels, unless the renderer or the node says otherwise (`curveTolerance`).
 */
export const DEFAULT_CURVE_TOLERANCE = 0.25

/** A curve tolerance is screen pixels above 0: checked where it is given, the renderer's, and on each use, the node's (a field that can change). */
export function checkedCurveTolerance(tolerance: number): number {
  if (Number.isFinite(tolerance) && tolerance > 0) return tolerance
  throw new RangeError(
    `island: curveTolerance is ${tolerance}; it's how far a curve's segments may stray from it, in screen pixels above 0 (${DEFAULT_CURVE_TOLERANCE} by default)`,
  )
}

/**
 * What was made for a node: for which version, and by how far its
 * segments may stray in its own pixels; and what was made before that
 * version, whose triangles the same shapes painted anew take again.
 */
const made = new WeakMap<
  Graphics,
  {
    version: number
    byTolerance: Map<number, Mesh[]>
    before: Map<number, Mesh[]> | null
  }
>()

/**
 * The node's triangles for its size on screen (`scale`), its curves
 * within the node's `curveTolerance`, or else `tolerance` (the
 * renderer's), in screen pixels. Made once per version, per doubling of
 * size and per tolerance, so a still shape costs nothing, a growing one
 * gets finer curves as it grows, and a new tolerance makes them again.
 * Each is kept until the shape changes: a draw at one size and a hit
 * test at another don't remake each other's. A fill or stroke whose
 * geometry is what it was in the version before, in the same place in
 * the list, keeps its triangles and only works out its paint again: a
 * gradient animated by erasing and drawing the same shape each frame
 * costs no triangulation.
 */
export function meshesOf(
  g: Graphics,
  scale: number,
  tolerance: number,
): Mesh[] {
  const onScreen = checkedCurveTolerance(g.curveTolerance ?? tolerance)
  // the next doubling up, never down: a node shown between two strays at most the tolerance, not √2 times it
  const bucket = 2 ** Math.ceil(Math.log2(Math.max(scale, 1e-6)))
  const own = onScreen / bucket // the same in the node's own pixels: equal ones make equal triangles
  let known = made.get(g)
  if (known?.version !== g.version) {
    const before = known?.byTolerance ?? null
    known = { version: g.version, byTolerance: new Map(), before }
    made.set(g, known)
  }
  const meshes = known.byTolerance.get(own)
  if (meshes) return meshes
  const before = known.before?.get(own)
  const fresh = g.drawn.map((drawn, i) => {
    const was = before?.[i]
    return was && sameShape(was.shape, drawn)
      ? repainted(was, drawn)
      : meshOf(drawn, own)
  })
  known.byTolerance.set(own, fresh)
  return fresh
}

/**
 * A fill's or a stroke's triangles, and where they read their paint. A
 * stroke is as Pixi v8.23 draws one: its width taken without its sign
 * (Pixi's line builder puts a negative half-width on the other side of
 * the path, the same band). A `local` gradient or texture spans the box
 * of each shape of the path on its own (each run from a move, or a
 * `rect`, `circle`…), as Pixi's: for a stroke, that box grown by the
 * width on every side, sign included, so a negative width shrinks it
 * and, past half the shape, turns the gradient around.
 */
function meshOf(drawn: Drawn, tolerance: number): Mesh {
  const contours = flatten(drawn.path, tolerance)
  const holes = drawn.kind === 'fill' ? holesOf(drawn, tolerance) : []
  const positions: number[] = []
  const runs: Shape['runs'][number][] = []
  for (const contour of contours) {
    const own =
      drawn.kind === 'stroke'
        ? strokeTriangles(
            contour.points,
            contour.closed,
            banded(drawn.style),
            tolerance,
          )
        : fillTriangles(contour.points, holesIn(contour, holes))
    for (const p of own) positions.push(p)
    // this shape's own box: a local paint is laid over it alone
    const [left, top, width, height] = boxOf([contour])
    const w = drawn.kind === 'stroke' ? drawn.style.width : 0
    const box = [left - w, top - w, width + 2 * w, height + 2 * w] as const
    runs.push({ end: positions.length, box })
  }
  const shape: Shape = {
    kind: drawn.kind,
    path: drawn.path,
    holes: drawn.kind === 'fill' ? [...drawn.holes] : [],
    style: drawn.kind === 'stroke' ? drawn.style : null,
    runs,
  }
  return repainted({ positions, shape }, drawn)
}

/** Triangles already made, with the colour and paint `drawn` gives them: where each point reads that paint, run by run. */
function repainted(
  made: Pick<Mesh, 'positions' | 'shape'>,
  drawn: Drawn,
): Mesh {
  const { positions, shape } = made
  const { color, paint } = drawn
  if (!paint) return { color, paint, positions, uvs: null, shape }
  const uvs: number[] = []
  let start = 0
  for (const { end, box } of shape.runs) {
    for (const uv of uvsOf(positions.slice(start, end), paint, box))
      uvs.push(uv)
    start = end
  }
  return { color, paint, positions, uvs, shape }
}

/** Whether `drawn` would make the triangles `shape` made: the same kind, path, holes and stroke style. */
function sameShape(shape: Shape, drawn: Drawn): boolean {
  if (shape.kind !== drawn.kind || !samePath(shape.path, drawn.path))
    return false
  if (drawn.kind === 'stroke') {
    const [a, b] = [shape.style!, drawn.style]
    return (
      a.width === b.width &&
      a.join === b.join &&
      a.cap === b.cap &&
      a.miterLimit === b.miterLimit
    )
  }
  return (
    shape.holes.length === drawn.holes.length &&
    shape.holes.every((hole, i) => samePath(hole, drawn.holes[i]!))
  )
}

/** Whether two paths are the same commands with the same numbers. */
function samePath(a: readonly Command[], b: readonly Command[]): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    const [x, y] = [a[i]!, b[i]!] as Record<string, unknown>[]
    if (x.op !== y.op) return false
    for (const key in x) if (x[key] !== y[key]) return false
  }
  return true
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

/**
 * The holes with a point inside this contour. Any point, not the first:
 * a hole touching the outline can start on its edge, which reads as
 * outside.
 */
function holesIn(outline: Contour, holes: Contour[]): number[][] {
  const within = ({ points }: Contour) => {
    for (let i = 0; i + 1 < points.length; i += 2)
      if (contains(outline.points, points[i]!, points[i + 1]!)) return true
    return false
  }
  return holes.filter(within).map((h) => h.points)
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
