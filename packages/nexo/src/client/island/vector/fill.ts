/**
 * Filling a polygon with triangles by ear clipping: cut off, again and
 * again, a corner whose triangle holds no other point, until three are
 * left. Holes are first joined to the outline by a bridge (a cut from the
 * hole to a point of the outline that sees it), so the whole is one
 * outline to clip. Holes may touch the outline and each other, at a
 * point or along a side, as earcut (Pixi's) allows. Quadratic in the
 * points or worse: fine for drawn shapes, not for a map of thousands of
 * points. A convex outline without holes, the most drawn (rectangles,
 * circles, rounded boxes), skips all that: it is cut as a fan from its
 * first corner, in one pass, as Pixi does. Any other is first checked
 * for crossing itself (each pair of edges, those apart side to side or
 * up and down passed at once); one that does is cut where it crosses
 * (crossing.ts) into the outlines of what `rule` fills.
 */

import { edgesMeet, filledShapes, type FillRule } from './crossing'

type Point = [number, number]

/** The triangles that fill `outline` minus `holes`, as `[x0, y0, x1, y1, …]`, three points each; where the outline crosses itself, what `rule` fills. */
export function fillTriangles(
  outline: readonly number[],
  holes: readonly (readonly number[])[] = [],
  rule: FillRule = 'nonzero',
): number[] {
  const ring = oriented(points(outline), 1)
  if (!holes.length && convex(ring)) return fan(ring)
  // one that crosses or touches itself is first cut there, into outlines that don't
  if (edgesMeet([ring]))
    return crossedShapes(outline, holes, rule).flatMap((shape) =>
      earClipped(oriented(points(shape.outline), 1), shape.holes),
    )
  return earClipped(ring, holesInside(outline, holes))
}

/** The holes with a point inside the outline: any point, not the first, as a hole touching the outline can start on its edge. */
export function holesInside(
  outline: readonly number[],
  holes: readonly (readonly number[])[],
): (readonly number[])[] {
  if (holes.length === 0) return []
  const ring = points(outline)
  return holes.filter((hole) => points(hole).some((p) => encloses(ring, p)))
}

/** A piece of a fill: an outline, the holes to cut out of it, and the rule its outline is filled by. */
export interface FillPiece {
  readonly outline: readonly number[]
  readonly holes: readonly (readonly number[])[]
  readonly rule: FillRule
}

/**
 * A fill's contours, `holes` cut out, in groups, as Canvas 2D and SVG
 * fill a path: a contour whose box touches no other contour's is a group
 * alone, filled as it is with the holes in its box; contours whose boxes
 * touch, one to the next, are cut together where they meet (crossing.ts)
 * into outlines that don't, kept by `rule`, so shapes that overlap are
 * filled once, or not at all where `evenodd` says. Each group: its
 * contours, by index, in the order they come, and the pieces to fill.
 */
export function fillGroups(
  contours: readonly (readonly number[])[],
  holes: readonly (readonly number[])[],
  rule: FillRule,
): { members: number[]; pieces: FillPiece[] }[] {
  // one shape, the most drawn: nothing to group (fillTriangles keeps the holes inside it)
  if (contours.length === 1)
    return [{ members: [0], pieces: [{ outline: contours[0]!, holes, rule }] }]
  // the groups: contours joined while their boxes touch
  const boxes = contours.map(boxOf)
  const leader = contours.map((_, i) => i)
  const leaderOf = (i: number): number =>
    leader[i] === i ? i : (leader[i] = leaderOf(leader[i]!))
  for (let i = 0; i < contours.length; i++)
    for (let j = i + 1; j < contours.length; j++)
      if (touch(boxes[i]!, boxes[j]!)) leader[leaderOf(i)] = leaderOf(j)
  const byLeader = new Map<number, number[]>()
  contours.forEach((_, i) => {
    const members = byLeader.get(leaderOf(i)) ?? []
    byLeader.set(leaderOf(i), [...members, i])
  })
  return [...byLeader.values()].map((members) => {
    const box = members.map((i) => boxes[i]!).reduce(around)
    const inBox = holes.filter((hole) => touch(boxOf(hole), box))
    if (members.length === 1)
      return {
        members,
        pieces: [
          {
            outline: contours[members[0]!]!,
            holes: inBox,
            rule,
          },
        ],
      }
    const shapes = filledShapes(
      members.map((i) => points(contours[i]!)),
      rule,
      inBox.map(points),
    )
    // cut where they meet, the outlines don't cross: any rule fills them alike
    const pieces = shapes.map((shape) => ({
      outline: shape.outline.flat(),
      holes: shape.holes.map((hole) => hole.flat()),
      rule: 'nonzero' as const,
    }))
    return { members, pieces }
  })
}

type Box = readonly [left: number, top: number, right: number, bottom: number]

function boxOf(flat: readonly number[]): Box {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity]
  for (let i = 0; i + 1 < flat.length; i += 2) {
    left = Math.min(left, flat[i]!)
    right = Math.max(right, flat[i]!)
    top = Math.min(top, flat[i + 1]!)
    bottom = Math.max(bottom, flat[i + 1]!)
  }
  return [left, top, right, bottom]
}

const touch = (a: Box, b: Box) =>
  a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3]
const around = (a: Box, b: Box): Box => [
  Math.min(a[0], b[0]),
  Math.min(a[1], b[1]),
  Math.max(a[2], b[2]),
  Math.max(a[3], b[3]),
]

/** Ear clipping's triangles for a ring turning the positive way and its holes, joined first by bridges. */
function earClipped(
  outline: Point[],
  holes: readonly (readonly number[])[],
): number[] {
  let ring = outline
  const inner = holes.map((h) => oriented(points(h), -1)).sort(byRightmost)
  inner.forEach((hole, i) => (ring = bridged(ring, hole, inner.slice(i + 1))))
  return clip(ring).flat(2)
}

/**
 * For an outline that crosses or touches itself, what `rule` fills as
 * outlines that don't, each with the holes inside it (those the crossing
 * leaves and those in `holes`).
 */
export function crossedShapes(
  outline: readonly number[],
  holes: readonly (readonly number[])[],
  rule: FillRule,
): { outline: number[]; holes: number[][] }[] {
  const shapes = filledShapes([points(outline)], rule, holes.map(points))
  return shapes.map((shape) => ({
    outline: shape.outline.flat(),
    holes: shape.holes.map((hole) => hole.flat()),
  }))
}

/**
 * Whether an outline (`[x0, y0, …]`, either way round) is convex, as
 * `convex` says; a corner turning the other way by no more than
 * `tolerance` (twice its triangle's area) counts as straight.
 */
export function isConvex(outline: readonly number[], tolerance = 0): boolean {
  return convex(oriented(points(outline), 1), tolerance)
}

/** Ear clipping's triangles for an outline known not to cross or touch itself, and the holes inside it. */
export function simpleTriangles(
  outline: readonly number[],
  holes: readonly (readonly number[])[],
): number[] {
  return earClipped(oriented(points(outline), 1), holesInside(outline, holes))
}

/**
 * Whether a ring that turns the positive way is convex: every corner
 * turns that way (or by no more than `tolerance` the other), and it goes
 * round once (its steps across change direction twice), so a star drawn
 * in one stroke, whose corners all turn the same way, isn't.
 */
function convex(ring: readonly Point[], tolerance = 0): boolean {
  const n = ring.length
  if (n < 3) return false
  let [changes, first, last] = [0, 0, 0]
  for (let i = 0; i < n; i++) {
    const [a, b, c] = [ring[i]!, ring[(i + 1) % n]!, ring[(i + 2) % n]!]
    const turn = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
    if (turn < -tolerance) return false
    const across = Math.sign(b[0] - a[0])
    if (!across) continue
    if (last && across !== last) changes++
    if (!first) first = across
    last = across
  }
  if (first && last !== first) changes++
  return changes <= 2
}

/** A convex ring's triangles: each pair of neighbours with its first point. */
function fan(ring: readonly Point[]): number[] {
  const [x, y] = ring[0]!
  const triangles: number[] = []
  for (let i = 1; i + 1 < ring.length; i++) {
    const [b, c] = [ring[i]!, ring[i + 1]!]
    triangles.push(x, y, b[0], b[1], c[0], c[1])
  }
  return triangles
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
 * The hole joined into the ring by a bridge, a cut from one of its points
 * to one of the ring's that goes round the hole and back. Where the two
 * touch, the bridge is that point, with no length: a point of either
 * lying on an edge of the other is first added to that edge, so a
 * touch is a point both have. Otherwise it runs from the hole's
 * rightmost point to the nearest point of the ring it reaches, past the
 * holes `later` joined too.
 */
function bridged(
  outline: Point[],
  inner: Point[],
  later: readonly Point[][],
): Point[] {
  if (inner.length < 3) return outline
  const ring = withPointsOn(outline, inner)
  const hole = withPointsOn(inner, outline)
  // a point both have, where the hole's corner lies in the ring's (a
  // point the ring passes more than once is joined on the right pass)
  const holds = (i: number, j: number) =>
    same(ring[i]!, hole[j]!) &&
    corner(hole, j).every(
      (p) => same(p, ring[i]!) || opens(ring, i, p, { along: true }),
    )
  let [start, target] = [-1, -1]
  for (let j = 0; j < hole.length && target < 0; j++)
    [start, target] = [j, ring.findIndex((_, i) => holds(i, j))]
  if (target < 0) {
    start = hole.indexOf(hole.reduce((a, b) => (b[0] > a[0] ? b : a)))
    target = reached(ring, hole, start, later)
  }
  const around = [...hole.slice(start), ...hole.slice(0, start), hole[start]!]
  const joined = [
    ...ring.slice(0, target + 1),
    ...around,
    ring[target]!,
    ...ring.slice(target + 1),
  ]
  return withoutSpikes(joined)
}

/**
 * The ring without the edges it walks there and straight back: a hole
 * sharing a side with the outline, joined at a point of it, goes along
 * that side twice, once each way, around nothing. A point that repeats
 * the one before is dropped too.
 */
function withoutSpikes(ring: readonly Point[]): Point[] {
  const kept: Point[] = []
  for (const p of ring) {
    if (kept.length > 0 && same(kept.at(-1)!, p)) continue
    if (kept.length > 1 && same(kept.at(-2)!, p)) kept.pop()
    else kept.push(p)
  }
  // the same where the ring closes, its last points against its first
  while (kept.length > 2) {
    if (same(kept.at(-1)!, kept[0]!)) kept.pop()
    else if (same(kept.at(-2)!, kept[0]!)) kept.pop()
    else if (same(kept.at(-1)!, kept[1]!)) kept.shift()
    else break
  }
  return kept
}

/** The ring with every point of `other` that lies on one of its edges added to that edge, in order along it. */
function withPointsOn(
  ring: readonly Point[],
  other: readonly Point[],
): Point[] {
  return ring.flatMap((a, i) => {
    const b = ring[(i + 1) % ring.length]!
    const on = other.filter((p) => within(a, b, p))
    on.sort((p, q) => distance(a, p) - distance(a, q))
    return [a, ...on]
  })
}

/**
 * The ring's nearest point a straight bridge from the hole's point
 * `start` reaches: leaving each end into the filled side, crossing no
 * edge of the ring, of the hole or of the holes joined later, passing
 * through no point of theirs, and not across one of those holes from
 * corner to corner (its middle inside it). The nearest point can lie
 * past the hole (a hole touching the outline's left side, bridged from
 * its rightmost point), along an edge (a hole touching the outline along
 * a side), or past a hole not joined yet: a bridge there fills a hole or
 * leaves a sliver. Some point always reaches: one right of the hole's
 * rightmost point, where the holes joined later, all further left, are
 * not in the way.
 */
function reached(
  ring: Point[],
  hole: Point[],
  start: number,
  later: readonly Point[][],
): number {
  const from = hole[start]!
  const reaches = (i: number) => {
    const to = ring[i]!
    if (same(to, from)) return true
    const middle: Point = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]
    return (
      opens(ring, i, from) &&
      opens(hole, start, to) &&
      !blocks(ring, from, to) &&
      !blocks(hole, from, to) &&
      !later.some((other) => blocks(other, from, to)) &&
      !later.some((other) => encloses(other, middle))
    )
  }
  const order = ring
    .map((_, i) => i)
    .sort((a, b) => distance(ring[a]!, from) - distance(ring[b]!, from))
  return order.find(reaches) ?? order[0]!
}

const distance = (a: Point, b: Point) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2

/**
 * Whether `towards` lies strictly on the filled side at the ring's corner
 * `i`, or `along` one of its edges too: left of both its edges where the
 * corner is convex, of either where it isn't (outlines and holes turn
 * opposite ways, so the filled side is on the left of both).
 */
function opens(
  ring: readonly Point[],
  i: number,
  towards: Point,
  { along = false } = {},
): boolean {
  const [before, at, after] = corner(ring, i) as [Point, Point, Point]
  const left = (a: Point, b: Point) =>
    along ? cross(a, b, towards) >= 0 : cross(a, b, towards) > 0
  const leftOfIn = left(before, at)
  const leftOfOut = left(at, after)
  return cross(before, at, after) >= 0
    ? leftOfIn && leftOfOut
    : leftOfIn || leftOfOut
}

/** Whether an edge of the ring crosses the segment ab, or a point of the ring lies on it between its ends. */
function blocks(ring: readonly Point[], a: Point, b: Point): boolean {
  return ring.some(
    (p, i) => crosses(a, b, p, ring[(i + 1) % ring.length]!) || within(a, b, p),
  )
}

/** Whether p lies on the segment ab, its ends left out. */
function within(a: Point, b: Point, p: Point): boolean {
  if (cross(a, b, p) !== 0 || same(p, a) || same(p, b)) return false
  const along = (p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])
  return along > 0 && along < distance(a, b)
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
 * triangle. A ring with no ear left (one that touches itself can have
 * none) is cut in two along a diagonal inside it, and each half
 * clipped; one with no such diagonal either gives what it has.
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
  if (left.length > 3) {
    const [from, to] = diagonal(left) ?? [-1, -1]
    if (from < 0) return triangles
    const first = clip(left.slice(from, to + 1))
    const second = clip([...left.slice(to), ...left.slice(0, from + 1)])
    return [...triangles, ...first, ...second]
  }
  const last = left.length === 3 && area(left) !== 0 ? [left] : []
  return [...triangles, ...last]
}

/**
 * Two corners of the ring, the first before the second, joined by a
 * line inside it: leaving each into the filled side, crossing no edge,
 * passing through no point, its middle inside the ring.
 */
function diagonal(ring: readonly Point[]): [number, number] | null {
  for (let from = 0; from < ring.length; from++)
    for (let to = from + 2; to < ring.length; to++) {
      const [a, b] = [ring[from]!, ring[to]!]
      if ((from === 0 && to === ring.length - 1) || same(a, b)) continue
      const middle: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
      if (
        opens(ring, from, b) &&
        opens(ring, to, a) &&
        !blocks(ring, a, b) &&
        encloses(ring, middle)
      )
        return [from, to]
    }
  return null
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

/**
 * A convex corner whose triangle nothing else of the ring enters, and
 * whose middle is inside the ring. Of the points not at the triangle's
 * corners, only those at corners that aren't convex are looked at: if
 * any point lies inside, one of those does, and a convex one on an edge
 * is where the ring touches itself (a hole meeting a bridge), not in the
 * way. A point at one of its corners is the ring passing there again: in
 * the way when an edge of that pass goes into the triangle. Where holes
 * touch each other or the outline, a triangle inside a hole can have all
 * its points there and its edges along theirs: only its middle tells it
 * is out of the ring.
 */
function isEar(ring: readonly Point[], i: number): boolean {
  const triangle = corner(ring, i) as [Point, Point, Point]
  if (cross(...triangle) <= 0) return false
  const n = ring.length
  const own = new Set([(i - 1 + n) % n, i, (i + 1) % n])
  // whether the ring, passing again through the triangle's corner k at j, goes into it
  const entersAt = (k: number, j: number) => {
    const at = triangle[k]!
    const [before, after] = [triangle[(k + 2) % 3]!, triangle[(k + 1) % 3]!]
    return [ring[(j - 1 + n) % n]!, ring[(j + 1) % n]!].some(
      (q) => cross(before, at, q) > 0 && cross(at, after, q) > 0,
    )
  }
  const blocked = ring.some((p, j) => {
    if (own.has(j)) return false
    const k = triangle.findIndex((t) => same(t, p))
    if (k >= 0) return entersAt(k, j)
    return area(corner(ring, j)) <= 0 && inside(...triangle, p)
  })
  if (blocked) return false
  const middle: Point = [
    (triangle[0][0] + triangle[1][0] + triangle[2][0]) / 3,
    (triangle[0][1] + triangle[1][1] + triangle[2][1]) / 3,
  ]
  return encloses(ring, middle)
}

/** Whether p is inside the ring, by counting the edges a ray going right from it crosses. */
function encloses(ring: readonly Point[], p: Point): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = [ring[i]!, ring[j]!]
    if (
      a[1] > p[1] !== b[1] > p[1] &&
      p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]
    )
      inside = !inside
  }
  return inside
}

function inside(a: Point, b: Point, c: Point, p: Point): boolean {
  return cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0
}
