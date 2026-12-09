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

/** What a fill rule fills: outlines, each with the holes just inside it, and whether any edges crossed. */
export interface Filled {
  readonly shapes: { outline: Point[]; holes: Point[][] }[]
  readonly crossed: boolean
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
): Filled {
  // every edge, cut where another crosses it (the same point object on both, so the two meet) or where one lying along it ends
  const edges: Edge[] = rings.flatMap((ring) =>
    ring.map((from, i) => ({
      from,
      to: ring[(i + 1) % ring.length]!,
      cuts: [],
    })),
  )
  let crossed = false
  for (let i = 0; i < edges.length; i++)
    for (let j = i + 1; j < edges.length; j++) {
      const [p, q] = [edges[i]!, edges[j]!]
      const hit = crossing(p, q)
      if (hit) {
        crossed = true
        const point = along(p, hit[0])
        p.cuts.push({ at: hit[0], point })
        q.cuts.push({ at: hit[1], point })
      } else if (collinear(p, q)) {
        for (const end of [q.from, q.to]) cutAt(p, end)
        for (const end of [p.from, p.to]) cutAt(q, end)
      }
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
  const faceOf = new Map<string, number>()
  const faces: string[][] = []
  for (const from of graph.points())
    for (const to of graph.around(from)) {
      if (faceOf.has(half(from, to))) continue
      const face: string[] = []
      let [a, b] = [from, to]
      while (!faceOf.has(half(a, b))) {
        faceOf.set(half(a, b), faces.length)
        face.push(a)
        ;[a, b] = [b, graph.after(b, a)]
      }
      faces.push(face)
    }

  // how many times the outlines go round each region: outside each connected piece, counted by a ray from its leftmost point past the other pieces; across a piece, as many more or fewer as were drawn along it each way
  const turns: (number | undefined)[] = faces.map(() => undefined)
  for (let start = 0; start < faces.length; start++) {
    if (turns[start] !== undefined || graph.area(faces[start]!) > 0) continue
    const leftmost = graph.leftmost(faces[start]!)
    turns[start] = windingLeftOf(edges, leftmost, graph.connected(leftmost))
    const waiting = [start]
    while (waiting.length) {
      const f = waiting.pop()!
      const face = faces[f]!
      for (let k = 0; k < face.length; k++) {
        const [a, b] = [face[k]!, face[(k + 1) % face.length]!]
        const other = faceOf.get(half(b, a))!
        if (turns[other] !== undefined) continue
        turns[other] = turns[f]! - graph.drawn(a, b)
        waiting.push(other)
      }
    }
  }
  const kept = faces.map(
    (face, f) =>
      graph.area(face) > 0 &&
      (rule === 'nonzero' ? turns[f] !== 0 : Math.abs(turns[f]!) % 2 === 1),
  )

  // the rings round what is kept: its pieces with a region not kept on the other side, joined end to end
  const edge = (a: string, b: string) =>
    kept[faceOf.get(half(a, b))!]! && !kept[faceOf.get(half(b, a))!]!
  const used = new Set<string>()
  const [outlines, holes] = [[] as Point[][], [] as Point[][]]
  for (const [key, f] of faceOf) {
    const [a0, b0] = key.split('>') as [string, string]
    if (!kept[f] || used.has(key) || !edge(a0, b0)) continue
    const round: string[] = []
    let [a, b] = [a0, b0]
    while (!used.has(half(a, b))) {
      used.add(half(a, b))
      round.push(a)
      // on along the region; past pieces inside what is kept, round the point to the next edge of it
      let next = graph.after(b, a)
      while (!edge(b, next)) next = graph.after(b, next)
      ;[a, b] = [b, next]
    }
    // walked with what is kept on the side a region closed off is: an outline turns that way, a hole the other
    const points = round.map((k) => graph.point(k))
    ;(graph.area(round) > 0 ? outlines : holes).push(points)
  }

  // each hole, and each cut, goes in the smallest outline around it
  const size = outlines.map((o) => Math.abs(areaOf(o)))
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
  return { shapes, crossed }
}

/** Whether any two edges of `rings` cross (touching at an end or lying along each other doesn't count). */
export function edgesCross(rings: readonly (readonly Point[])[]): boolean {
  const edges: Edge[] = rings.flatMap((ring) =>
    ring.map((from, i) => ({
      from,
      to: ring[(i + 1) % ring.length]!,
      cuts: [],
    })),
  )
  for (let i = 0; i < edges.length; i++)
    for (let j = i + 1; j < edges.length; j++)
      if (crossing(edges[i]!, edges[j]!)) return true
  return false
}

/** Where along each of two edges (0 to 1, ends left out) they cross, or `null`. */
function crossing(p: Edge, q: Edge): [number, number] | null {
  // apart side to side or up and down: they can't cross (most pairs, and the cheapest answer)
  if (
    Math.max(p.from[0], p.to[0]) < Math.min(q.from[0], q.to[0]) ||
    Math.max(q.from[0], q.to[0]) < Math.min(p.from[0], p.to[0]) ||
    Math.max(p.from[1], p.to[1]) < Math.min(q.from[1], q.to[1]) ||
    Math.max(q.from[1], q.to[1]) < Math.min(p.from[1], p.to[1])
  )
    return null
  const r = [p.to[0] - p.from[0], p.to[1] - p.from[1]] as const
  const s = [q.to[0] - q.from[0], q.to[1] - q.from[1]] as const
  const den = r[0] * s[1] - r[1] * s[0]
  if (den === 0) return null // parallel
  const [dx, dy] = [q.from[0] - p.from[0], q.from[1] - p.from[1]]
  const t = (dx * s[1] - dy * s[0]) / den
  const u = (dx * r[1] - dy * r[0]) / den
  return t > 0 && t < 1 && u > 0 && u < 1 ? [t, u] : null
}

/** Whether two edges lie on one line. */
function collinear(p: Edge, q: Edge): boolean {
  const cross = (a: Point, b: Point, c: Point) =>
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
  return cross(p.from, p.to, q.from) === 0 && cross(p.from, p.to, q.to) === 0
}

/** Cuts an edge at `point`, a point on its line, if it lies strictly between its ends. */
function cutAt(edge: Edge, point: Point): void {
  const [dx, dy] = [edge.to[0] - edge.from[0], edge.to[1] - edge.from[1]]
  const t =
    ((point[0] - edge.from[0]) * dx + (point[1] - edge.from[1]) * dy) /
    (dx * dx + dy * dy)
  if (t > 0 && t < 1) edge.cuts.push({ at: t, point })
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
    if (x < p[0]) turns += b[1] > a[1] ? 1 : -1
  }
  return turns
}

/** A point as a key: its coordinates. */
const keyOf = (p: Point) => `${p[0]},${p[1]}`

/** Twice the signed area. */
function areaOf(ring: readonly Point[]): number {
  let sum = 0
  for (let k = 0; k < ring.length; k++) {
    const [p, q] = [ring[k]!, ring[(k + 1) % ring.length]!]
    sum += p[0] * q[1] - q[0] * p[1]
  }
  return sum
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

/** A piece walked from `a` to `b`, as a key. */
const half = (a: string, b: string) => `${a}>${b}`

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
    if (!this.times.has(half(a, b))) {
      this.times.set(half(a, b), 0)
      this.times.set(half(b, a), 0)
      this.neighbours.get(a)!.push(b)
      this.neighbours.get(b)!.push(a)
    }
    this.times.set(half(a, b), this.times.get(half(a, b))! + 1)
    this.times.set(half(b, a), this.times.get(half(b, a))! - 1)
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
  drawn = (a: string, b: string) => this.times.get(half(a, b))!

  /** At `at`, reached from `from`: the neighbour just before `from` round it, the tightest turn. */
  after(at: string, from: string): string {
    const list = this.neighbours.get(at)!
    return list[(list.indexOf(from) - 1 + list.length) % list.length]!
  }

  /** Twice the signed area of a region: positive for one closed off, not for the outside. */
  area(face: readonly string[]): number {
    return areaOf(face.map((k) => this.byKey.get(k)!))
  }

  /** The keys of every point joined to `p` by pieces. */
  connected(p: Point): Set<string> {
    const found = new Set([keyOf(p)])
    const waiting = [keyOf(p)]
    while (waiting.length)
      for (const n of this.neighbours.get(waiting.pop()!)!)
        if (!found.has(n)) (found.add(n), waiting.push(n))
    return found
  }

  /** The leftmost point of a region (the lowest of those). */
  leftmost(face: readonly string[]): Point {
    return face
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
