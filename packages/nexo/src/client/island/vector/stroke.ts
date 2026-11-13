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
}

type Point = [number, number]

/**
 * A run of points as triangles `width` wide: a quad per segment, the
 * corners filled by the join, the open ends by the cap. Where a line
 * turns, the join goes on the outer side; overlaps on the inner side show
 * only with a see-through colour.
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
  const body = [
    ...segments(ends, closed, h),
    ...joins(ends, closed, style, tolerance),
  ]
  return round ? [...body, ...roundCaps(ends, h, tolerance)] : body
}

/** A quad per segment, and the closing one on a closed run. */
function segments(line: Point[], closed: boolean, h: number): number[] {
  const count = closed ? line.length : line.length - 1
  return Array.from({ length: count }, (_, i) =>
    segment(line[i]!, line[(i + 1) % line.length]!, h),
  ).flat()
}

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

/** One segment as two triangles. */
function segment(a: Point, b: Point, h: number): number[] {
  const [nx, ny] = normal(a, b, h)
  const [a1, a2, b1, b2] = [
    plus(a, nx, ny),
    plus(a, -nx, -ny),
    plus(b, nx, ny),
    plus(b, -nx, -ny),
  ]
  return [...a1, ...b1, ...b2, ...a1, ...b2, ...a2]
}

const plus = (p: Point, x: number, y: number): Point => [p[0] + x, p[1] + y]

/** The join at every corner: every point of a closed run, the inner ones of an open run. */
function joins(
  line: Point[],
  closed: boolean,
  style: StrokeStyle,
  tolerance: number,
): number[] {
  const n = line.length
  const corners = closed
    ? line.map((_, i) => i)
    : line.slice(1, -1).map((_, i) => i + 1)
  const around = (i: number) =>
    [line[(i - 1 + n) % n]!, line[i]!, line[(i + 1) % n]!] as const
  return corners.flatMap((i) => join(around(i), style, tolerance))
}

/** The gap on the outer side of the corner at b, filled as the style says. */
function join(
  [a, b, c]: readonly [Point, Point, Point],
  style: StrokeStyle,
  tolerance: number,
): number[] {
  const h = style.width / 2
  const turn = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
  if (Math.abs(turn) < 1e-12) return []
  const side = turn > 0 ? -1 : 1 // the outer side is against the turn
  const [n1, n2] = [normal(a, b, h * side), normal(b, c, h * side)]
  if (style.join === 'round') return fan(b, n1, n2, h, tolerance)
  const limit = style.miterLimit ?? 10
  const tip = style.join === 'bevel' ? undefined : miterTip(b, n1, n2, h, limit)
  return corner(b, plus(b, ...n1), plus(b, ...n2), tip)
}

/** The bevel's triangle, or two reaching out to the miter's tip. */
function corner(b: Point, outer1: Point, outer2: Point, tip?: Point): number[] {
  if (!tip) return [...b, ...outer1, ...outer2]
  return [...b, ...outer1, ...tip, ...b, ...tip, ...outer2]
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
  center: Point,
  from: Point,
  to: Point,
  h: number,
  tolerance: number,
): number[] {
  const start = Math.atan2(from[1], from[0])
  let sweep = Math.atan2(to[1], to[0]) - start
  if (sweep > Math.PI) sweep -= 2 * Math.PI
  if (sweep < -Math.PI) sweep += 2 * Math.PI
  return arcFan(center, h, start, sweep, tolerance)
}

function arcFan(
  center: Point,
  h: number,
  start: number,
  sweep: number,
  tolerance: number,
): number[] {
  const count = arcSegments(h, sweep, tolerance)
  const angle = (k: number) => start + (sweep * k) / count
  const at = (k: number): Point =>
    plus(center, h * Math.cos(angle(k)), h * Math.sin(angle(k)))
  return Array.from({ length: count }, (_, k) => [
    ...center,
    ...at(k),
    ...at(k + 1),
  ]).flat()
}

/** A half circle at each open end. */
function roundCaps(line: Point[], h: number, tolerance: number): number[] {
  const [first, second, last, before] = [
    line[0]!,
    line[1]!,
    line.at(-1)!,
    line.at(-2)!,
  ]
  return [
    ...halfCircle(first, second, h, tolerance),
    ...halfCircle(last, before, h, tolerance),
  ]
}

/** The half circle at `end`, on the side away from `toward`. */
function halfCircle(
  end: Point,
  toward: Point,
  h: number,
  tolerance: number,
): number[] {
  const [nx, ny] = normal(toward, end, 1)
  return arcFan(end, h, Math.atan2(ny, nx), -Math.PI, tolerance)
}
