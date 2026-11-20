import type { HitTest } from '../line/hit'
import type { PixelGrid } from './backend'
import { boundsAsDrawn } from './bounds'
import { gridOf } from './draw'
import {
  checkedCurveTolerance,
  DEFAULT_CURVE_TOLERANCE,
  meshesOf,
  placed,
} from './vector/mesh'
import {
  apply,
  IDENTITY,
  inverse,
  local,
  moved,
  scaleOf,
  times,
  type Matrix,
} from './matrix'
import type { Node } from './nodes'
import { framingOf } from './pixel-perfect'
import {
  checkedResolution,
  drawingOf,
  drawRootOf,
  type Renderer,
} from './renderer'
import { boxOf, cornersOf, sizeOf } from './shapes'
import { flat } from './strip'
import { smoothTrianglesOf } from './vector/smooth'

/** island's probe: the pointer in scene pixels, the transform from the space it is in to the scene, and the cached node it is in. */
export interface Probe {
  readonly global: readonly [number, number]
  readonly world: Matrix
  /** The nearest node with `cacheAsTexture` the probe is in (itself included), or null outside every cache: what it holds is drawn into its texture, so `hitTestOf` tests it there. */
  readonly cache: ProbeCache | null
  /** Inside a stencil mask (one not `soft`), which draws what it holds as it is: a node's `cacheAsTexture` there isn't used, so it isn't here either. */
  readonly masking: boolean
}

/** A node with `cacheAsTexture` a probe is in, and the caches around it. */
export interface ProbeCache {
  readonly node: Node
  /** From the node's own space to the space its texture is shown in: the scene's, or the next cache out's node's. */
  readonly placed: Matrix
  /** From the space the probe is in to the node's own. */
  readonly world: Matrix
  /** The cache this one is drawn into, or null when it is shown on the target. */
  readonly outer: ProbeCache | null
}

/**
 * island's hit test, for line's `events`: sprites, tilings, nine-slices
 * and text by their rectangle around the anchor; graphics and meshes by
 * their triangles; groups and particles by nothing of their own (their
 * `hitArea`, when set, is tested instead, by `events`). Curves are cut
 * at each node's own `curveTolerance`, or else 0.25 at scene size: for
 * scenes without a renderer. With one, `hitTestOf(view)` cuts them as it
 * draws them.
 *
 *   events(canvas, stage, { signal, view: mapPosition(view), hitTest })
 */
export const hitTest: HitTest<Probe> = {
  fromPointer: (x, y) => ({
    global: [x, y],
    world: IDENTITY,
    cache: null,
    masking: false,
  }),
  toLocal: (node, probe) => into(node as Node, probe, probe.masking),
  toMask: (node, probe) => {
    const mask = (node as Node).mask!
    return into(mask.node, probe, probe.masking || !mask.soft)
  },
  toPoint: (probe) => apply(inverse(probe.world), ...probe.global),
  contains: (node, probe) =>
    containsPoint(node as Node, probe.world, probe.global, {
      grid: undefined,
      tolerance: DEFAULT_CURVE_TOLERANCE,
      pixel: 1,
    }),
}

/** The probe carried into `node`'s own space, `masking` when it enters or is in a stencil mask. */
function into(node: Node, probe: Probe, masking: boolean): Probe {
  const own = local(node)
  const world = times(probe.world, own)
  const around = probe.cache
  const inside = around && { ...around, world: times(around.world, own) }
  const here = { global: probe.global, world, masking }
  if (!node.cacheAsTexture || masking) return { ...here, cache: inside }
  // a cache of its own: what is under it is drawn into its texture, placed where its quad shows
  const placed = inside ? inside.world : world
  const cache = { node, placed, world: IDENTITY, outer: around }
  return { ...here, cache }
}

/**
 * island's hit test for the scene `view` draws: `hitTest`, with each
 * shape as that renderer draws it. Curves are cut at its
 * `curveTolerance`, at its resolution or pixelPerfect zoom, and with
 * `roundPixels` or pixelPerfect's `pixelSnapping` every corner snaps to
 * the draw's grid, so a pointer near a circle's rim or a snapped edge
 * hits exactly what shows. Inside a node with `cacheAsTexture`, shapes
 * are tested in its texture as drawn there: curves cut at the cache's
 * resolution, corners snapped to whole texture pixels when the draw
 * snaps, and the pointer carried in through the cache's quad, snapped
 * as it shows. All of it is read on each test, as a draw reads it.
 *
 *   events(canvas, stage, { signal, view: mapPosition(view), hitTest: hitTestOf(view) })
 */
export function hitTestOf(view: Renderer): HitTest<Probe> {
  return {
    ...hitTest,
    contains: (node, probe) => {
      const tolerance = checkedCurveTolerance(view.curveTolerance)
      const root = drawRootOf(view)
      const onTarget: Drawn = {
        root,
        point: apply(root, ...probe.global),
        grid: gridOf(drawingOf(view), root),
      }
      const cache = probe.cache
      const drawn = cache ? inTexture(cache, onTarget, tolerance) : onTarget
      if (!drawn) return false // off the cache's quad, or it draws nothing
      const world = times(drawn.root, cache ? cache.world : probe.world)
      return containsPoint(node as Node, world, drawn.point, {
        grid: drawn.grid,
        tolerance,
        pixel: drawn.root[0], // target pixels per scene pixel: a smooth pixel line's width
      })
    },
  }
}

/**
 * Where a draw puts the shapes of one space: `root` from that space to
 * the pixels of the target they go into (its scale is the draw's pixels
 * per scene pixel), the pointer in those pixels, and the grid the draw
 * snaps to there.
 */
interface Drawn {
  readonly root: Matrix
  readonly point: readonly [number, number]
  readonly grid: PixelGrid | undefined
}

/**
 * Where the shapes under `cache`'s node are drawn, as `drawCached` draws
 * them, and where the pointer is among them: each cache out first, from
 * `onTarget`. The texture's frame is measured as the draw measures it
 * (its curves at its resolution), and the pointer is carried from the
 * quad, its corners snapped as they show, to the texture pixel shown
 * there, one triangle of the quad at a time as the GPU fills it. Null
 * when the pointer is off the quad, or the texture would be empty.
 */
function inTexture(
  cache: ProbeCache,
  onTarget: Drawn,
  tolerance: number,
): Drawn | null {
  const shown = cache.outer
    ? inTexture(cache.outer, onTarget, tolerance)
    : onTarget
  if (!shown) return null
  const settings = cache.node.cacheAsTexture!
  const r = checkedResolution(settings.resolution ?? shown.root[0]) // the resolution where it is shown, as the draw's own
  const frame = boundsAsDrawn(cache.node, IDENTITY, { scale: r, tolerance })
  const width = Math.ceil(frame.width * r)
  const height = Math.ceil(frame.height * r)
  if (width <= 0 || height <= 0) return null
  const { x, y } = frame
  const rect = [x, y, x + width / r, y + height / r] as const // the texture's whole pixels
  const quad = cornersOf(rect, times(shown.root, cache.placed))
  const [ax, ay, bx, by, cx, cy, dx, dy] = shown.grid
    ? snapped(quad, shown.grid)
    : quad
  const [px, py] = shown.point
  // the quad's two triangles (corners 0 1 2 and 0 2 3), each with the texture pixels at its corners
  const point =
    carried(
      [ax!, ay!, bx!, by!, cx!, cy!],
      [0, 0, width, 0, width, height],
      px,
      py,
    ) ??
    carried(
      [ax!, ay!, cx!, cy!, dx!, dy!],
      [0, 0, width, height, 0, height],
      px,
      py,
    )
  if (!point) return null
  return {
    root: [r, 0, 0, r, -x * r, -y * r], // the frame's corner at the texture's
    point,
    grid: shown.grid ? { size: 1, origin: [0, 0] } : undefined, // whole texture pixels, when the draw snaps at all
  }
}

/**
 * The point (x, y) in triangle `from`, carried to the same place in
 * triangle `to` (three x, y pairs each); null when it is outside `from`
 * (edges are inside), or `from` has no area.
 */
function carried(
  from: readonly number[],
  to: readonly number[],
  x: number,
  y: number,
): [number, number] | null {
  const [ax, ay, bx, by, cx, cy] = from as [
    number,
    number,
    number,
    number,
    number,
    number,
  ]
  const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
  if (area === 0) return null
  // how far along each side from the first corner: the point is a + s (b - a) + t (c - a)
  const s = ((x - ax) * (cy - ay) - (y - ay) * (cx - ax)) / area
  const t = ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / area
  if (s < 0 || t < 0 || s + t > 1) return null
  const [ux, uy, vx, vy, wx, wy] = to as [
    number,
    number,
    number,
    number,
    number,
    number,
  ]
  return [
    ux + s * (vx - ux) + t * (wx - ux),
    uy + s * (vy - uy) + t * (wy - uy),
  ]
}

/**
 * Whether `point` is on the node's own shape as a draw draws it: `world`
 * takes the shape to the target's pixels, where the point is, curves cut
 * at their size there within `tolerance`, every corner snapped to `grid`
 * when the draw snaps.
 */
function containsPoint(
  node: Node,
  world: Matrix,
  [x, y]: readonly [number, number],
  drawn: {
    readonly grid: PixelGrid | undefined
    readonly tolerance: number
    /** Units of `world`'s space per screen pixel: how wide a smooth `pixelLine` is there. */
    readonly pixel: number
  },
): boolean {
  const grid = drawn.grid
  const on = (positions: readonly number[]) =>
    inTriangles(grid ? snapped(positions, grid) : positions, x, y)
  // a rectangle around the anchor as the quad a draw sends, two triangles
  const onBox = (anchor: [number, number], width: number, height: number) => {
    const box = boxOf(anchor, width, height)
    const [ax, ay, bx, by, cx, cy, dx, dy] = cornersOf(box, world)
    return on([ax, ay, bx, by, cx, cy, ax, ay, cx, cy, dx, dy] as number[])
  }
  switch (node.kind) {
    case 'sprite':
    case 'tiling':
    case 'nineSlice': {
      const { width, height } = sizeOf(node)
      return onBox(node.anchor, width, height)
    }
    case 'text':
    case 'bitmapText':
      return onBox(node.anchor, node.width, node.height)
    case 'graphics': {
      const meshes = meshesOf(node, scaleOf(world), drawn.tolerance)
      return meshes.some((mesh) => on(placed(mesh, world)))
    }
    case 'smoothGraphics': // its shapes, without the coverage at their edges, as Pixi's
      return smoothTrianglesOf(node, world, drawn.tolerance, drawn.pixel).some(
        on,
      )
    case 'triangles':
    case 'pathStrip':
      return on(moved(flat(node).positions, world))
    case 'group':
    case 'particles':
      return false // Pixi's containers and ParticleContainer have no shape of their own
  }
}

/**
 * Every point (`[x0, y0, x1, y1, …]`) moved to the nearest corner of
 * `grid`, as the backend snaps vertices (`Flush.pixelGrid`): halves go
 * up, as cable's shader's `floor(v + 0.5)` does.
 */
function snapped(positions: readonly number[], grid: PixelGrid): number[] {
  const { size, origin } = grid
  return positions.map((v, i) => {
    const o = origin[i % 2]!
    return Math.floor((v - o) / size + 0.5) * size + o
  })
}

/**
 * Whether (x, y) is in any of the triangles, three points each, as the
 * GPU decides which pixels a triangle paints (the top-left rule): a
 * point on an edge is in the triangle that holds it nudged a hair right,
 * or, along a vertical edge, a hair down. So a left or top edge is in, a
 * right or bottom one out, and the edge two triangles share is in one of
 * them: what is hit is what is drawn. One with no area covers nothing.
 */
function inTriangles(
  positions: readonly number[],
  x: number,
  y: number,
): boolean {
  const at = (i: number) => positions[i]!
  // which side of the edge from (px, py) to (qx, qy) the point is on; on it, the side it is nudged to: right (x's part), or down along a vertical edge (y's part)
  const side = (px: number, py: number, qx: number, qy: number) => {
    const [a, b] = [py - qy, qx - px] // how the edge's value grows with x and with y
    const value = a * (x - px) + b * (y - py)
    return value !== 0 ? value : a !== 0 ? a : b
  }
  for (let i = 0; i + 5 < positions.length; i += 6) {
    const [ax, ay, bx, by, cx, cy] = [
      at(i),
      at(i + 1),
      at(i + 2),
      at(i + 3),
      at(i + 4),
      at(i + 5),
    ]
    // the side the triangle's inside is on; none when it has no area: it covers no pixel
    const area = (by - ay) * (ax - cx) + (bx - ax) * (cy - ay)
    if (area === 0) continue
    const inside = (v: number) => (area > 0 ? v > 0 : v < 0)
    if (
      inside(side(ax, ay, bx, by)) &&
      inside(side(bx, by, cx, cy)) &&
      inside(side(cx, cy, ax, ay))
    )
      return true
  }
  return false
}

/**
 * Where a point of the canvas is in the scene `renderer` draws, for
 * line's `events` (Pixi's `mapPositionToPoint`): CSS pixels to the
 * canvas's own, then through what the renderer does, its `resolution` or
 * its `pixelPerfect` zoom, centring and stretch.
 *
 *   events(canvas, stage, { signal, view: mapPosition(view), hitTest })
 */
export function mapPosition(
  renderer: Renderer,
): (x: number, y: number, width: number, height: number) => [number, number] {
  const drawing = drawingOf(renderer)
  return (x, y, width, height) => {
    const size = drawing.backend.targetSize(drawing.gpu)
    const [px, py] = [(x * size.width) / width, (y * size.height) / height] // the canvas's own pixels
    const settings = drawing.pixelPerfect
    if (!settings) return [px / renderer.resolution, py / renderer.resolution]
    const { scale, origin, apart } = framingOf(settings, size)
    if (!apart) return [(px - origin[0]) / scale, (py - origin[1]) / scale]
    const { rect, size: drawn } = apart // drawn apart at `drawn` size, then stretched over `rect`
    const ax = ((px - rect.x) * drawn.width) / rect.width
    const ay = ((py - rect.y) * drawn.height) / rect.height
    return [(ax - origin[0]) / scale, (ay - origin[1]) / scale]
  }
}
