import { write, type Graphics } from './graphics'
import type { Command } from './vector/path'

/**
 * Writes an SVG path's `d` text into `g`'s path, as `moveTo`, `lineTo`
 * and the rest would: every command SVG has, absolute and relative,
 * arcs as curves. It only reads text, so it works in a worker. Fill or
 * stroke the path after, as any other.
 *
 *   svgPath(icon, 'M10 10 H 90 V 90 H 10 Z')
 *   fill(icon, 'gold')
 */
export function svgPath(g: Graphics, d: string): void {
  write(g, ...pathCommands(d))
}

/** How many numbers each command takes; the arc's two flags count. */
const ARITY: Record<string, number> = {
  m: 2,
  l: 2,
  h: 1,
  v: 1,
  c: 6,
  s: 4,
  q: 4,
  t: 2,
  a: 7,
  z: 0,
}

/**
 * An SVG path's `d` text as path commands: lines, quadratic and cubic
 * curves (an arc becomes cubic curves), moves and closes, every point
 * absolute. A text SVG wouldn't read throws, saying where.
 */
export function pathCommands(d: string): Command[] {
  const commands: Command[] = []
  const scan = new Scanner(d)
  let [x, y] = [0, 0] // the current point
  let [startX, startY] = [0, 0] // where the subpath started: a close goes back there
  let [lastCx, lastCy] = [0, 0] // the last curve's last control point, for S and T
  let previous = ''
  scan.space()
  while (!scan.done()) {
    const letter = scan.letter()
    const name = letter.toLowerCase()
    const relative = letter === name
    let first = true
    do {
      // one command's numbers; after the first, a command repeats with more numbers (a move's repeats are lines)
      const [dx, dy] = relative ? [x, y] : [0, 0]
      const kind = name === 'm' && !first ? 'l' : name
      const n = ARITY[kind]!
      const v = Array.from({ length: n }, (_, i) =>
        kind === 'a' && (i === 3 || i === 4) ? scan.flag() : scan.number(),
      )
      if (kind === 'm') {
        ;[x, y] = [v[0]! + dx, v[1]! + dy]
        ;[startX, startY] = [x, y]
        commands.push({ op: 'move', x, y })
      } else if (kind === 'l') {
        ;[x, y] = [v[0]! + dx, v[1]! + dy]
        commands.push({ op: 'line', x, y })
      } else if (kind === 'h') {
        x = v[0]! + dx
        commands.push({ op: 'line', x, y })
      } else if (kind === 'v') {
        y = v[0]! + dy
        commands.push({ op: 'line', x, y })
      } else if (kind === 'c' || kind === 's') {
        // S's first control point is the last curve's second, mirrored round the current point
        const smooth = previous === 'c' || previous === 's'
        const [c1x, c1y] =
          kind === 'c'
            ? [v[0]! + dx, v[1]! + dy]
            : smooth
              ? [2 * x - lastCx, 2 * y - lastCy]
              : [x, y]
        const rest = kind === 'c' ? v.slice(2) : v
        const [c2x, c2y] = [rest[0]! + dx, rest[1]! + dy]
        ;[x, y] = [rest[2]! + dx, rest[3]! + dy]
        ;[lastCx, lastCy] = [c2x, c2y]
        commands.push({ op: 'bezier', c1x, c1y, c2x, c2y, x, y })
      } else if (kind === 'q' || kind === 't') {
        // T's control point is the last one mirrored round the current point
        const smooth = previous === 'q' || previous === 't'
        const [cx, cy] =
          kind === 'q'
            ? [v[0]! + dx, v[1]! + dy]
            : smooth
              ? [2 * x - lastCx, 2 * y - lastCy]
              : [x, y]
        const end = kind === 'q' ? v.slice(2) : v
        ;[x, y] = [end[0]! + dx, end[1]! + dy]
        ;[lastCx, lastCy] = [cx, cy]
        commands.push({ op: 'quadratic', cx, cy, x, y })
      } else if (kind === 'a') {
        const [rx, ry, turn, large, sweep] = v as [
          number,
          number,
          number,
          number,
          number,
        ]
        const [toX, toY] = [v[5]! + dx, v[6]! + dy]
        commands.push(
          ...arcCurves([x, y], [toX, toY], { rx, ry, turn, large, sweep }),
        )
        ;[x, y] = [toX, toY]
      } else {
        ;[x, y] = [startX, startY]
        commands.push({ op: 'close' })
      }
      previous = kind
      first = false
      scan.space()
    } while (name !== 'z' && scan.startsNumber())
  }
  return commands
}

/** A cursor over a `d` text: letters, numbers, the arc's one-digit flags, and what separates them. */
class Scanner {
  private at = 0

  constructor(private readonly text: string) {}

  done(): boolean {
    return this.at >= this.text.length
  }

  /** Spaces and at most one comma. */
  space(): void {
    this.skipWhite()
    if (this.text[this.at] === ',') (this.at++, this.skipWhite())
  }

  letter(): string {
    const letter = this.text[this.at]!
    if (!(letter.toLowerCase() in ARITY)) throw this.wrong('a command letter')
    this.at++
    this.space()
    return letter
  }

  startsNumber(): boolean {
    return /[-+.\d]/.test(this.text[this.at] ?? '')
  }

  number(): number {
    const found = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/.exec(
      this.text.slice(this.at),
    )
    if (!found) throw this.wrong('a number')
    this.at += found[0].length
    this.space()
    return Number(found[0])
  }

  /** An arc's flag is one digit, so `a1 1 0 01 1 1` reads as flags 0 and 1. */
  flag(): number {
    const digit = this.text[this.at]
    if (digit !== '0' && digit !== '1') throw this.wrong('a flag, 0 or 1')
    this.at++
    this.space()
    return Number(digit)
  }

  private skipWhite(): void {
    while (/\s/.test(this.text[this.at] ?? '')) this.at++
  }

  private wrong(wanted: string): Error {
    const near = JSON.stringify(this.text.slice(this.at, this.at + 12))
    return new Error(
      `island: svgPath: ${wanted} was expected at character ${this.at}, which reads ${near}`,
    )
  }
}

/**
 * An SVG arc from `from` to `to` as cubic curves, a quarter turn at most
 * each (the W3C's endpoint-to-centre conversion, SVG 1.1 F.6.5). Radii
 * too small to reach are grown, as SVG says; a zero radius is a line.
 */
export function arcCurves(
  from: readonly [number, number],
  to: readonly [number, number],
  arc: {
    rx: number
    ry: number
    turn: number
    large: number
    sweep: number
  },
): Command[] {
  const [x1, y1] = from
  const [x2, y2] = to
  if (x1 === x2 && y1 === y2) return []
  let [rx, ry] = [Math.abs(arc.rx), Math.abs(arc.ry)]
  if (rx === 0 || ry === 0) return [{ op: 'line', x: x2, y: y2 }]
  const phi = (arc.turn * Math.PI) / 180
  const [cos, sin] = [Math.cos(phi), Math.sin(phi)]
  // the midpoint between the ends, turned into the ellipse's own axes
  const [mx, my] = [(x1 - x2) / 2, (y1 - y2) / 2]
  const [px, py] = [cos * mx + sin * my, -sin * mx + cos * my]
  const grow = (px * px) / (rx * rx) + (py * py) / (ry * ry)
  if (grow > 1) [rx, ry] = [rx * Math.sqrt(grow), ry * Math.sqrt(grow)]
  // the centre, in the ellipse's axes, then in the path's
  const numerator = rx * rx * ry * ry - rx * rx * py * py - ry * ry * px * px
  const denominator = rx * rx * py * py + ry * ry * px * px
  const sign = arc.large === arc.sweep ? -1 : 1
  const k = sign * Math.sqrt(Math.max(0, numerator / denominator))
  const [cxp, cyp] = [(k * rx * py) / ry, (-k * ry * px) / rx]
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2
  const cy = sin * cxp + cos * cyp + (y1 + y2) / 2
  // the angles it starts at and sweeps through
  const angle = (ux: number, uy: number, vx: number, vy: number) =>
    Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)
  const [ux, uy] = [(px - cxp) / rx, (py - cyp) / ry]
  const [vx, vy] = [(-px - cxp) / rx, (-py - cyp) / ry]
  const start = angle(1, 0, ux, uy)
  let delta = angle(ux, uy, vx, vy)
  if (!arc.sweep && delta > 0) delta -= 2 * Math.PI
  if (arc.sweep && delta < 0) delta += 2 * Math.PI
  // a cubic per quarter turn at most: control points a tangent's length along
  const parts = Math.ceil(Math.abs(delta) / (Math.PI / 2))
  const step = delta / parts
  const reach = (4 / 3) * Math.tan(step / 4)
  const point = (t: number) => {
    const [ex, ey] = [rx * Math.cos(t), ry * Math.sin(t)]
    return [cx + cos * ex - sin * ey, cy + sin * ex + cos * ey] as const
  }
  const tangent = (t: number) => {
    const [ex, ey] = [-rx * Math.sin(t), ry * Math.cos(t)]
    return [cos * ex - sin * ey, sin * ex + cos * ey] as const
  }
  const curves: Command[] = []
  for (let i = 0; i < parts; i++) {
    const [a, b] = [start + i * step, start + (i + 1) * step]
    const [p0, p1] = [point(a), i === parts - 1 ? to : point(b)]
    const [t0, t1] = [tangent(a), tangent(b)]
    curves.push({
      op: 'bezier',
      c1x: p0[0] + reach * t0[0],
      c1y: p0[1] + reach * t0[1],
      c2x: p1[0] - reach * t1[0],
      c2y: p1[1] - reach * t1[1],
      x: p1[0],
      y: p1[1],
    })
  }
  return curves
}
