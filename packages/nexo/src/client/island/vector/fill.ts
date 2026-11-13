/**
 * Filling a polygon with triangles by ear clipping: cut off, again and
 * again, a corner whose triangle holds no other point, until three are
 * left. Holes are first joined to the outline by a bridge (a cut from the
 * hole to a point of the outline that sees it), so the whole is one
 * outline to clip. Quadratic in the points: fine for drawn shapes, not
 * for a map of thousands of points.
 */

type Point = [number, number]

/** The triangles that fill `outline` minus `holes`, as `[x0, y0, x1, y1, …]`, three points each. */
export function fillTriangles(
  outline: readonly number[],
  holes: readonly (readonly number[])[] = [],
): number[] {
  let ring = oriented(points(outline), 1)
  for (const hole of [...holes]
    .map((h) => oriented(points(h), -1))
    .sort(byRightmost))
    ring = bridged(ring, hole)
  return clip(ring).flat(2)
}

function points(flat: readonly number[]): Point[] {
  const list: Point[] = []
  for (let i = 0; i + 1 < flat.length; i += 2) {
    const point: Point = [flat[i]!, flat[i + 1]!]
    if (!list.length || !same(list.at(-1)!, point)) list.push(point)
  }
  return list.length > 1 && same(list[0]!, list.at(-1)!)
    ? list.slice(0, -1)
    : list
}

const same = (a: Point, b: Point) => a[0] === b[0] && a[1] === b[1]

/** Twice the signed area: positive one way round, negative the other. */
export function signedArea(ring: readonly Point[]): number {
  let sum = 0
  for (let i = 0; i < ring.length; i++) {
    const [a, b] = [ring[i]!, ring[(i + 1) % ring.length]!]
    sum += a[0] * b[1] - b[0] * a[1]
  }
  return sum
}

/** The ring turning the way `sign` says: outlines one way, holes the other. */
function oriented(ring: Point[], sign: 1 | -1): Point[] {
  return Math.sign(signedArea(ring)) === sign || ring.length < 3
    ? ring
    : [...ring].reverse()
}

const rightmost = (ring: readonly Point[]) => Math.max(...ring.map((p) => p[0]))
const byRightmost = (a: readonly Point[], b: readonly Point[]) =>
  rightmost(b) - rightmost(a)

/**
 * The hole joined into the ring: from its rightmost point to the nearest
 * point of the ring the bridge doesn't cross, round the hole, and back.
 */
function bridged(ring: Point[], hole: Point[]): Point[] {
  if (hole.length < 3) return ring
  const start = hole.indexOf(hole.reduce((a, b) => (b[0] > a[0] ? b : a)))
  const target = visible(ring, hole[start]!)
  const around = [...hole.slice(start), ...hole.slice(0, start), hole[start]!]
  return [
    ...ring.slice(0, target + 1),
    ...around,
    ring[target]!,
    ...ring.slice(target + 1),
  ]
}

/** The ring's nearest point that a straight bridge from `from` reaches without crossing an edge. */
function visible(ring: readonly Point[], from: Point): number {
  const order = ring
    .map((_, i) => i)
    .sort((a, b) => distance(ring[a]!, from) - distance(ring[b]!, from))
  return order.find((i) => !crossesAny(ring, from, ring[i]!)) ?? order[0]!
}

const distance = (a: Point, b: Point) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2

function crossesAny(ring: readonly Point[], a: Point, b: Point): boolean {
  return ring.some((p, i) => crosses(a, b, p, ring[(i + 1) % ring.length]!))
}

/** Whether segments ab and cd cross at a point inside both (touching at an end doesn't count). */
function crosses(a: Point, b: Point, c: Point, d: Point): boolean {
  const [d1, d2] = [cross(c, d, a), cross(c, d, b)]
  const [d3, d4] = [cross(a, b, c), cross(a, b, d)]
  return d1 * d2 < 0 && d3 * d4 < 0
}

/** Which side of the line from a to b the point c is on: positive one way, negative the other. */
function cross(a: Point, b: Point, c: Point): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
}

/**
 * Cuts ears off the ring until it is one triangle. A corner that makes no
 * area (three points in a line, as a bridge leaves) is dropped without a
 * triangle; a ring with no ear left gives what it has.
 */
function clip(ring: Point[]): Point[][] {
  const left = [...ring]
  const triangles: Point[][] = []
  let [i, misses] = [0, 0]
  while (left.length > 3 && misses < left.length) {
    const cut = cutAt(left, i, triangles)
    misses = cut ? 0 : misses + 1
    i = cut ? Math.max(0, i - 1) % left.length : (i + 1) % left.length
  }
  const last = left.length === 3 && area(left) !== 0 ? [left] : []
  return [...triangles, ...last]
}

/** Takes the corner at `i` off when it is flat or an ear (an ear adds its triangle); says whether it did. */
function cutAt(ring: Point[], i: number, triangles: Point[][]): boolean {
  const flat = area(corner(ring, i)) === 0
  if (!flat && !isEar(ring, i)) return false
  if (!flat) triangles.push(corner(ring, i))
  ring.splice(i, 1)
  return true
}

const area = (t: readonly Point[]) => cross(t[0]!, t[1]!, t[2]!)

function corner(ring: readonly Point[], i: number): Point[] {
  const n = ring.length
  return [ring[(i - 1 + n) % n]!, ring[i]!, ring[(i + 1) % n]!]
}

/** A convex corner whose triangle has no other point of the ring inside it. */
function isEar(ring: readonly Point[], i: number): boolean {
  const triangle = corner(ring, i) as [Point, Point, Point]
  if (cross(...triangle) <= 0) return false
  const other = (p: Point) => !triangle.some((t) => same(t, p))
  return !ring.some((p) => other(p) && inside(...triangle, p))
}

function inside(a: Point, b: Point, c: Point, p: Point): boolean {
  return cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0
}
