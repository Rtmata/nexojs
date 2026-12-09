import { uvsOf, type Paint } from '../fills'
import type { Color, Drawn, SmoothGraphics } from '../graphics'
import type { FillRule } from './crossing'
import { crossedShapes, fillTriangles } from './fill'
import {
  boxOf,
  holesIn,
  holesOf,
  meshesOf,
  ownTolerance,
  placed,
  sameGeometry,
} from './mesh'
import { flatten, type Contour } from './path'
import {
  strokeTriangles,
  type Cap,
  type Join,
  type StrokeStyle,
} from './stroke'
import { moved, scaleOf, type Matrix } from '../matrix'

/**
 * Smooth graphics' geometry, as Pixi v8.23 builds it (graphics-smooth:
 * buildSmoothFill, buildSmoothLine, SmoothCircleBuilder,
 * SmoothSegmentPacker): every point a joint the GPU places where it
 * lands, with one pixel of coverage worked out across each edge. Each
 * run of a fill or stroke (a contour) is one part, so a `local` paint
 * spans its own box, as graphics' do.
 */
export interface SmoothPart {
  /** Nine numbers a vertex: previous point, the segment's two, next point (or a fill edge's bisector), and Pixi's `16 × joint + vertex number`. */
  readonly vertices: number[]
  /** One number a vertex: how far along its run (in the node's own pixels) its segment starts, as Pixi's packer counts it; what dashes are measured by. */
  readonly travel: number[]
  readonly indices: number[]
  /** A stroke's dashes, in its own pixels (a pixel line's in screen pixels); `null` for a fill or a solid line. */
  readonly dash: { readonly dash: number; readonly gap: number } | null
  /** A stroke's width, sign dropped (the same band either way, as graphics'); 0 for a fill. */
  readonly width: number
  readonly pixelLine: boolean
  readonly miterLimit: number
  readonly color: Color
  readonly paint: Paint | null
  /** Where a point of the node's own pixels reads its paint, `[a, b, c, d, tx, ty]`: what `uvsOf` gives, which is affine. */
  readonly uv: readonly [number, number, number, number, number, number]
  /** The box a `local` paint is laid over: this run's, a stroke's grown by its width. */
  readonly box: readonly [number, number, number, number]
}

/** Pixi's joint types (graphics-smooth const.ts): what the vertex shader does with a vertex. */
const NONE = 0
const JOINT_BEVEL = 4
const JOINT_MITER = 8
const JOINT_ROUND = 12
const JOINT_CAP_BUTT = 16
const JOINT_CAP_SQUARE = 18
const JOINT_CAP_ROUND = 20
const FILL_EXPAND = 24
const CAP_BUTT = 32
const CAP_SQUARE = 64
const CAP_ROUND = 96
/** Which of a fill-expand triangle's three points each vertex stands on, as Pixi's FILL_EXPAND_BASES. */
const FRINGE_1 = 1 << 8
const FRINGE_2 = 2 << 8

/** Points closer than this are one, as Pixi's `closePointEps`. */
const EPS = 1e-4

/** A fill edge's bisector is at most this long, as Pixi's MAX_BISECTOR: a sharp corner's fringe stays near it. */
const MAX_BISECTOR = 3

/** A version's parts, and which fill or stroke each came from, so the next version can keep those whose geometry didn't change. */
interface Built {
  readonly parts: SmoothPart[]
  readonly byDrawn: readonly { drawn: Drawn; parts: SmoothPart[] }[]
}

const made = new WeakMap<
  SmoothGraphics,
  {
    version: number
    byTolerance: Map<number, Built>
    before: Map<number, Built> | null
  }
>()

/**
 * The node's parts for its size on screen (`scale`), its curves within
 * the node's `curveTolerance` or else `tolerance`: made once per
 * version and per doubling of size, as graphics' triangles are. A fill
 * or stroke whose geometry is what it was in the version before, in the
 * same place in the list, keeps its joints and only takes its colour,
 * paint and dashes anew: a node erased and drawn again with other
 * colours or dashes builds no joints.
 */
export function smoothPartsOf(
  g: SmoothGraphics,
  scale: number,
  tolerance: number,
): SmoothPart[] {
  const own = ownTolerance(g, scale, tolerance)
  let known = made.get(g)
  if (known?.version !== g.version) {
    const before = known?.byTolerance ?? null
    known = { version: g.version, byTolerance: new Map(), before }
    made.set(g, known)
  }
  const built = known.byTolerance.get(own)
  if (built) return built.parts
  const was = known.before?.get(own)?.byDrawn
  const byDrawn = g.drawn.map((drawn, i) => {
    const old = was?.[i]
    const parts =
      old && sameGeometry(old.drawn, drawn)
        ? old.parts.map((part) => restyled(part, drawn))
        : partsOf(drawn, own)
    return { drawn, parts }
  })
  const parts = byDrawn.flatMap((d) => d.parts)
  known.byTolerance.set(own, { parts, byDrawn })
  return parts
}

/** A part with its joints kept and its colour, paint and dashes taken from `drawn`. */
function restyled(part: SmoothPart, drawn: Drawn): SmoothPart {
  const uv = drawn.paint ? affineUv(drawn.paint, part.box) : NO_UV
  const dash = drawn.kind === 'stroke' ? (drawn.style.dash ?? null) : null
  return { ...part, color: drawn.color, paint: drawn.paint, uv, dash }
}

const NO_UV = [0, 0, 0, 0, 0, 0] as const

/** A fill's or stroke's parts, one per contour. */
function partsOf(drawn: Drawn, tolerance: number): SmoothPart[] {
  const contours = flatten(drawn.path, tolerance)
  const holes = drawn.kind === 'fill' ? holesOf(drawn, tolerance) : []
  const parts: SmoothPart[] = []
  for (const contour of contours) {
    const joints: Joints = { verts: [], joints: [] }
    if (drawn.kind === 'fill') {
      const inner = holesIn(contour, holes).map((h) => [...h])
      fillJoints([...contour.points], inner, joints, drawn.rule)
    } else strokeJoints(contour, drawn.style, joints)
    const { vertices, travel, indices } = packed(joints)
    if (indices.length === 0) continue
    const style = drawn.kind === 'stroke' ? drawn.style : null
    const width = style ? Math.abs(style.width) : 0
    const pixelLine = style?.pixelLine === true
    // this run's own box: a local paint is laid over it alone, a stroke's grown by its width (a pixel line's is on screen, not in it)
    const [left, top, w, h] = boxOf([contour])
    const grow = style && !pixelLine ? style.width : 0
    const box = [left - grow, top - grow, w + 2 * grow, h + 2 * grow] as const
    parts.push({
      vertices,
      travel,
      indices,
      dash: style?.dash ?? null,
      width,
      pixelLine,
      miterLimit: style?.miterLimit ?? 10,
      color: drawn.color,
      paint: drawn.paint,
      uv: drawn.paint ? affineUv(drawn.paint, box) : NO_UV,
      box,
    })
  }
  return parts
}

/** `uvsOf` at three points: it is affine, so they give its matrix. */
function affineUv(
  paint: Paint,
  box: readonly [number, number, number, number],
): SmoothPart['uv'] {
  const [u0, v0, u1, v1, u2, v2] = uvsOf([0, 0, 1, 0, 0, 1], paint, box) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ]
  return [u1 - u0, v1 - v0, u2 - u0, v2 - v0, u0, v0]
}

/** Points and the joint at each, as Pixi's SmoothBuildData: a joint's own points start at twice its index. */
interface Joints {
  readonly verts: number[]
  readonly joints: number[]
}

/** Pixi's line cleanup (buildSmoothContextData): no repeated points, no point where the line turns straight back, a closed run's last point not its first again. */
function strokeJoints(contour: Contour, style: StrokeStyle, out: Joints): void {
  const points = contour.points
  if (points.length < 4) return
  const clean = [points[0]!, points[1]!]
  for (let k = 2; k < points.length; k += 2) {
    const [px, py] = [points[k - 2]!, points[k - 1]!]
    const [x, y] = [points[k]!, points[k + 1]!]
    if (Math.abs(px - x) >= EPS || Math.abs(py - y) >= EPS) clean.push(x, y)
  }
  if (clean.length <= 2) return
  const final = [clean[0]!, clean[1]!]
  for (let k = 2; k + 2 < clean.length; k += 2) {
    const [dx1, dy1] = [
      clean[k - 2]! - clean[k]!,
      clean[k - 1]! - clean[k + 1]!,
    ]
    const [dx2, dy2] = [
      clean[k + 2]! - clean[k]!,
      clean[k + 3]! - clean[k + 1]!,
    ]
    const straight = Math.abs(dx2 * dy1 - dy2 * dx1) < EPS * EPS
    if (straight && dx1 * dx2 + dy1 * dy2 < -EPS * EPS) continue // a point the line passes straight through
    final.push(clean[k]!, clean[k + 1]!)
  }
  final.push(clean.at(-2)!, clean.at(-1)!)
  if (final.length <= 2) return
  const closed = contour.closed
  if (closed) {
    const [fx, fy, lx, ly] = [
      final[0]!,
      final[1]!,
      final.at(-2)!,
      final.at(-1)!,
    ]
    if (Math.abs(fx - lx) < EPS && Math.abs(fy - ly) < EPS) final.length -= 2
  }
  lineJoints(final, closed, style.join ?? 'miter', style.cap ?? 'butt', out)
}

/** Pixi's buildSmoothLine: a joint per point, caps on an open run's ends. */
function lineJoints(
  points: readonly number[],
  closed: boolean,
  join: Join,
  cap: Cap,
  { verts, joints }: Joints,
): void {
  const len = points.length
  if (len <= 2) return
  const joint =
    join === 'bevel'
      ? JOINT_BEVEL
      : join === 'round'
        ? JOINT_ROUND
        : JOINT_MITER
  const capType =
    cap === 'square' ? CAP_SQUARE : cap === 'round' ? CAP_ROUND : CAP_BUTT
  let prevCap = 0
  let [prevX, prevY] = [0, 0]
  if (closed) {
    ;[prevX, prevY] = [points[len - 2]!, points[len - 1]!]
    joints.push(NONE)
  } else {
    ;[prevX, prevY] = [points[2]!, points[3]!]
    if (capType === CAP_ROUND) {
      verts.push(points[0]!, points[1]!)
      joints.push(NONE, CAP_ROUND)
    } else {
      prevCap = capType
      joints.push(NONE)
    }
  }
  verts.push(prevX, prevY)
  for (let i = 0; i < len; i += 2) {
    let endJoint = joint
    if (i + 2 >= len) {
      if (!closed) endJoint = NONE
    } else if (i + 4 >= len && !closed) {
      endJoint =
        capType === CAP_ROUND
          ? JOINT_CAP_ROUND
          : capType === CAP_SQUARE
            ? JOINT_CAP_SQUARE
            : JOINT_CAP_BUTT
    }
    endJoint += prevCap
    prevCap = 0
    verts.push(points[i]!, points[i + 1]!)
    joints.push(endJoint)
  }
  if (closed) {
    verts.push(points[0]!, points[1]!, points[2]!, points[3]!)
    joints.push(NONE, NONE)
  } else {
    verts.push(points[len - 4]!, points[len - 3]!)
    joints.push(NONE)
  }
}

/** Pixi's removeDuplicatePoints: no point repeated next to itself, nor the first at the end. */
function withoutRepeats(points: number[]): number[] {
  let n = 0
  for (let i = 0; i < points.length; i += 2) {
    const [x, y] = [points[i]!, points[i + 1]!]
    if (
      n > 0 &&
      Math.abs(x - points[n - 2]!) < EPS &&
      Math.abs(y - points[n - 1]!) < EPS
    )
      continue
    points[n++] = x
    points[n++] = y
  }
  while (
    n > 2 &&
    Math.abs(points[0]! - points[n - 2]!) < EPS &&
    Math.abs(points[1]! - points[n - 1]!) < EPS
  )
    n -= 2
  points.length = n
  return points
}

/** Pixi's getOrientationOfPoints: -1 one way round, 1 the other (and for fewer than three points). */
function orientationOf(points: readonly number[]): 1 | -1 {
  const m = points.length
  if (m < 6) return 1
  let area = 0
  for (let i = 0, x1 = points[m - 2]!, y1 = points[m - 1]!; i < m; i += 2) {
    const [x2, y2] = [points[i]!, points[i + 1]!]
    area += (x2 - x1) * (y2 + y1)
    ;[x1, y1] = [x2, y2]
  }
  return area < 0 ? -1 : 1
}

/** The points in the other order, in place. */
function reversed(points: number[]): number[] {
  for (let i = 0, j = points.length - 2; i < j; i += 2, j -= 2) {
    ;[points[i], points[j]] = [points[j]!, points[i]!]
    ;[points[i + 1], points[j + 1]] = [points[j + 1]!, points[i + 1]!]
  }
  return points
}

/**
 * Whether an outline is convex: every corner turns the same way (one
 * nearly straight counts either way), and it goes round once (its steps
 * across change direction twice), so a star drawn in one stroke, whose
 * corners all turn the same way, isn't.
 */
function isConvex(points: readonly number[]): boolean {
  const n = points.length / 2
  let [sign, changes, first, last] = [0, 0, 0, 0]
  for (let i = 0; i < n; i++) {
    const [i1, i2] = [((i + 1) % n) * 2, ((i + 2) % n) * 2]
    const cross =
      (points[i1]! - points[i * 2]!) * (points[i2 + 1]! - points[i1 + 1]!) -
      (points[i1 + 1]! - points[i * 2 + 1]!) * (points[i2]! - points[i1]!)
    const across = Math.sign(points[i1]! - points[i * 2]!)
    if (across && last && across !== last) changes++
    if (across && !first) first = across
    if (across) last = across
    if (Math.abs(cross) < EPS) continue
    if (sign === 0) sign = Math.sign(cross)
    else if (sign !== Math.sign(cross)) return false
  }
  if (first && last !== first) changes++
  return changes <= 2
}

/**
 * Pixi's buildSmoothFill with its edges smoothed: a convex outline
 * without holes as a fan from its middle (buildSmoothCircleFill), any
 * other as triangles pulled in a pixel at each corner along its
 * bisector, with two fringe triangles over each edge, a pixel in and a
 * pixel out, where its coverage is worked out. The triangles are
 * island's own (`fillTriangles`, Pixi's are earcut's); each edge's
 * outside is found from the outline's turn (outlines one way, holes the
 * other), not from the triangle that owns it.
 */
function fillJoints(
  outline: number[],
  holes: number[][],
  out: Joints,
  rule: FillRule,
): void {
  withoutRepeats(outline)
  const rings = holes.map(withoutRepeats).filter((h) => h.length >= 6)
  if (outline.length < 6) return
  if (rings.length === 0 && isConvex(outline)) {
    let [cx, cy] = [0, 0]
    for (let i = 0; i < outline.length; i += 2) {
      cx += outline[i]!
      cy += outline[i + 1]!
    }
    const half = outline.length / 2
    return fanJoints(cx / half, cy / half, outline, out)
  }
  // outlines turning one way, holes the other: every edge's outward normal is then (dy, -dx)
  if (orientationOf(outline) === 1) reversed(outline)
  for (const hole of rings) if (orientationOf(hole) === -1) reversed(hole)
  const all = [outline, ...rings]
  const n = all.reduce((sum, ring) => sum + ring.length / 2, 0)
  const points: number[] = all.flat()
  const next = new Array<number>(n)
  const prev = new Array<number>(n)
  {
    let start = 0
    for (const ring of all) {
      const count = ring.length / 2
      for (let i = 0; i < count; i++) {
        next[start + i] = start + ((i + 1) % count)
        prev[start + i] = start + ((i + count - 1) % count)
      }
      start += count
    }
  }
  const normals = new Array<number>(n * 2).fill(0)
  for (let i = 0; i < n; i++) {
    const j = next[i]!
    const dx = points[j * 2]! - points[i * 2]!
    const dy = points[j * 2 + 1]! - points[i * 2 + 1]!
    const d = Math.hypot(dx, dy)
    if (d <= EPS) continue
    normals[i * 2] = dy / d
    normals[i * 2 + 1] = -dx / d
  }
  const bisectors = new Array<number>(n * 2)
  for (let i = 0; i < n; i++) {
    const p = prev[i]!
    let [nx1, ny1] = [normals[p * 2]!, normals[p * 2 + 1]!]
    let [nx2, ny2] = [normals[i * 2]!, normals[i * 2 + 1]!]
    if (nx1 === 0 && ny1 === 0) [nx1, ny1] = [nx2, ny2]
    else if (nx2 === 0 && ny2 === 0) [nx2, ny2] = [nx1, ny1]
    let [bx, by] = [nx1 + nx2, ny1 + ny2]
    const d = bx * nx1 + by * ny1
    if (d < EPS) [bx, by] = [nx1, ny1]
    else [bx, by] = [bx / d, by / d]
    const length = Math.hypot(bx, by)
    if (length > MAX_BISECTOR)
      [bx, by] = [(bx * MAX_BISECTOR) / length, (by * MAX_BISECTOR) / length]
    bisectors[i * 2] = bx
    bisectors[i * 2 + 1] = by
  }
  const { verts, joints } = out
  {
    // the inside, each corner pulled in a pixel: its triangles' corners are the rings' own points
    const indexOf = new Map<string, number>()
    for (let i = n - 1; i >= 0; i--)
      indexOf.set(`${points[i * 2]},${points[i * 2 + 1]}`, i)
    const triangles = fillTriangles(outline, rings, rule)
    // an outline that crosses itself has corners where it crosses, with no bisector: each outline of what is filled is smoothed on its own
    const crossed = triangles.some(
      (v, k) => k % 2 === 0 && !indexOf.has(`${v},${triangles[k + 1]}`),
    )
    const shapes = crossed ? crossedShapes(outline, rings, rule) : null
    if (shapes) {
      for (const shape of shapes)
        fillJoints(shape.outline, shape.holes, out, 'nonzero')
      return
    }
    for (let t = 0; t < triangles.length; t += 6) {
      const corners = [0, 1, 2].map(
        (k) =>
          indexOf.get(`${triangles[t + k * 2]},${triangles[t + k * 2 + 1]}`) ??
          -1,
      )
      if (corners.some((c) => c < 0)) continue
      joints.push(FILL_EXPAND, NONE, NONE, NONE, NONE, NONE)
      for (const c of corners) verts.push(points[c * 2]!, points[c * 2 + 1]!)
      for (const c of corners)
        verts.push(-bisectors[c * 2]!, -bisectors[c * 2 + 1]!)
    }
  }
  for (let a = 0; a < n; a++) {
    const [nx, ny] = [normals[a * 2]!, normals[a * 2 + 1]!]
    if (nx === 0 && ny === 0) continue
    const b = next[a]!
    const [ax, ay, bx, by] = [
      points[a * 2]!,
      points[a * 2 + 1]!,
      points[b * 2]!,
      points[b * 2 + 1]!,
    ]
    // a point inside, across the edge from its outside: what turns the edge's normal the right way on the GPU (Pixi uses the triangle owning the edge)
    const d = Math.hypot(bx - ax, by - ay)
    const [cx, cy] = [(ax + bx) / 2 - nx * d, (ay + by) / 2 - ny * d]
    const [bax, bay, bbx, bby] = [
      bisectors[a * 2]!,
      bisectors[a * 2 + 1]!,
      bisectors[b * 2]!,
      bisectors[b * 2 + 1]!,
    ]
    joints.push(FILL_EXPAND + 2 + FRINGE_1, NONE, NONE, NONE, NONE, NONE)
    verts.push(cx, cy, ax, ay, bx, by, -bax, -bay, -bbx, -bby, bbx, bby)
    joints.push(FILL_EXPAND + 2 + FRINGE_2, NONE, NONE, NONE, NONE, NONE)
    verts.push(cx, cy, ax, ay, bx, by, -bax, -bay, bbx, bby, bax, bay)
  }
}

/** Pixi's buildSmoothCircleFill: a triangle from (cx, cy) to each edge, the edge's corners pushed a pixel out along their bisectors. */
function fanJoints(
  cx: number,
  cy: number,
  points: number[],
  { verts, joints }: Joints,
): void {
  if (orientationOf(points) > 0) reversed(points)
  const len = points.length
  let [x1, y1] = [points[len - 2]!, points[len - 1]!]
  let [nx1, ny1] = [y1 - points[len - 3]!, points[len - 4]! - x1]
  const n1 = Math.hypot(nx1, ny1)
  ;[nx1, ny1] = [nx1 / n1, ny1 / n1]
  let [bx1, by1] = [0, 0]
  for (let i = 0; i < len; i += 2) {
    const [x2, y2] = [points[i]!, points[i + 1]!]
    let [nx2, ny2] = [y2 - y1, x1 - x2]
    const n2 = Math.hypot(nx2, ny2)
    ;[nx2, ny2] = [nx2 / n2, ny2 / n2]
    let [bx2, by2] = [nx1 + nx2, ny1 + ny2]
    const b2 = nx2 * bx2 + ny2 * by2
    ;[bx2, by2] = [bx2 / b2, by2 / b2]
    if (i > 0) verts.push(bx2, by2)
    else [bx1, by1] = [bx2, by2]
    verts.push(cx, cy, x1, y1, x2, y2, 0, 0, bx2, by2)
    joints.push(FILL_EXPAND + 2, NONE, NONE, NONE, NONE, NONE)
    ;[x1, y1, nx1, ny1] = [x2, y2, nx2, ny2]
  }
  verts.push(bx1, by1)
}

/** How many vertices each joint type makes, as Pixi's SmoothSegmentPacker. */
const VERTS_BY_JOINT = (() => {
  const v = new Array<number>(256).fill(0)
  for (let i = 0; i < 8; i++) v[FILL_EXPAND + i] = 3
  for (const base of [JOINT_BEVEL, JOINT_ROUND])
    for (let i = 0; i < 4; i++) v[base + i] = 9
  v[JOINT_MITER] = v[JOINT_MITER + 1] = 9
  v[JOINT_MITER + 2] = v[JOINT_MITER + 3] = 4
  v[JOINT_CAP_BUTT] = v[JOINT_CAP_BUTT + 1] = 4
  v[JOINT_CAP_SQUARE] = v[JOINT_CAP_SQUARE + 1] = 4
  v[JOINT_CAP_ROUND] = v[JOINT_CAP_ROUND + 1] = 9
  v[CAP_ROUND] = 4
  return v
})()

/** Which of a fill-expand triangle's points each of its three vertices stands on, by its base (the joint's bits above 8). */
const FILL_BASES = [
  [0, 1, 2],
  [1, 2, 2],
  [1, 2, 1],
]

/** Pixi's packInterleavedGeometry, without the distance along the line (no dashes yet): nine numbers a vertex, and the triangles over them. */
function packed({ verts, joints }: Joints): {
  vertices: number[]
  travel: number[]
  indices: number[]
} {
  const vertices: number[] = []
  const travel: number[] = []
  const indices: number[] = []
  let index = 0
  let along = 0 // how far along the run each segment starts, as Pixi's packer counts it
  for (let j = 0; j < joints.length; j++) {
    const full = joints[j]!
    const prevCap = full & ~31
    const joint = full & 31
    if (joint >= FILL_EXPAND) {
      const bases = FILL_BASES[full >> 8]!
      for (let i = 0; i < 3; i++) {
        vertices.push(
          ...[verts[j * 2]!, verts[j * 2 + 1]!],
          ...[verts[j * 2 + 2]!, verts[j * 2 + 3]!],
          ...[verts[j * 2 + 4]!, verts[j * 2 + 5]!],
          ...[verts[(j + 3 + i) * 2]!, verts[(j + 3 + i) * 2 + 1]!],
          16 * joint + bases[i]!,
        )
        travel.push(along)
      }
      indices.push(index, index + 1, index + 2)
      index += 3
      continue
    }
    const vs = VERTS_BY_JOINT[joint]! + VERTS_BY_JOINT[prevCap]!
    if (vs === 0) continue
    const [x1, y1, x2, y2] = [
      verts[j * 2]!,
      verts[j * 2 + 1]!,
      verts[j * 2 + 2]!,
      verts[j * 2 + 3]!,
    ]
    const length = Math.sqrt((x2 - x1) ** 2 + (y2 - y1) ** 2)
    if (VERTS_BY_JOINT[joint] === 0) along -= length // a cap alone: its segment was counted already
    const [prevX, prevY] = [verts[j * 2 - 2]!, verts[j * 2 - 1]!]
    const [nextX, nextY] =
      (joint & ~2) !== JOINT_CAP_BUTT
        ? [verts[j * 2 + 4]!, verts[j * 2 + 5]!]
        : [x1, y1]
    for (let i = 0; i < vs; i++) {
      vertices.push(prevX, prevY, x1, y1, x2, y2, nextX, nextY, 16 * full + i)
      travel.push(along)
    }
    along += length
    indices.push(index, index + 1, index + 2, index, index + 2, index + 3)
    for (let k = 5; k + 1 < vs; k++)
      indices.push(index + 4, index + k, index + k + 1)
    index += vs
  }
  return { vertices, travel, indices }
}

/**
 * What a smooth graphics node covers through `world`, as triangles in
 * that space: its fills' and strokes' shapes as graphics' are, without
 * the coverage at their edges (Pixi measures and hits them so too). A
 * `pixelLine` stroke is `width × pixel` wide there, its joins and caps
 * as drawn: `pixel` is how many units of that space a screen pixel is
 * (a hit test's target pixels, or 1). What a mask writes into the
 * stencil, a filter measures, the hit test and the bounds read.
 */
export function smoothTrianglesOf(
  g: SmoothGraphics,
  world: Matrix,
  tolerance: number,
  pixel: number,
): number[][] {
  const meshes = meshesOf(g, scaleOf(world), tolerance)
  const own = ownTolerance(g, scaleOf(world), tolerance)
  return g.drawn.map((drawn, i) => {
    if (drawn.kind !== 'stroke' || drawn.style.pixelLine !== true)
      return placed(meshes[i]!, world)
    const style = {
      ...drawn.style,
      width: Math.abs(drawn.style.width) * pixel,
      pixelLine: false,
    }
    const onScreen = ownTolerance(g, 1, tolerance) // the stroke's own joins, cut as finely on screen as its curves
    return flatten(drawn.path, own).flatMap(({ points, closed }) =>
      strokeTriangles(moved(points, world), closed, style, onScreen),
    )
  })
}
