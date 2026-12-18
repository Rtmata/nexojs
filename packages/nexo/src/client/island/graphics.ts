import { premultiplied, straight } from '../color/css'
import { checkPlacing, type FillStyle, type Paint } from './fills'
import { IDENTITY } from './matrix'
import type { ColorSource, TextureLike } from '../line/nodes'
import { COMMON, type Common } from './nodes'
import {
  arcCurves,
  penAfter,
  startOf,
  type Command,
  type Segment,
} from './vector/path'
import type { FillRule } from './vector/crossing'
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
      /** Which parts of an outline that crosses itself are inside. */
      readonly rule: FillRule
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
   * How far its curves' segments may stray from them on screen, in real
   * pixels (the target's): circles, ellipses, arcs, round corners and Bézier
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
 * Shapes as a graphics node holds them, drawn with smooth edges worked
 * out on the GPU, as Pixi's `SmoothGraphics`: each edge of a fill or
 * stroke gets about one pixel of coverage where it lands, so it is
 * smooth without multisampling (a surface or framebuffer made without
 * `antialias`), at any size. Written with the same calls as `graphics`
 * (`rect`, `fill`, `stroke`, `svg`…). As a graphics node's, its
 * `batchMode` says how its shapes reach the GPU: moved into one shared
 * smooth batch each draw, with the smooth nodes around it, or recorded
 * once for each size its curves are made at (and each resolution, for a
 * `pixelLine`) and drawn under its matrix and tint. A stroke's
 * `pixelLine` keeps its `width` in CSS pixels (scene pixels at the
 * draw's `resolution`) whatever the node's scale, with its joins and caps.
 */
export interface SmoothGraphics extends Common {
  readonly kind: 'smoothGraphics'
  path: Command[]
  drawn: Drawn[]
  version: number
  /** As a graphics node's: how far its curves' segments may stray from them on screen; `null` takes the renderer's. */
  curveTolerance: number | null
  /**
   * As a graphics node's, with Pixi's names: `batch`, moved into the
   * shared smooth batch on every draw (one draw call for many small
   * shapes); `no-batch`, recorded on the GPU once and drawn from there
   * under its matrix and tint (a draw call of its own, no copying per
   * frame); `auto`, the default, keeps it on the GPU from 140 vertices
   * (its joints, every fill and stroke counted), where moving them each
   * frame costs more than a draw call of its own.
   */
  batchMode: 'auto' | 'batch' | 'no-batch'
  /**
   * Dashes `dash` long, `gap` apart for every stroke of the node over its
   * own (as `stroke`'s `dash`), its solid ones too; `null`, the default,
   * each stroke its own. Read at each draw, as `tint` is: changing it
   * builds and records nothing again, so dashes can change every frame.
   *
   *   routes.dash = { dash: 12 + Math.sin(t) * 8, gap: 6 }
   */
  dash: { readonly dash: number; readonly gap: number } | null
}

/**
 * An empty smooth graphics node: drawn with the same calls as `graphics`.
 *
 *   const badge = smoothGraphics({ x: 50 })
 *   circle(badge, 0, 0, 40)
 *   fill(badge, 0xde3249)
 *   stroke(badge, { width: 2, fill: 'white' })
 */
export function smoothGraphics(
  fields: Partial<
    Common & Pick<SmoothGraphics, 'curveTolerance' | 'batchMode' | 'dash'>
  > = {},
): SmoothGraphics {
  return {
    ...COMMON(),
    curveTolerance: null,
    batchMode: 'auto',
    dash: null,
    ...fields,
    kind: 'smoothGraphics',
    path: [],
    drawn: [],
    version: 0,
  }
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

/** Adds commands to the path being written: what every path function does (and `svgPath`). A list, not rest arguments, and pushed one by one: a million commands spread into a call are too many arguments for it. */
export function write(
  g: Graphics | SmoothGraphics,
  commands: readonly Command[],
): void {
  for (const command of commands) g.path.push(command)
  g.version++
}

/** Starts a new run of the path at (x, y). */
export function moveTo(
  g: Graphics | SmoothGraphics,
  x: number,
  y: number,
): void {
  write(g, [{ op: 'move', x, y }])
}

/** A straight line to (x, y). */
export function lineTo(
  g: Graphics | SmoothGraphics,
  x: number,
  y: number,
): void {
  write(g, [{ op: 'line', x, y }])
}

/** A curve to (x, y) bent towards one control point. */
export function quadraticTo(
  g: Graphics | SmoothGraphics,
  cx: number,
  cy: number,
  x: number,
  y: number,
): void {
  write(g, [{ op: 'quadratic', cx, cy, x, y }])
}

/** A curve to (x, y) bent by two control points. */
export function bezierTo(
  g: Graphics | SmoothGraphics,
  c1x: number,
  c1y: number,
  c2x: number,
  c2y: number,
  x: number,
  y: number,
): void {
  write(g, [{ op: 'bezier', c1x, c1y, c2x, c2y, x, y }])
}

/** An arc round (x, y), from `start` to `end` in radians, clockwise unless `anticlockwise` (y down, as Canvas 2D). */
export function arc(
  g: Graphics | SmoothGraphics,
  x: number,
  y: number,
  radius: number,
  start: number,
  end: number,
  anticlockwise = false,
): void {
  write(g, [{ op: 'arc', x, y, radius, start, end, anticlockwise }])
}

/** Back to where the run started: the run closes on itself. */
export function closePath(g: Graphics | SmoothGraphics): void {
  write(g, [{ op: 'close' }])
}

/** A rectangle, as its own closed run. */
export function rect(
  g: Graphics | SmoothGraphics,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  poly(g, [x, y, x + width, y, x + width, y + height, x, y + height])
}

/** A circle, as its own closed run. */
export function circle(
  g: Graphics | SmoothGraphics,
  x: number,
  y: number,
  radius: number,
): void {
  const round = turn(x, y, radius, 0, 2 * Math.PI)
  write(g, [{ op: 'move', x: x + radius, y }, round, { op: 'close' }])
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
  g: Graphics | SmoothGraphics,
  x: number,
  y: number,
  rx: number,
  ry: number,
): void {
  write(g, [{ op: 'ellipse', x, y, rx, ry }])
}

/** A run through `points` (`[x0, y0, x1, y1, …]`), closed unless `close` is false. */
export function poly(
  g: Graphics | SmoothGraphics,
  points: readonly number[],
  close = true,
): void {
  const [x, y] = points as [number, number]
  const run: Command[] = [{ op: 'move', x, y }]
  for (let i = 2; i + 1 < points.length; i += 2)
    run.push({ op: 'line', x: points[i]!, y: points[i + 1]! })
  if (close) run.push({ op: 'close' })
  write(g, run)
}

/** A rectangle with round corners of `radius` (no more than half its sides). */
export function roundRect(
  g: Graphics | SmoothGraphics,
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
  write(g, [{ op: 'move', x: x + r, y }, corner(right - r, y + r, -q)])
  write(g, [corner(right - r, bottom - r, 0), corner(x + r, bottom - r, q)])
  write(g, [corner(x + r, y + r, Math.PI), { op: 'close' }])
}

/**
 * A star of `points` points, `radius` out and `innerRadius` in (half the
 * radius when 0 or left out), its first point straight up turned by
 * `rotation`, corners going clockwise: Pixi's `star`.
 */
export function star(
  g: Graphics | SmoothGraphics,
  x: number,
  y: number,
  points: number,
  radius: number,
  innerRadius = 0,
  rotation = 0,
): void {
  const inner = innerRadius || radius / 2
  const corners: number[] = []
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 ? inner : radius
    const angle = (i * Math.PI * 2) / (points * 2) - Math.PI / 2 + rotation
    corners.push(x + r * Math.cos(angle), y + r * Math.sin(angle))
  }
  poly(g, corners)
}

/**
 * A regular polygon of `sides` corners (3 at least, whole) on a circle
 * of `radius`, its first corner straight up turned by `rotation`, the
 * others going anticlockwise: Pixi's `regularPoly`.
 */
export function regularPoly(
  g: Graphics | SmoothGraphics,
  x: number,
  y: number,
  radius: number,
  sides: number,
  rotation = 0,
): void {
  const count = Math.max(sides | 0, 3)
  const corners: number[] = []
  for (let i = 0; i < count; i++) {
    const angle = -Math.PI / 2 + rotation - (i * Math.PI * 2) / count
    corners.push(x + radius * Math.cos(angle), y + radius * Math.sin(angle))
  }
  poly(g, corners)
}

/**
 * A regular polygon with each corner rounded by a curve starting
 * `corner` along each side (no longer than a side allows; 0 or less is
 * `regularPoly`), going clockwise: Pixi's `roundPoly`.
 */
export function roundPoly(
  g: Graphics | SmoothGraphics,
  x: number,
  y: number,
  radius: number,
  sides: number,
  corner: number,
  rotation = 0,
): void {
  const count = Math.max(sides | 0, 3)
  if (corner <= 0) return regularPoly(g, x, y, radius, count, rotation)
  const along = Math.min(corner, radius * Math.sin(Math.PI / count) - 1e-3)
  const inside = ((count - 2) * Math.PI) / count / 2 // half a corner's angle
  for (let i = 0; i < count; i++) {
    const angle = (i * Math.PI * 2) / count - Math.PI / 2 + rotation
    const [cx, cy] = [
      x + radius * Math.cos(angle),
      y + radius * Math.sin(angle),
    ]
    const [inAngle, outAngle] = [
      angle + Math.PI + inside,
      angle - Math.PI - inside,
    ]
    const from = [
      cx + along * Math.cos(inAngle),
      cy + along * Math.sin(inAngle),
    ] as const
    if (i === 0) moveTo(g, ...from)
    else lineTo(g, ...from)
    quadraticTo(
      g,
      cx,
      cy,
      cx + along * Math.cos(outAngle),
      cy + along * Math.sin(outAngle),
    )
  }
  closePath(g)
}

/** A corner of `roundShape`: its own `radius` beside the shape's, or 0 to keep it sharp. */
export interface RoundCorner {
  readonly x: number
  readonly y: number
  readonly radius?: number
}

/**
 * A polygon through `points` with each corner rounded by `radius` (a
 * point's own `radius` wins; 0 keeps it sharp), by arcs, or by quadratic
 * curves with `useQuadratic`; a radius too large for its sides is
 * shortened. Fewer than 3 points draw nothing. Pixi's `roundShape`.
 */
export function roundShape(
  g: Graphics | SmoothGraphics,
  points: readonly RoundCorner[],
  radius: number,
  useQuadratic = false,
): void {
  if (points.length < 3) return
  const count = points.length
  if (useQuadratic) {
    // each corner: from radius back along the side in, a curve through the corner, to radius along the side out
    const toward = (a: RoundCorner, b: RoundCorner, reach: number) => {
      const length = Math.hypot(b.x - a.x, b.y - a.y)
      if (length < 1e-4) return [a.x, a.y] as const
      const k = Math.min(length / 2, reach) / length
      return [a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k] as const
    }
    for (let i = 0; i < count; i++) {
      const at = points[(i + 1) % count]!
      const reach = at.radius ?? radius
      if (reach <= 0) {
        if (i === 0) moveTo(g, at.x, at.y)
        else lineTo(g, at.x, at.y)
        continue
      }
      const from = toward(at, points[i]!, reach)
      const to = toward(at, points[(i + 2) % count]!, reach)
      if (i === 0) moveTo(g, ...from)
      else lineTo(g, ...from)
      quadraticTo(g, at.x, at.y, ...to)
    }
    return closePath(g)
  }
  // each corner an arc tangent to both its sides, as Pixi's roundedShapeArc
  const unit = (from: RoundCorner, to: RoundCorner) => {
    const [dx, dy] = [to.x - from.x, to.y - from.y]
    const length = Math.hypot(dx, dy)
    return { length, nx: dx / length, ny: dy / length }
  }
  const sharp = (i: number, p: RoundCorner) =>
    i === 0 ? moveTo(g, p.x, p.y) : lineTo(g, p.x, p.y)
  let before = points[count - 1]!
  for (let i = 0; i < count; i++) {
    const at = points[i]!
    const reach = at.radius ?? radius
    const after = points[(i + 1) % count]!
    const [v1, v2] = [unit(at, before), unit(at, after)]
    if (reach <= 0 || v1.length < 1e-4 || v2.length < 1e-4) {
      sharp(i, at)
      before = at
      continue
    }
    let angle = Math.asin(v1.nx * v2.ny - v1.ny * v2.nx)
    let side = 1
    let anticlockwise = false
    if (v1.nx * v2.nx - v1.ny * -v2.ny < 0) {
      if (angle < 0) angle = Math.PI + angle
      else {
        angle = Math.PI - angle
        side = -1
        anticlockwise = true
      }
    } else if (angle > 0) {
      side = -1
      anticlockwise = true
    }
    const half = angle / 2
    let out = Math.abs((Math.cos(half) * reach) / Math.sin(half))
    let r = reach
    if (out > Math.min(v1.length / 2, v2.length / 2)) {
      out = Math.min(v1.length / 2, v2.length / 2)
      r = Math.abs((out * Math.sin(half)) / Math.cos(half))
    }
    const cx = at.x + v2.nx * out - v2.ny * r * side
    const cy = at.y + v2.ny * out + v2.nx * r * side
    const start = Math.atan2(v1.ny, v1.nx) + (Math.PI / 2) * side
    const end = Math.atan2(v2.ny, v2.nx) - (Math.PI / 2) * side
    if (i === 0) moveTo(g, cx + Math.cos(start) * r, cy + Math.sin(start) * r)
    arc(g, cx, cy, r, start, end, anticlockwise)
    before = at
  }
  closePath(g)
}

/**
 * A rectangle with round corners of `fillet`, bitten inward when it is
 * negative, no more than half the smaller side either way; 0 is `rect`.
 * Pixi's `filletRect`.
 */
export function filletRect(
  g: Graphics | SmoothGraphics,
  x: number,
  y: number,
  width: number,
  height: number,
  fillet: number,
): void {
  if (fillet === 0) return rect(g, x, y, width, height)
  const most = Math.min(width, height) / 2
  const inset = Math.min(most, Math.max(-most, fillet))
  const [right, bottom] = [x + width, y + height]
  const inward = inset < 0 ? -inset : 0 // the corner arcs turn round a point inside, not the corner
  const size = Math.abs(inset)
  moveTo(g, x, y + size)
  arcTo(g, x + inward, y + inward, x + size, y, size)
  lineTo(g, right - size, y)
  arcTo(g, right - inward, y + inward, right, y + size, size)
  lineTo(g, right, bottom - size)
  arcTo(g, right - inward, bottom - inward, right - size, bottom, size)
  lineTo(g, x + size, bottom)
  arcTo(g, x + inward, bottom - inward, x, bottom - size, size)
  closePath(g)
}

/**
 * A rectangle with each corner cut off `chamfer` along both sides, no
 * more than half the smaller side; 0 or less is `rect`. Pixi's
 * `chamferRect`.
 */
export function chamferRect(
  g: Graphics | SmoothGraphics,
  x: number,
  y: number,
  width: number,
  height: number,
  chamfer: number,
): void {
  if (chamfer <= 0) return rect(g, x, y, width, height)
  const inset = Math.min(chamfer, Math.min(width, height) / 2)
  const [right, bottom] = [x + width, y + height]
  const corners = [
    ...[
      x + inset,
      y,
      right - inset,
      y,
      right,
      y + inset,
      right,
      bottom - inset,
    ],
    ...[
      right - inset,
      bottom,
      x + inset,
      bottom,
      x,
      bottom - inset,
      x,
      y + inset,
    ],
  ]
  for (let i = corners.length - 1; i >= 2; i -= 2)
    // cut corners that meet leave a point twice: once is enough
    if (corners[i] === corners[i - 2] && corners[i - 1] === corners[i - 3])
      corners.splice(i - 1, 2)
  poly(g, corners)
}

/** Where the path's pen is: the end of its last command, or null before any. */
function penOf(g: Graphics | SmoothGraphics): readonly [number, number] | null {
  const last = g.path.at(-1)
  if (!last) return null
  if (last.op === 'close') {
    // back at its run's start: where the last move or ellipse left the pen,
    // or else where the path's first segment began, a close before it
    // skipped (a close starts the next run where its own started, as
    // flatten does)
    for (let i = g.path.length - 2; i >= 0; i--) {
      const c = g.path[i]!
      if (c.op === 'move' || c.op === 'ellipse') return penAfter(c)
    }
    const first = g.path.find(
      (c): c is Segment =>
        c.op !== 'close' && c.op !== 'move' && c.op !== 'ellipse',
    )
    return first ? startOf(first) : null
  }
  return penAfter(last)
}

/**
 * Canvas 2D's `arcTo`: an arc of `radius` tangent to the line from the
 * pen to (x1, y1) and the line from there to (x2, y2), joined to the pen
 * by a straight line. In one line, or with radius 0, a line to (x1, y1);
 * with no pen yet, the path starts at (x1, y1). Pixi's `arcTo`.
 */
export function arcTo(
  g: Graphics | SmoothGraphics,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  radius: number,
): void {
  const pen = penOf(g)
  if (!pen) return moveTo(g, x1, y1)
  const [a1, b1] = [pen[1] - y1, pen[0] - x1]
  const [a2, b2] = [y2 - y1, x2 - x1]
  const cross = Math.abs(a1 * b2 - b1 * a2)
  if (cross < 1e-8 || radius === 0) {
    if (pen[0] !== x1 || pen[1] !== y1) lineTo(g, x1, y1)
    return
  }
  // the centre and the two touching points, from (x1, y1)
  const [dd, cc, tt] = [a1 * a1 + b1 * b1, a2 * a2 + b2 * b2, a1 * a2 + b1 * b2]
  const [k1, k2] = [
    (radius * Math.sqrt(dd)) / cross,
    (radius * Math.sqrt(cc)) / cross,
  ]
  const [j1, j2] = [(k1 * tt) / dd, (k2 * tt) / cc]
  const [cx, cy] = [k1 * b2 + k2 * b1, k1 * a2 + k2 * a1]
  const [px, py] = [b1 * (k2 + j1), a1 * (k2 + j1)]
  const [qx, qy] = [b2 * (k1 + j2), a2 * (k1 + j2)]
  arc(
    g,
    cx + x1,
    cy + y1,
    radius,
    Math.atan2(py - cy, px - cx),
    Math.atan2(qy - cy, qx - cx),
    b1 * a2 > b2 * a1,
  )
}

/**
 * An SVG elliptical arc from the pen to (x, y): radii `rx`, `ry`, the
 * ellipse turned `xAxisRotation` degrees, the large or small way and
 * clockwise or not as SVG's flags say; with no pen yet, from (0, 0).
 * The same arc as `svgPath`'s `A`. Pixi's `arcToSvg`.
 */
export function arcToSvg(
  g: Graphics | SmoothGraphics,
  rx: number,
  ry: number,
  xAxisRotation: number,
  largeArcFlag: number,
  sweepFlag: number,
  x: number,
  y: number,
): void {
  const from = penOf(g) ?? [0, 0]
  write(
    g,
    arcCurves(from, [x, y], {
      rx,
      ry,
      turn: xAxisRotation,
      large: largeArcFlag,
      sweep: sweepFlag,
    }),
  )
}

/**
 * Fills the path written since the last fill or stroke, and starts a new
 * one; with nothing written since, it fills the last one's path again
 * (stroke a line, then fill it), as Pixi does. It fills with any `ColorSource` (kept premultiplied), Pixi's
 * `{ color, alpha }`, a `linearGradient` or `radialGradient`, a
 * `pattern`, or `{ texture, matrix?, color?, textureSpace? }`. Where an
 * outline crosses itself (a star drawn in one stroke), `rule` says what
 * is inside, as Canvas 2D's `fill(rule)` and SVG's `fill-rule`:
 * `'nonzero'` (the default) what the outline goes round at all,
 * `'evenodd'` what it goes round an odd number of times.
 *
 *   fill(g, 'tomato')
 *   fill(g, [1, 0, 0, 0.5]) // half-transparent red
 *   fill(g, { color: 0xff0000, alpha: 0.5 }) // the same, as Pixi writes it
 *   fill(g, sky) // a gradient
 *   fill(g, 'gold', 'evenodd') // a star drawn in one stroke, its middle left empty
 */
export function fill(
  g: Graphics | SmoothGraphics,
  style: FillStyle,
  rule: FillRule = 'nonzero',
): void {
  const kept = keptStyle(style, 'fill')
  const path = pathToPaint(g, 'fill')
  g.drawn.push({ kind: 'fill', path, ...kept, holes: [], rule })
}

/** Where `image` puts a texture, and what it multiplies it by. */
export interface ImageOptions {
  /** Multiplies the texture: any `ColorSource`, white (none) by default. */
  readonly tint?: ColorSource
  readonly x?: number
  readonly y?: number
  /** The texture's own size by default. */
  readonly width?: number
  readonly height?: number
}

/**
 * A texture as a rectangle of its own, `width` × `height` at (x, y) (its
 * own size at 0, 0 by default), multiplied by `tint`: a fill with the
 * texture stretched over it, as Pixi's `GraphicsContext.texture`. The
 * path being written is left as it is; the rectangle is a fill like any
 * other (`cut` cuts a hole in it, `stroke` with nothing written since
 * outlines it). To move, turn or scale it, place the node, or a child.
 *
 *   image(g, panda, { x: 20, y: 20, width: 100, height: 100 })
 */
export function image(
  g: Graphics | SmoothGraphics,
  texture: TextureLike,
  options: ImageOptions = {},
): void {
  const { tint, x = 0, y = 0 } = options
  const r = texture.resolution ?? 1
  const { width = texture.width / r, height = texture.height / r } = options
  if (![x, y, width, height].every(Number.isFinite))
    throw new Error(
      `island: image takes finite x, y, width and height, not ${x}, ${y}, ${width} and ${height}`,
    )
  const kept = keptStyle({ texture, color: tint }, 'image')
  const path: Command[] = [
    { op: 'move', x, y },
    { op: 'line', x: x + width, y },
    { op: 'line', x: x + width, y: y + height },
    { op: 'line', x, y: y + height },
    { op: 'close' },
  ]
  g.drawn.push({ kind: 'fill', path, ...kept, holes: [], rule: 'nonzero' })
  g.version++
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
  g: Graphics | SmoothGraphics,
  style: StrokeStyle & { readonly fill: FillStyle },
): void {
  const { fill: paint, ...line } = style
  if (paint === undefined)
    throw new Error(
      'island: stroke needs fill (a colour, gradient, pattern or texture)',
    )
  // the dash copied, as a texture fill is: a later change to the object doesn't reach the drawn line
  const kept = keptStyle(paint, 'stroke')
  const drawnLine = line.dash
    ? { ...line, dash: dashOf(g, line.dash, 'stroke dash') }
    : line
  const path = pathToPaint(g, 'stroke')
  g.drawn.push({ kind: 'stroke', path, ...kept, style: drawnLine })
}

/** A stroke's dashes, checked and copied. They are worked out where each pixel lands, by smooth graphics' shader: a graphics node has none to give, so it says so instead of drawing a solid line. */
function dashOf(
  g: Graphics | SmoothGraphics,
  dash: NonNullable<StrokeStyle['dash']>,
  use: string,
): NonNullable<StrokeStyle['dash']> {
  if (g.kind !== 'smoothGraphics')
    throw new Error(
      `island: ${use}: dashes are drawn by smoothGraphics; this is a graphics node`,
    )
  const { dash: long, gap } = dash
  if (!(long >= 0 && gap >= 0 && Number.isFinite(long + gap)))
    throw new Error(
      `island: ${use} takes dash and gap of 0 or more, not ${long} and ${gap}`,
    )
  return { dash: long, gap }
}

/** A colour premultiplied, an alpha beside it multiplied in; a gradient or pattern as it is (frozen), over white; a texture fill copied, so a later change to it doesn't reach the shape. */
function keptStyle(
  style: FillStyle,
  use: string,
): { color: Color; paint: Paint | null } {
  const white = [1, 1, 1, 1] as const
  if (typeof style === 'object' && 'kind' in style)
    return { color: white, paint: style }
  if (typeof style === 'object' && 'color' in style && !('texture' in style)) {
    // Pixi's { color, alpha }: the alpha said once, in the colour or beside it
    const { color, alpha } = style
    if (alpha === undefined)
      return { color: premultiplied(color, 'island'), paint: null }
    const [r, g, b, a] = straight(color, 'island')
    if (!(alpha >= 0 && alpha <= 1))
      throw new Error(`island: ${use}: alpha is ${alpha}; it's from 0 to 1`)
    if (a < 1) {
      const shown =
        typeof color === 'string'
          ? `"${color}"`
          : `[${(color as readonly number[]).join(', ')}]`
      throw new Error(
        `island: ${use}: ${shown} has an alpha of its own, and alpha: ${alpha} beside it; write the alpha in one place: in the colour, or the colour opaque and alpha beside it`,
      )
    }
    return { color: [r * alpha, g * alpha, b * alpha, alpha], paint: null }
  }
  if (typeof style !== 'object' || !('texture' in style))
    return { color: premultiplied(style, 'island'), paint: null }
  const { texture, matrix = IDENTITY, color, textureSpace = 'local' } = style
  checkPlacing(matrix, use)
  const placed = Object.freeze({
    kind: 'texture' as const,
    texture,
    matrix: Object.freeze([...matrix] as const),
    textureSpace,
  })
  const tint = color === undefined ? white : premultiplied(color, 'island')
  return { color: tint, paint: placed }
}

/** Takes the path written since the last fill, stroke or cut out of the last fill: a hole. */
export function cut(g: Graphics | SmoothGraphics): void {
  const last = g.drawn.at(-1)
  if (last?.kind !== 'fill')
    throw new Error(
      'island: cut needs a filled shape just before it: fill one, then draw the hole and cut',
    )
  last.holes.push(taken(g, 'cut'))
}

/** Empties the node: no path, nothing drawn, to draw again. */
export function erase(g: Graphics | SmoothGraphics): void {
  g.path = []
  g.drawn = []
  g.version++
}

/**
 * The path a fill or stroke paints: the one written since the last fill
 * or stroke, or, with nothing written since, that one's again. Holes cut
 * since count as written, as Pixi counts them.
 */
function pathToPaint(g: Graphics | SmoothGraphics, use: string): Command[] {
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
function taken(g: Graphics | SmoothGraphics, use: string): Command[] {
  if (g.path.length === 0)
    throw new Error(
      `island: ${use} has no path; draw a shape (rect, circle, lineTo…) first`,
    )
  const path = g.path
  g.path = []
  g.version++
  return path
}
