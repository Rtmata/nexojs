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
  if (command.op === 'ellipse')
    return void contours.push(ellipsePoints(command, tolerance))
  const current = openContour(contours, command)
  current.points.push(...segmentPoints(current.points, command, tolerance))
}

/** Closing ends the contour: whatever comes next starts a new one at the same place. */
function closeLast(contours: Contour[]): void {
  const last = contours.at(-1)
  if (!last) return
  last.closed = true
  contours.push({ points: last.points.slice(0, 2), closed: false })
}

/** The contour a segment continues: the last open one, or a new one where the segment starts. */
function openContour(contours: Contour[], command: Segment): Contour {
  const last = contours.at(-1)
  if (last && !last.closed) return last
  const fresh = {
    points: last ? last.points.slice(-2) : startOf(command),
    closed: false,
  }
  return (contours.push(fresh), fresh)
}

type Segment = Exclude<Command, { op: 'move' | 'close' | 'ellipse' }>

/** Where a segment with no point before it starts, as Canvas 2D does: its own first point. */
function startOf(command: Segment): number[] {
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

/** How many segments keep a circle of `radius` within `tolerance`, for `sweep` radians. */
export function arcSegments(
  radius: number,
  sweep: number,
  tolerance: number,
): number {
  const ratio = Math.min(1, tolerance / Math.max(radius, tolerance))
  const angle = 2 * Math.acos(1 - ratio) // the widest step whose chord stays within tolerance
  return Math.min(1024, Math.max(1, Math.ceil(Math.abs(sweep) / angle)))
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
