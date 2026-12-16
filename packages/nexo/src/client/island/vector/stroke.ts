import { arcSegments } from './path'

/** How lines meet, and how open ones end: Canvas 2D's and SVG's words. */
export type Join = 'miter' | 'round' | 'bevel'
export type Cap = 'butt' | 'round' | 'square'

export interface StrokeStyle {
  readonly width: number
  readonly join?: Join
  readonly cap?: Cap
  /** A miter longer than this many half-widths becomes a bevel: 10 by default, as Canvas 2D. */
  readonly miterLimit?: number
  /**
   * One real pixel wide at any size, as Pixi's: `width`, `join`, `cap`
   * and `miterLimit` are left out (a smoothGraphics' keeps its `width`,
   * joins and caps, in CSS pixels). False by default.
   */
  readonly pixelLine?: boolean
  /**
   * Dashes along the line: `dash` long, `gap` apart, in the node's own
   * pixels (a `pixelLine`'s in CSS pixels, as its width), starting
   * again at each run of the path, as Pixi's DashLineShader. Drawn by
   * `smoothGraphics` alone, its edges smooth as the rest; a `dash` of 0
   * draws nothing, a `gap` of 0 the whole line.
   */
  readonly dash?: { readonly dash: number; readonly gap: number }
}

type Point = [number, number]

/**
 * A run of points as triangles `width` wide: a quad per segment, the
 * corners filled by the join, the open ends by the cap. Where a line
 * turns, the join goes on the outer side, and on the inner side both
 * segments end at the point where their inner edges cross, as Pixi
 * v8.23's single strip: every point is covered once, so a see-through
 * line is even at its joins. A corner whose inner crossing falls past
 * the shorter segment (a hairpin) keeps the plain ends, overlapping
 * there, as Pixi's does.
 */
export function strokeTriangles(
  flat: readonly number[],
  closed: boolean,
  style: StrokeStyle,
  tolerance: number,
): number[] {
  const line = distinct(flat, closed)
  if (line.length < 2) return []
  const ends = closed ? line : capped(line, style)
  const h = style.width / 2
  const round = !closed && style.cap === 'round'
  const inner = innerPoints(ends, closed, h)
  // every triangle goes into one list, its corners' x and y in turn
  const out: number[] = []
  {
    // a quad per segment, and the closing one on a closed run
    const count = closed ? ends.length : ends.length - 1
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % ends.length
      segment(out, ends[i]!, ends[j]!, h, inner[i]!, inner[j]!)
    }
  }
  {
    // the join at every corner: every point of a closed run, the inner ones of an open run
    const n = ends.length
    for (let i = closed ? 0 : 1; i < (closed ? n : n - 1); i++) {
      const [a, c] = [ends[(i - 1 + n) % n]!, ends[(i + 1) % n]!]
      join(out, [a, ends[i]!, c], style, tolerance, inner[i]!)
    }
  }
  if (round) roundCaps(out, ends, h, tolerance)
  return out
}

/**
 * A run of points as the segments a pixel line draws, `[x0, y0, x1, y1, …]`
 * a pair of points each, the closing one on a closed run; repeated points
 * taken out, as a stroke's.
 */
export function pixelSegments(
  flat: readonly number[],
  closed: boolean,
): number[] {
  const line = distinct(flat, closed)
  const out: number[] = []
  if (line.length < 2) return out
  const count = closed && line.length > 2 ? line.length : line.length - 1
  for (let i = 0; i < count; i++)
    put(out, line[i]!, line[(i + 1) % line.length]!)
  return out
}

/** Points' x and y, in turn, added to `out`. */
function put(out: number[], ...points: Point[]): void {
  for (const p of points) out.push(p[0], p[1])
}

/**
 * Where the inner edges of the two segments at each corner cross, or
 * null: at the ends of an open run, where the line goes straight on, and
 * where the crossing is further from the corner than the shorter
 * segment's inner diagonal (Pixi's `insideMiterOk`), which ending there
 * would turn inside out.
 */
function innerPoints(
  line: Point[],
  closed: boolean,
  h: number,
): (Point | null)[] {
  const n = line.length
  return line.map((b, i) => {
    if (!closed && (i === 0 || i === n - 1)) return null
    const [a, c] = [line[(i - 1 + n) % n]!, line[(i + 1) % n]!]
    const turn = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
    if (Math.abs(turn) < 1e-12) return null
    const side = turn > 0 ? 1 : -1 // the inner side is with the turn
    const [n1, n2] = [normal(a, b, h * side), normal(b, c, h * side)]
    const bisector = unit([0, 0], [n1[0] + n2[0], n1[1] + n2[1]])
    const cos = (bisector[0] * n1[0] + bisector[1] * n1[1]) / h
    if (cos <= 1e-9) return null
    const reach = h / cos
    const shorter = Math.min(lengthSq(a, b), lengthSq(b, c))
    if (reach * reach > shorter + h * h) return null
    return plus(b, bisector[0] * reach, bisector[1] * reach)
  })
}

const lengthSq = (a: Point, b: Point) => (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2

/** The points with repeats taken out (and the last, when it is the first again on a closed run). */
function distinct(flat: readonly number[], closed: boolean): Point[] {
  const list: Point[] = []
  for (let i = 0; i + 1 < flat.length; i += 2) {
    const p: Point = [flat[i]!, flat[i + 1]!]
    if (!list.length || !near(list.at(-1)!, p)) list.push(p)
  }
  return closed && list.length > 2 && near(list[0]!, list.at(-1)!)
    ? list.slice(0, -1)
    : list
}

const near = (a: Point, b: Point) =>
  Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9

/** A square cap moves each open end out by half the width; butt and round leave them. */
function capped(line: Point[], style: StrokeStyle): Point[] {
  if (style.cap !== 'square') return line
  const h = style.width / 2
  return [
    moved(line[0]!, line[1]!, h),
    ...line.slice(1, -1),
    moved(line.at(-1)!, line.at(-2)!, h),
  ]
}

/** `end` moved `by` away from `toward`. */
function moved(end: Point, toward: Point, by: number): Point {
  const [dx, dy] = unit(toward, end)
  return [end[0] + dx * by, end[1] + dy * by]
}

function unit(from: Point, to: Point): Point {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1
  return [(to[0] - from[0]) / length, (to[1] - from[1]) / length]
}

/** The left-hand normal of the segment from a to b, `h` long. */
function normal(a: Point, b: Point, h: number): Point {
  const [dx, dy] = unit(a, b)
  return [-dy * h, dx * h]
}

/** One segment as two triangles; a corner's inner point, if it has one, takes the place of the offset on its side. */
function segment(
  out: number[],
  a: Point,
  b: Point,
  h: number,
  innerA: Point | null,
  innerB: Point | null,
): void {
  const [nx, ny] = normal(a, b, h)
  // which side an inner point is on: the left-hand normal's, or the other
  const left = (p: Point, from: Point) =>
    (p[0] - from[0]) * nx + (p[1] - from[1]) * ny > 0
  let [a1, a2, b1, b2] = [
    plus(a, nx, ny),
    plus(a, -nx, -ny),
    plus(b, nx, ny),
    plus(b, -nx, -ny),
  ]
  if (innerA) left(innerA, a) ? (a1 = innerA) : (a2 = innerA)
  if (innerB) left(innerB, b) ? (b1 = innerB) : (b2 = innerB)
  put(out, a1, b1, b2, a1, b2, a2)
}

const plus = (p: Point, x: number, y: number): Point => [p[0] + x, p[1] + y]

/**
 * The gap on the outer side of the corner at b, filled as the style
 * says, from the corner's inner point where the segments end there (the
 * gap then reaches it), or from b.
 */
function join(
  out: number[],
  [a, b, c]: readonly [Point, Point, Point],
  style: StrokeStyle,
  tolerance: number,
  inner: Point | null,
): void {
  const h = style.width / 2
  const turn = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
  if (Math.abs(turn) < 1e-12) return
  const side = turn > 0 ? -1 : 1 // the outer side is against the turn
  const [n1, n2] = [normal(a, b, h * side), normal(b, c, h * side)]
  const [outer1, outer2] = [plus(b, ...n1), plus(b, ...n2)]
  if (style.join === 'round') {
    // the two triangles from the inner point up to the arc's centre
    if (inner) put(out, inner, outer1, b, inner, b, outer2)
    fan(out, b, n1, n2, h, tolerance)
    return
  }
  const limit = style.miterLimit ?? 10
  const tip = style.join === 'bevel' ? undefined : miterTip(b, n1, n2, h, limit)
  // the bevel's triangle, or two reaching out to the miter's tip
  const from = inner ?? b
  if (tip) put(out, from, outer1, tip, from, tip, outer2)
  else put(out, from, outer1, outer2)
}

/** Where the two outer edges meet, if within the limit; else none (a bevel then). */
function miterTip(
  b: Point,
  n1: Point,
  n2: Point,
  h: number,
  limit: number,
): Point | undefined {
  const bisector = unit([0, 0], [n1[0] + n2[0], n1[1] + n2[1]])
  const cos = (bisector[0] * n1[0] + bisector[1] * n1[1]) / h
  if (cos <= 0 || 1 / cos > limit) return undefined
  return plus(b, (bisector[0] * h) / cos, (bisector[1] * h) / cos)
}

/** Triangles from `center` round the arc from one offset to the other. */
function fan(
  out: number[],
  center: Point,
  from: Point,
  to: Point,
  h: number,
  tolerance: number,
): void {
  const start = Math.atan2(from[1], from[0])
  let sweep = Math.atan2(to[1], to[0]) - start
  if (sweep > Math.PI) sweep -= 2 * Math.PI
  if (sweep < -Math.PI) sweep += 2 * Math.PI
  arcFan(out, center, h, start, sweep, tolerance)
}

function arcFan(
  out: number[],
  center: Point,
  h: number,
  start: number,
  sweep: number,
  tolerance: number,
): void {
  const count = arcSegments(h, sweep, tolerance)
  const angle = (k: number) => start + (sweep * k) / count
  const at = (k: number): Point =>
    plus(center, h * Math.cos(angle(k)), h * Math.sin(angle(k)))
  for (let k = 0; k < count; k++) put(out, center, at(k), at(k + 1))
}

/** A half circle at each open end, on the side away from the line. */
function roundCaps(
  out: number[],
  line: Point[],
  h: number,
  tolerance: number,
): void {
  for (const [end, toward] of [
    [line[0]!, line[1]!],
    [line.at(-1)!, line.at(-2)!],
  ]) {
    const [nx, ny] = normal(toward!, end!, 1)
    arcFan(out, end!, h, Math.atan2(ny, nx), -Math.PI, tolerance)
  }
}
