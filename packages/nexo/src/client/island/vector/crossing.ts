/**
 * An outline that crosses itself (a star drawn in one stroke), cut where
 * it crosses into the regions it closes off, each kept or not by a fill
 * rule as Canvas 2D and SVG keep them: `nonzero` keeps a region the
 * outline goes round any number of times but none, `evenodd` one it goes
 * round an odd number of times. What is kept comes back as the rings
 * round it, outlines and the holes in them, for ear clipping to fill. Quadratic in the outline's edges:
 * it runs only for an outline ear clipping found crossing itself.
 */

type Point = [number, number]

/** How a fill decides which parts of an outline that crosses itself are inside, as Canvas 2D's `fill(rule)` and SVG's `fill-rule`. */
export type FillRule = 'nonzero' | 'evenodd'

/** An edge of the outline as it was drawn, and where along it (0 to 1) other edges cross it. */
interface Edge {
  readonly from: Point
  readonly to: Point
  readonly cuts: { at: number; point: Point }[]
}

/**
 * The rings round what `rule` fills of `ring`, outlines and holes, or
 * `null` when no two of its edges cross (then there is nothing to cut).
 */
export function filledRings(
  ring: readonly Point[],
  rule: FillRule,
): { outlines: Point[][]; holes: Point[][] } | null {
  // every edge, cut where another crosses it: the same point object on both, so the two meet
  const edges: Edge[] = ring.map((from, i) => ({
    from,
    to: ring[(i + 1) % ring.length]!,
    cuts: [],
  }))
  let crossed = false
  for (let i = 0; i < edges.length; i++)
    for (let j = i + 1; j < edges.length; j++) {
      const hit = crossing(edges[i]!, edges[j]!)
      if (!hit) continue
      crossed = true
      const point = along(edges[i]!, hit[0])
      edges[i]!.cuts.push({ at: hit[0], point })
      edges[j]!.cuts.push({ at: hit[1], point })
    }
  if (!crossed) return null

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

  // how many times the outline goes round each region: 0 outside; across a piece, one more or one less as it was drawn
  const turns: (number | undefined)[] = faces.map(() => undefined)
  const outside = faces.findIndex((f) => graph.area(f) <= 0)
  turns[outside] = 0
  const waiting = [outside]
  while (waiting.length) {
    const f = waiting.pop()!
    const face = faces[f]!
    for (let k = 0; k < face.length; k++) {
      const [a, b] = [face[k]!, face[(k + 1) % face.length]!]
      const other = faceOf.get(half(b, a))!
      if (turns[other] !== undefined) continue
      turns[other] = turns[f]! + (graph.drawn(a, b) ? -1 : 1)
      waiting.push(other)
    }
  }
  const kept = faces.map((_, f) =>
    rule === 'nonzero' ? turns[f] !== 0 : Math.abs(turns[f]!) % 2 === 1,
  )

  // the rings round what is kept: its pieces with a region not kept on the other side, joined end to end
  const edge = (a: string, b: string) =>
    kept[faceOf.get(half(a, b))!]! && !kept[faceOf.get(half(b, a))!]!
  const used = new Set<string>()
  const rings = { outlines: [] as Point[][], holes: [] as Point[][] }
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
    // walked with what is kept on the side a region closed off is: the way round of an outline
    const points = round.map((k) => graph.point(k))
    ;(graph.area(round) > 0 ? rings.outlines : rings.holes).push(points)
  }
  return rings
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

const along = (e: Edge, t: number): Point => [
  e.from[0] + (e.to[0] - e.from[0]) * t,
  e.from[1] + (e.to[1] - e.from[1]) * t,
]

/** A piece walked from `a` to `b`, as a key. */
const half = (a: string, b: string) => `${a}>${b}`

/**
 * The pieces as a graph: points by a key of their coordinates, each with
 * its neighbours, and which way each piece was drawn.
 */
class PieceGraph {
  private readonly byKey = new Map<string, Point>()
  private readonly neighbours = new Map<string, string[]>()
  private readonly forward = new Set<string>()

  link(p: Point, q: Point): void {
    const [a, b] = [this.add(p), this.add(q)]
    if (a === b || this.forward.has(half(a, b)) || this.forward.has(half(b, a)))
      return
    this.forward.add(half(a, b))
    this.neighbours.get(a)!.push(b)
    this.neighbours.get(b)!.push(a)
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
  /** Whether the piece between `a` and `b` was drawn from `a`. */
  drawn = (a: string, b: string) => this.forward.has(half(a, b))

  /** At `at`, reached from `from`: the neighbour just before `from` round it, the tightest turn. */
  after(at: string, from: string): string {
    const list = this.neighbours.get(at)!
    return list[(list.indexOf(from) - 1 + list.length) % list.length]!
  }

  /** Twice the signed area of a region: positive for one closed off, not for the outside. */
  area(face: readonly string[]): number {
    let sum = 0
    for (let k = 0; k < face.length; k++) {
      const [x0, y0] = this.byKey.get(face[k]!)!
      const [x1, y1] = this.byKey.get(face[(k + 1) % face.length]!)!
      sum += x0 * y1 - x1 * y0
    }
    return sum
  }

  private add(p: Point): string {
    const key = `${p[0]},${p[1]}`
    if (!this.byKey.has(key)) {
      this.byKey.set(key, p)
      this.neighbours.set(key, [])
    }
    return key
  }
}
