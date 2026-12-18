/**
 * A path as plain data: what the path functions write, as Canvas 2D's own
 * steps. Curves stay curves here; they become points only when drawn, as
 * fine as the node's size on screen asks.
 */
export type Command =
  | { readonly op: 'move'; readonly x: number; readonly y: number }
  | { readonly op: 'line'; readonly x: number; readonly y: number }
  | {
      readonly op: 'quadratic'
      readonly cx: number
      readonly cy: number
      readonly x: number
      readonly y: number
    }
  | {
      readonly op: 'bezier'
      readonly c1x: number
      readonly c1y: number
      readonly c2x: number
      readonly c2y: number
      readonly x: number
      readonly y: number
    }
  | {
      readonly op: 'arc'
      readonly x: number
      readonly y: number
      readonly radius: number
      readonly start: number
      readonly end: number
      readonly anticlockwise: boolean
    }
  | {
      readonly op: 'ellipse'
      readonly x: number
      readonly y: number
      readonly rx: number
      readonly ry: number
    }
  | { readonly op: 'close' }

/** A run of points, `[x0, y0, x1, y1, …]`, and whether it closes on itself. */
export interface Contour {
  readonly points: number[]
  closed: boolean
}

/**
 * The path's contours as points: every curve cut into straight segments
 * no farther than `tolerance` (in the path's own pixels) from the curve.
 */
export function flatten(
  commands: readonly Command[],
  tolerance: number,
): Contour[] {
  const contours: Contour[] = []
  for (const command of commands) step(contours, command, tolerance)
  return contours.filter((c) => c.points.length >= 4)
}

function step(contours: Contour[], command: Command, tolerance: number): void {
  if (command.op === 'move')
    return void contours.push({ points: [command.x, command.y], closed: false })
  if (command.op === 'close') return closeLast(contours)
  if (command.op === 'ellipse') {
    // a run of its own, closed; what follows starts where the pen is after it
    contours.push(ellipsePoints(command, tolerance))
    return void contours.push({ points: penAfter(command), closed: false })
  }
  const current = openContour(contours, command)
  current.points.push(...segmentPoints(current.points, command, tolerance))
}

/**
 * Where the pen is after `command`: where it ends, an arc at its end
 * angle, an ellipse where it starts and ends, `(x + rx, y)`, as Canvas
 * 2D's. A close's is where its run began, which only its caller knows.
 */
export function penAfter(
  command: Exclude<Command, { op: 'close' }>,
): [number, number] {
  if (command.op === 'ellipse') return [command.x + command.rx, command.y]
  if (command.op !== 'arc') return [command.x, command.y]
  const end = command.start + sweepOf(command)
  return [
    command.x + command.radius * Math.cos(end),
    command.y + command.radius * Math.sin(end),
  ]
}

/** Closing ends the contour: whatever comes next starts a new one at the same place. */
function closeLast(contours: Contour[]): void {
  const last = contours.at(-1)
  if (!last) return
  last.closed = true
  contours.push({ points: last.points.slice(0, 2), closed: false })
}

/** The contour a segment continues: the last one (a close or an ellipse leaves one open after it), or a new one where the segment starts. */
function openContour(contours: Contour[], command: Segment): Contour {
  const last = contours.at(-1)
  if (last) return last
  const fresh = { points: startOf(command), closed: false }
  return (contours.push(fresh), fresh)
}

export type Segment = Exclude<Command, { op: 'move' | 'close' | 'ellipse' }>

/** Where a segment with no point before it starts, as Canvas 2D does: its own first point. */
export function startOf(command: Segment): [number, number] {
  if (command.op === 'arc') return arcPoint(command, command.start)
  if (command.op === 'line') return [command.x, command.y]
  if (command.op === 'quadratic') return [command.cx, command.cy]
  return [command.c1x, command.c1y]
}

function segmentPoints(
  points: number[],
  command: Segment,
  tolerance: number,
): number[] {
  const [x0, y0] = points.slice(-2) as [number, number]
  if (command.op === 'line') return [command.x, command.y]
  if (command.op === 'arc') return arcPoints(command, tolerance)
  if (command.op === 'quadratic')
    return curve(quadratic(x0, y0, command), tolerance)
  return curve(cubic(x0, y0, command), tolerance)
}

/** A curve as a function of t from 0 to 1, and the length of its control polygon. */
interface Curve {
  at(t: number): [number, number]
  readonly reach: number
}

function quadratic(
  x0: number,
  y0: number,
  c: Extract<Command, { op: 'quadratic' }>,
): Curve {
  const at = (t: number): [number, number] => {
    const [a, b, d] = [(1 - t) ** 2, 2 * (1 - t) * t, t ** 2]
    return [a * x0 + b * c.cx + d * c.x, a * y0 + b * c.cy + d * c.y]
  }
  return { at, reach: length([x0, y0, c.cx, c.cy, c.x, c.y]) }
}

function cubic(
  x0: number,
  y0: number,
  c: Extract<Command, { op: 'bezier' }>,
): Curve {
  const at = (t: number): [number, number] => {
    const u = 1 - t
    const [a, b, d, e] = [u ** 3, 3 * u * u * t, 3 * u * t * t, t ** 3]
    return [
      a * x0 + b * c.c1x + d * c.c2x + e * c.x,
      a * y0 + b * c.c1y + d * c.c2y + e * c.y,
    ]
  }
  return { at, reach: length([x0, y0, c.c1x, c.c1y, c.c2x, c.c2y, c.x, c.y]) }
}

/**
 * Points along a curve: more for a longer curve and a finer tolerance.
 * The control polygon's length bounds the curve's; its square root keeps
 * small curves cheap and big ones smooth.
 */
function curve(shape: Curve, tolerance: number): number[] {
  const count = Math.min(
    512,
    Math.max(2, Math.ceil(Math.sqrt(shape.reach / tolerance))),
  )
  return Array.from({ length: count }, (_, i) =>
    shape.at((i + 1) / count),
  ).flat()
}

/**
 * How many segments keep a circle of `radius` within `tolerance`, for
 * `sweep` radians. A whole turn takes a multiple of 4: even each way, so
 * its points fall on its axes and it is as wide and tall as it is drawn
 * (an odd count would reach one side and not the other).
 */
export function arcSegments(
  radius: number,
  sweep: number,
  tolerance: number,
): number {
  const ratio = Math.min(1, tolerance / Math.max(radius, tolerance))
  const angle = 2 * Math.acos(1 - ratio) // the widest step whose chord stays within tolerance
  const count = Math.min(1024, Math.max(1, Math.ceil(Math.abs(sweep) / angle)))
  return Math.abs(sweep) >= 2 * Math.PI ? Math.ceil(count / 4) * 4 : count
}

function arcPoints(
  arc: Extract<Command, { op: 'arc' }>,
  tolerance: number,
): number[] {
  const sweep = sweepOf(arc)
  const count = arcSegments(arc.radius, sweep, tolerance)
  const head = arcPoint(arc, arc.start)
  const rest = Array.from({ length: count }, (_, i) =>
    arcPoint(arc, arc.start + (sweep * (i + 1)) / count),
  )
  return [...head, ...rest.flat()]
}

/** The signed angle an arc turns, as Canvas 2D reads start, end and direction. */
export function sweepOf({
  start,
  end,
  anticlockwise,
}: Extract<Command, { op: 'arc' }>): number {
  const full = 2 * Math.PI
  let sweep = end - start
  if (!anticlockwise && sweep < 0) sweep = (sweep % full) + full
  if (anticlockwise && sweep > 0) sweep = (sweep % full) - full
  return Math.abs(end - start) >= full ? (anticlockwise ? -full : full) : sweep
}

function arcPoint(
  arc: { x: number; y: number; radius: number },
  angle: number,
): [number, number] {
  return [
    arc.x + arc.radius * Math.cos(angle),
    arc.y + arc.radius * Math.sin(angle),
  ]
}

function ellipsePoints(
  e: Extract<Command, { op: 'ellipse' }>,
  tolerance: number,
): Contour {
  const count = Math.max(
    8,
    arcSegments(Math.max(e.rx, e.ry), 2 * Math.PI, tolerance),
  )
  const at = (i: number) => {
    const angle = (2 * Math.PI * i) / count
    return [e.x + e.rx * Math.cos(angle), e.y + e.ry * Math.sin(angle)]
  }
  const points = Array.from({ length: count }, (_, i) => at(i)).flat()
  return { points, closed: true }
}

/** The length of a run of points. */
function length(points: readonly number[]): number {
  let total = 0
  for (let i = 2; i < points.length; i += 2)
    total += Math.hypot(
      points[i]! - points[i - 2]!,
      points[i + 1]! - points[i - 1]!,
    )
  return total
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
