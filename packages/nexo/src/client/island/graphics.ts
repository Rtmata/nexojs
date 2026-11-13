import type { Common } from './nodes'
import type { Command } from './vector/path'
import type { StrokeStyle } from './vector/stroke'

/** A colour as four numbers from 0 to 1, premultiplied as the backend draws it: half-transparent red is `[0.5, 0, 0, 0.5]`. */
export type Color = readonly [number, number, number, number]

/** What a graphics node has drawn so far: fills (with their holes) and strokes, each with its path. */
export type Drawn =
  | {
      readonly kind: 'fill'
      readonly path: Command[]
      readonly color: Color
      readonly holes: Command[][]
    }
  | {
      readonly kind: 'stroke'
      readonly path: Command[]
      readonly color: Color
      readonly style: StrokeStyle
    }

/**
 * Shapes as plain data: the path being written, what was filled and
 * stroked, and a version that each change moves on (so its triangles are
 * made again only when it changed).
 */
export interface Graphics extends Common {
  readonly kind: 'graphics'
  path: Command[]
  drawn: Drawn[]
  version: number
}

const COMMON = (): Common => ({
  x: 0,
  y: 0,
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
  alpha: 1,
  visible: true,
  z: 0,
})

/**
 * An empty graphics node: write a path, then `fill` or `stroke` it.
 *
 *   const g = graphics({ x: 50 })
 *   rect(g, 0, 0, 100, 60)
 *   fill(g, [0.27, 0.48, 0.62, 1])
 */
export function graphics(fields: Partial<Common> = {}): Graphics {
  return {
    ...COMMON(),
    ...fields,
    kind: 'graphics',
    path: [],
    drawn: [],
    version: 0,
  }
}

function write(g: Graphics, ...commands: Command[]): void {
  g.path.push(...commands)
  g.version++
}

/** Starts a new run of the path at (x, y). */
export function moveTo(g: Graphics, x: number, y: number): void {
  write(g, { op: 'move', x, y })
}

/** A straight line to (x, y). */
export function lineTo(g: Graphics, x: number, y: number): void {
  write(g, { op: 'line', x, y })
}

/** A curve to (x, y) bent towards one control point. */
export function quadraticTo(
  g: Graphics,
  cx: number,
  cy: number,
  x: number,
  y: number,
): void {
  write(g, { op: 'quadratic', cx, cy, x, y })
}

/** A curve to (x, y) bent by two control points. */
export function bezierTo(
  g: Graphics,
  c1x: number,
  c1y: number,
  c2x: number,
  c2y: number,
  x: number,
  y: number,
): void {
  write(g, { op: 'bezier', c1x, c1y, c2x, c2y, x, y })
}

/** An arc round (x, y), from `start` to `end` in radians, clockwise unless `anticlockwise` (y down, as Canvas 2D). */
export function arc(
  g: Graphics,
  x: number,
  y: number,
  radius: number,
  start: number,
  end: number,
  anticlockwise = false,
): void {
  write(g, { op: 'arc', x, y, radius, start, end, anticlockwise })
}

/** Back to where the run started: the run closes on itself. */
export function closePath(g: Graphics): void {
  write(g, { op: 'close' })
}

/** A rectangle, as its own closed run. */
export function rect(
  g: Graphics,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  poly(g, [x, y, x + width, y, x + width, y + height, x, y + height])
}

/** A circle, as its own closed run. */
export function circle(
  g: Graphics,
  x: number,
  y: number,
  radius: number,
): void {
  const round = turn(x, y, radius, 0, 2 * Math.PI)
  write(g, { op: 'move', x: x + radius, y }, round, { op: 'close' })
}

/** An arc round (x, y) from `from` to `to`, clockwise. */
function turn(
  x: number,
  y: number,
  radius: number,
  from: number,
  to: number,
): Command {
  return { op: 'arc', x, y, radius, start: from, end: to, anticlockwise: false }
}

/** An ellipse, as its own closed run. */
export function ellipse(
  g: Graphics,
  x: number,
  y: number,
  rx: number,
  ry: number,
): void {
  write(g, { op: 'ellipse', x, y, rx, ry })
}

/** A run through `points` (`[x0, y0, x1, y1, …]`), closed unless `close` is false. */
export function poly(
  g: Graphics,
  points: readonly number[],
  close = true,
): void {
  const [x, y] = points as [number, number]
  const lines: Command[] = []
  for (let i = 2; i + 1 < points.length; i += 2)
    lines.push({ op: 'line', x: points[i]!, y: points[i + 1]! })
  write(
    g,
    { op: 'move', x, y },
    ...lines,
    ...(close ? [{ op: 'close' } as const] : []),
  )
}

/** A rectangle with round corners of `radius` (no more than half its sides). */
export function roundRect(
  g: Graphics,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2))
  const [right, bottom, q] = [x + width, y + height, Math.PI / 2]
  const corner = (cx: number, cy: number, from: number) =>
    turn(cx, cy, r, from, from + q)
  write(g, { op: 'move', x: x + r, y }, corner(right - r, y + r, -q))
  write(g, corner(right - r, bottom - r, 0), corner(x + r, bottom - r, q))
  write(g, corner(x + r, y + r, Math.PI), { op: 'close' })
}

/** Fills the path written since the last fill or stroke, and starts a new one. */
export function fill(g: Graphics, color: Color): void {
  const path = taken(g, 'fill')
  g.drawn.push({ kind: 'fill', path, color, holes: [] })
}

/** Strokes the path written since the last fill or stroke, and starts a new one. */
export function stroke(
  g: Graphics,
  style: StrokeStyle & { readonly color: Color },
): void {
  const { color, ...line } = style
  g.drawn.push({ kind: 'stroke', path: taken(g, 'stroke'), color, style: line })
}

/** Takes the path written since the last fill, stroke or cut out of the last fill: a hole. */
export function cut(g: Graphics): void {
  const last = g.drawn.at(-1)
  if (last?.kind !== 'fill')
    throw new Error(
      'island: cut needs a filled shape just before it: fill one, then draw the hole and cut',
    )
  last.holes.push(taken(g, 'cut'))
}

/** Empties the node: no path, nothing drawn, to draw again. */
export function erase(g: Graphics): void {
  g.path = []
  g.drawn = []
  g.version++
}

/** The path written so far, taken for one use; none is a mistake worth saying. */
function taken(g: Graphics, use: string): Command[] {
  if (g.path.length === 0)
    throw new Error(
      `island: ${use} has no path; draw a shape (rect, circle, lineTo…) first`,
    )
  const path = g.path
  g.path = []
  g.version++
  return path
}
