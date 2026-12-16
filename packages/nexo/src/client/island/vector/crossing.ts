/**
 * Outlines that cross themselves or each other (a star drawn in one
 * stroke, two shapes of one SVG path that overlap), cut where they cross
 * into the regions they close off, each kept or not by a fill rule as
 * Canvas 2D and SVG keep them: `nonzero` keeps a region the outlines go
 * round any number of times but none, `evenodd` one they go round an odd
 * number of times. What is kept comes back as outlines, each with the
 * holes just inside it (and those cut out of the fill, whatever way they
 * turn), for ear clipping to fill. Quadratic in the edges: graphics
 * cuts only an outline found crossing itself, svg a path's subpaths
 * that cross each other.
 */

type Point = [number, number]

/** How a fill decides which parts of an outline that crosses itself are inside, as Canvas 2D's `fill(rule)` and SVG's `fill-rule`. */
export type FillRule = 'nonzero' | 'evenodd'

/** An outline of what a fill rule fills, with the holes just inside it. */
export interface FilledShape {
  readonly outline: Point[]
  readonly holes: Point[][]
}

/** An edge as it was drawn, and where along it (0 to 1) other edges cross or touch it. */
interface Edge {
  readonly from: Point
  readonly to: Point
  readonly cuts: { at: number; point: Point }[]
}

/** What `rule` fills of `rings` taken together, `cut` left out of it, as shapes. */
export function filledShapes(
  rings: readonly (readonly Point[])[],
  rule: FillRule,
  cut: readonly Point[][] = [],
): FilledShape[] {
  // every edge, cut where another crosses it (the same point object on both, so the two meet) or where an end of another lies on it
  const edges = edgesOf(rings)
  // where three edges cross at one point each pair works it out a rounding apart: the first one found stands for all
  const crossings = new Map<string, Point>()
  const once = (p: Point) => {
    const key = `${Math.round(p[0] * 2 ** 30)},${Math.round(p[1] * 2 ** 30)}`
    return crossings.get(key) ?? crossings.set(key, p).get(key)!
  }
  for (let i = 0; i < edges.length; i++)
    for (let j = i + 1; j < edges.length; j++) {
      const [p, q] = [edges[i]!, edges[j]!]
      if (apart(p, q)) continue
      const hit = crossing(p, q)
      if (hit) {
        const point = once(along(p, hit[0]))
        p.cuts.push({ at: hit[0], point })
        q.cuts.push({ at: hit[1], point })
        continue
      }
      for (const end of [q.from, q.to]) if (onLine(p, end)) cutAt(p, end)
      for (const end of [p.from, p.to]) if (onLine(q, end)) cutAt(q, end)
    }

  // the pieces between cuts, as a graph: each point's neighbours in the order they lie round it
  const graph = new PieceGraph()
  for (const edge of edges) {
    const stops = [
      edge.from,
      ...edge.cuts.sort((a, b) => a.at - b.at).map((c) => c.point),
      edge.to,
    ]
    for (let k = 0; k + 1 < stops.length; k++)
      graph.link(stops[k]!, stops[k + 1]!)
  }
  graph.sortAround()

  // the regions: walking each piece with the region on one side, turning as tight as can be at each point
  const regionOf = new Map<string, number>()
  const regions: string[][] = []
  for (const from of graph.points())
    for (const to of graph.around(from)) {
      if (regionOf.has(pieceKey(from, to))) continue
      const region: string[] = []
      let [a, b] = [from, to]
      while (!regionOf.has(pieceKey(a, b))) {
        regionOf.set(pieceKey(a, b), regions.length)
        region.push(a)
        ;[a, b] = [b, graph.tightestTurn(b, a)]
      }
      regions.push(region)
    }

  // how many times the outlines go round each region: round the outside of each connected piece, counted by a ray from its leftmost point past the other pieces; across a piece, as many more or fewer as were drawn along it each way
  const turns: (number | undefined)[] = regions.map(() => undefined)
  for (let start = 0; start < regions.length; start++) {
    if (turns[start] !== undefined || graph.area(regions[start]!) > 0) continue
    const leftmost = graph.leftmost(regions[start]!)
    turns[start] = windingLeftOf(edges, leftmost, graph.connected(leftmost))
    const waiting = [start]
    while (waiting.length) {
      const r = waiting.pop()!
      const region = regions[r]!
      for (let k = 0; k < region.length; k++) {
        const [a, b] = [region[k]!, region[(k + 1) % region.length]!]
        const other = regionOf.get(pieceKey(b, a))!
        if (turns[other] !== undefined) continue
        turns[other] = turns[r]! - graph.drawn(a, b)
        waiting.push(other)
      }
    }
  }
  // the outside of a piece inside another's region is that region: kept as it is, so a hole apart from the rest still has its edge
  const kept = turns.map((n) =>
    rule === 'nonzero' ? n !== 0 : Math.abs(n!) % 2 === 1,
  )

  // the rings round what is kept: its pieces with a region not kept on the other side, joined end to end
  const bordersKept = (a: string, b: string) =>
    kept[regionOf.get(pieceKey(a, b))!]! &&
    !kept[regionOf.get(pieceKey(b, a))!]!
  const used = new Set<string>()
  const [outlines, holes] = [[] as Point[][], [] as Point[][]]
  for (const [key, r] of regionOf) {
    const [a0, b0] = key.split('>') as [string, string]
    if (!kept[r] || used.has(key) || !bordersKept(a0, b0)) continue
    const round: string[] = []
    let [a, b] = [a0, b0]
    while (!used.has(pieceKey(a, b))) {
      used.add(pieceKey(a, b))
      round.push(a)
      // on along the region; past pieces inside what is kept, round the point to the next one that borders it
      let next = graph.tightestTurn(b, a)
      while (!bordersKept(b, next)) next = graph.tightestTurn(b, next)
      ;[a, b] = [b, next]
    }
    // walked with what is kept on the side a region closed off is: an outline turns that way, a hole the other
    for (const loop of loopsOf(round)) {
      const points = loop.map((k) => graph.point(k))
      ;(graph.area(loop) > 0 ? outlines : holes).push(points)
    }
  }

  // each hole, and each cut, goes in the smallest outline around it
  const size = outlines.map((o) => Math.abs(signedArea(o)))
  const shapes = outlines.map((outline) => ({
    outline,
    holes: [] as Point[][],
  }))
  for (const hole of [...holes, ...cut]) {
    let best = -1
    outlines.forEach((o, i) => {
      const around = hole.some((p) => encloses(o, p))
      if (around && (best < 0 || size[i]! < size[best]!)) best = i
    })
    if (best >= 0) shapes[best]!.holes.push(hole)
  }
  return shapes
}

/**
 * Whether `rings` meet anywhere but at the ends of neighbouring edges:
 * two edges cross, a corner lies on an edge between its ends, or a point
 * is passed twice. What ear clipping can't fill as it is.
 */
export function edgesMeet(rings: readonly (readonly Point[])[]): boolean {
  const edges = edgesOf(rings)
  for (let i = 0; i < edges.length; i++)
    for (let j = i + 1; j < edges.length; j++) {
      const [p, q] = [edges[i]!, edges[j]!]
      if (apart(p, q)) continue
      if (crossing(p, q)) return true
      if (inside(p, q.from) || inside(p, q.to)) return true
      if (inside(q, p.from) || inside(q, p.to)) return true
      // an end they share, unless they follow one another (one ends at the very point the other starts at)
      const neighbours = p.to === q.from || q.to === p.from
      const shared =
        same(p.from, q.from) ||
        same(p.from, q.to) ||
        same(p.to, q.from) ||
        same(p.to, q.to)
      if (shared && !neighbours) return true
    }
  return false
}

const same = (a: Point, b: Point) => a[0] === b[0] && a[1] === b[1]

/** Whether `point` lies on the edge strictly between its ends. */
function inside(edge: Edge, point: Point): boolean {
  if (!onLine(edge, point)) return false
  const t = positionOn(edge, point)
  return t > 0 && t < 1
}

/**
 * A walk round that passes a point more than once (two parts of what is
 * kept touching there) as the loops it makes, each passing every point
 * once; loops of no area left out.
 */
function loopsOf(round: readonly string[]): string[][] {
  const loops: string[][] = []
  let rest = [...round]
  for (let j = 0; j < rest.length; j++) {
    const i = rest.indexOf(rest[j]!)
    if (i === j) continue
    loops.push(rest.slice(i, j))
    rest = [...rest.slice(0, i), ...rest.slice(j)]
    j = i
  }
  loops.push(rest)
  return loops.filter((loop) => loop.length >= 3)
}

/** The rings' edges, each ring closed from its last point back to its first. */
function edgesOf(rings: readonly (readonly Point[])[]): Edge[] {
  return rings.flatMap((ring) =>
    ring.map((from, i) => ({
      from,
      to: ring[(i + 1) % ring.length]!,
      cuts: [],
    })),
  )
}

/** Whether two edges lie apart side to side or up and down, so nothing of one touches the other: most pairs, and the cheapest answer. */
function apart(p: Edge, q: Edge): boolean {
  return (
    Math.max(p.from[0], p.to[0]) < Math.min(q.from[0], q.to[0]) ||
    Math.max(q.from[0], q.to[0]) < Math.min(p.from[0], p.to[0]) ||
    Math.max(p.from[1], p.to[1]) < Math.min(q.from[1], q.to[1]) ||
    Math.max(q.from[1], q.to[1]) < Math.min(p.from[1], p.to[1])
  )
}

/** Where along each of two edges (0 to 1, ends left out) they cross, or `null`. */
function crossing(p: Edge, q: Edge): [number, number] | null {
  const r = [p.to[0] - p.from[0], p.to[1] - p.from[1]] as const
  const s = [q.to[0] - q.from[0], q.to[1] - q.from[1]] as const
  const den = r[0] * s[1] - r[1] * s[0]
  if (den === 0) return null // parallel
  const [dx, dy] = [q.from[0] - p.from[0], q.from[1] - p.from[1]]
  const t = (dx * s[1] - dy * s[0]) / den
  const u = (dx * r[1] - dy * r[0]) / den
  return t > 0 && t < 1 && u > 0 && u < 1 ? [t, u] : null
}

/** Whether `point` lies on the edge's line (a corner of another edge meeting it, or an edge lying along it). */
function onLine(edge: Edge, point: Point): boolean {
  const [a, b] = [edge.from, edge.to]
  return (b[0] - a[0]) * (point[1] - a[1]) === (b[1] - a[1]) * (point[0] - a[0])
}

/** Cuts an edge at `point`, a point on its line, if it lies strictly between its ends. */
function cutAt(edge: Edge, point: Point): void {
  const t = positionOn(edge, point)
  if (t > 0 && t < 1) edge.cuts.push({ at: t, point })
}

/** How far along an edge (0 at its start, 1 at its end) a point on its line lies. */
function positionOn(edge: Edge, point: Point): number {
  const [dx, dy] = [edge.to[0] - edge.from[0], edge.to[1] - edge.from[1]]
  return (
    ((point[0] - edge.from[0]) * dx + (point[1] - edge.from[1]) * dy) /
    (dx * dx + dy * dy)
  )
}

const along = (e: Edge, t: number): Point => [
  e.from[0] + (e.to[0] - e.from[0]) * t,
  e.from[1] + (e.to[1] - e.from[1]) * t,
]

/**
 * How many times the edges go round a point just left of `p`, the
 * leftmost point of the connected piece `own`, counted along a ray going
 * left. The piece's own edges are left out: none reaches left of `p`,
 * and one ending at `p` would be read on either side of it as rounding
 * falls.
 */
function windingLeftOf(
  edges: readonly Edge[],
  p: Point,
  own: ReadonlySet<string>,
): number {
  let turns = 0
  for (const { from: a, to: b } of edges) {
    if (own.has(keyOf(a)) || a[1] <= p[1] === b[1] <= p[1]) continue
    const x = a[0] + ((p[1] - a[1]) * (b[0] - a[0])) / (b[1] - a[1])
    if (x < p[0]) turns += b[1] > a[1] ? -1 : 1 // counted as walking across pieces counts them
  }
  return turns
}

/** A point as a key: its coordinates. */
const keyOf = (p: Point) => `${p[0]},${p[1]}`

/** Twice the signed area: positive one way round, negative the other. */
export function signedArea(ring: readonly Point[]): number {
  let sum = 0
  for (let i = 0; i < ring.length; i++) {
    const [a, b] = [ring[i]!, ring[(i + 1) % ring.length]!]
    sum += a[0] * b[1] - b[0] * a[1]
  }
  return sum
}

/** Whether p is inside the ring, by counting the edges a ray going right from it crosses. */
export function encloses(ring: readonly Point[], p: Point): boolean {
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

/** A piece walked from `a` to `b`, as a key. */
const pieceKey = (a: string, b: string) => `${a}>${b}`

/**
 * The pieces as a graph: points by a key of their coordinates, each with
 * its neighbours, and how many times each piece was drawn each way.
 */
class PieceGraph {
  private readonly byKey = new Map<string, Point>()
  private readonly neighbours = new Map<string, string[]>()
  private readonly times = new Map<string, number>()

  link(p: Point, q: Point): void {
    const [a, b] = [this.add(p), this.add(q)]
    if (a === b) return
    if (!this.times.has(pieceKey(a, b))) {
      this.times.set(pieceKey(a, b), 0)
      this.times.set(pieceKey(b, a), 0)
      this.neighbours.get(a)!.push(b)
      this.neighbours.get(b)!.push(a)
    }
    this.times.set(pieceKey(a, b), this.times.get(pieceKey(a, b))! + 1)
    this.times.set(pieceKey(b, a), this.times.get(pieceKey(b, a))! - 1)
  }

  /** Each point's neighbours by the angle they lie at. */
  sortAround(): void {
    for (const [key, list] of this.neighbours) {
      const [x, y] = this.byKey.get(key)!
      const angle = (n: string) => {
        const [nx, ny] = this.byKey.get(n)!
        return Math.atan2(ny - y, nx - x)
      }
      list.sort((m, n) => angle(m) - angle(n))
    }
  }

  points = () => this.neighbours.keys()
  around = (key: string) => this.neighbours.get(key)!
  point = (key: string) => this.byKey.get(key)!
  /** How many more times the piece between `a` and `b` was drawn from `a` than from `b`. */
  drawn = (a: string, b: string) => this.times.get(pieceKey(a, b))!

  /** At `at`, reached from `from`: the tightest turn, the neighbour just before `from` in order of angle. */
  tightestTurn(at: string, from: string): string {
    const list = this.neighbours.get(at)!
    return list[(list.indexOf(from) - 1 + list.length) % list.length]!
  }

  /** Twice the signed area of a region: positive for one closed off, not for the outside. */
  area(region: readonly string[]): number {
    return signedArea(region.map((k) => this.byKey.get(k)!))
  }

  /** The keys of every point joined to `p` by pieces. */
  connected(p: Point): Set<string> {
    const found = new Set([keyOf(p)])
    const waiting = [keyOf(p)]
    while (waiting.length) {
      for (const n of this.neighbours.get(waiting.pop()!)!) {
        if (found.has(n)) continue
        found.add(n)
        waiting.push(n)
      }
    }
    return found
  }

  /** The leftmost point of a region (the lowest of those). */
  leftmost(region: readonly string[]): Point {
    return region
      .map((k) => this.byKey.get(k)!)
      .reduce((a, b) => (b[0] < a[0] || (b[0] === a[0] && b[1] < a[1]) ? b : a))
  }

  private add(p: Point): string {
    const key = keyOf(p)
    if (!this.byKey.has(key)) {
      this.byKey.set(key, p)
      this.neighbours.set(key, [])
    }
    return key
  }
}
