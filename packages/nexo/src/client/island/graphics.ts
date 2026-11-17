import { premultiplied } from '../color/css'
import { checkPlacing, type FillStyle, type Paint } from './fills'
import { IDENTITY } from './matrix'
import { COMMON, type Common } from './nodes'
import type { Command } from './vector/path'
import type { StrokeStyle } from './vector/stroke'

/** A colour as `fill` and `stroke` keep it: four numbers from 0 to 1, premultiplied as the backend draws it (half-transparent red is `[0.5, 0, 0, 0.5]`). */
export type Color = readonly [number, number, number, number]

/**
 * What a graphics node has drawn so far: fills (with their holes) and
 * strokes, each with its path, its colour, and what it paints besides
 * (`paint`: a gradient, a pattern or a texture, multiplied by `color`;
 * `null` for the colour alone).
 */
export type Drawn =
  | {
      readonly kind: 'fill'
      readonly path: Command[]
      readonly color: Color
      readonly paint: Paint | null
      readonly holes: Command[][]
    }
  | {
      readonly kind: 'stroke'
      readonly path: Command[]
      readonly color: Color
      readonly paint: Paint | null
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
  /**
   * How far its curves' segments may stray from them on screen, in
   * screen pixels: circles, ellipses, arcs, round corners and Bézier
   * curves alike. Smaller is rounder and costs more triangles (0.03 is
   * about as fine as Pixi's circles). `null`, the default, takes the
   * renderer's `curveTolerance`. A change makes its triangles again.
   */
  curveTolerance: number | null
  /**
   * How its triangles reach the GPU, with Pixi's names: `batch`, moved
   * into the shared batch on every draw, with the sprites and shapes
   * around it (one draw call for many small shapes); `no-batch`, copied
   * to the GPU once for each size it is drawn at and drawn from there
   * under its matrix and tint (a draw call of its own, but no copying
   * per frame); `auto`, the default, keeps it on the GPU when it has
   * 210 points or more (its triangles' corners, every fill and stroke
   * counted), where moving them each frame costs more than a draw call
   * of its own.
   */
  batchMode: 'auto' | 'batch' | 'no-batch'
}

/**
 * An empty graphics node: write a path, then `fill` or `stroke` it.
 *
 *   const g = graphics({ x: 50 })
 *   rect(g, 0, 0, 100, 60)
 *   fill(g, 0x457b9d)
 */
export function graphics(
  fields: Partial<Common & Pick<Graphics, 'curveTolerance' | 'batchMode'>> = {},
): Graphics {
  return {
    ...COMMON(),
    curveTolerance: null,
    batchMode: 'auto',
    ...fields,
    kind: 'graphics',
    path: [],
    drawn: [],
    version: 0,
  }
}

/** Adds commands to the path being written: what every path function does (and `svgPath`). */
export function write(g: Graphics, ...commands: Command[]): void {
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

/**
 * Fills the path written since the last fill or stroke, and starts a new
 * one; with nothing written since, it fills the last one's path again
 * (stroke a line, then fill it), as Pixi does. It fills with any `ColorSource` (kept premultiplied), a
 * `linearGradient` or `radialGradient`, a `pattern`, or `{ texture,
 * matrix?, color?, textureSpace? }`.
 *
 *   fill(g, 'tomato')
 *   fill(g, [1, 0, 0, 0.5]) // half-transparent red
 *   fill(g, sky) // a gradient
 */
export function fill(g: Graphics, style: FillStyle): void {
  const kept = keptStyle(style, 'fill')
  const path = pathToPaint(g, 'fill')
  g.drawn.push({ kind: 'fill', path, ...kept, holes: [] })
}

/**
 * Strokes the path written since the last fill or stroke, and starts a
 * new one; with nothing written since, it strokes the last one's path
 * again (fill a rectangle, then outline it), as Pixi does. Its `fill` is what it paints with: anything `fill` takes.
 *
 *   stroke(g, { width: 4, fill: 0xffffff, cap: 'round' })
 *   stroke(g, { width: 2, fill: sky }) // a gradient
 */
export function stroke(
  g: Graphics,
  style: StrokeStyle & { readonly fill: FillStyle },
): void {
  const { fill: paint, ...line } = style
  if (paint === undefined)
    throw new Error(
      'island: stroke needs fill (a colour, gradient, pattern or texture)',
    )
  const kept = keptStyle(paint, 'stroke')
  const path = pathToPaint(g, 'stroke')
  g.drawn.push({ kind: 'stroke', path, ...kept, style: line })
}

/** A colour premultiplied; a gradient or pattern as it is (frozen), over white; a texture fill copied, so a later change to it doesn't reach the shape. */
function keptStyle(
  style: FillStyle,
  use: string,
): { color: Color; paint: Paint | null } {
  const white = [1, 1, 1, 1] as const
  if (typeof style === 'object' && 'kind' in style)
    return { color: white, paint: style }
  if (typeof style !== 'object' || !('texture' in style))
    return { color: premultiplied(style, 'island'), paint: null }
  const { texture, matrix = IDENTITY, color, textureSpace = 'local' } = style
  checkPlacing(matrix, use)
  const placed = Object.freeze({
    kind: 'texture' as const,
    texture,
    matrix,
    textureSpace,
  })
  const tint = color === undefined ? white : premultiplied(color, 'island')
  return { color: tint, paint: placed }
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

/**
 * The path a fill or stroke paints: the one written since the last fill
 * or stroke, or, with nothing written since, that one's again. Holes cut
 * since count as written, as Pixi counts them.
 */
function pathToPaint(g: Graphics, use: string): Command[] {
  const last = g.drawn.at(-1)
  const nothingSince =
    g.path.length === 0 &&
    last !== undefined &&
    (last.kind === 'stroke' || last.holes.length === 0)
  if (!nothingSince) return taken(g, use)
  g.version++
  return last.path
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
