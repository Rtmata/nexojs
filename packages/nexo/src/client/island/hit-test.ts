import type { HitTest } from '../line/hit'
import type { PixelGrid } from './backend'
import { gridOf } from './draw'
import {
  checkedCurveTolerance,
  DEFAULT_CURVE_TOLERANCE,
  meshesOf,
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
import { drawingOf, drawRootOf, type Renderer } from './renderer'
import { boxOf, cornersOf, sizeOf } from './shapes'
import { flat } from './strip'

/** island's probe: the pointer in scene pixels, and the transform from the space it is in to the scene. */
export interface Probe {
  readonly global: readonly [number, number]
  readonly world: Matrix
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
  fromPointer: (x, y) => ({ global: [x, y], world: IDENTITY }),
  toLocal: (node, probe) => ({
    global: probe.global,
    world: times(probe.world, local(node as Node)),
  }),
  toPoint: (probe) => apply(inverse(probe.world), ...probe.global),
  contains: (node, probe) =>
    containsPoint(node as Node, probe, {
      root: IDENTITY,
      grid: undefined,
      tolerance: DEFAULT_CURVE_TOLERANCE,
    }),
}

/**
 * island's hit test for the scene `view` draws: `hitTest`, with each
 * shape as that renderer draws it. Curves are cut at its
 * `curveTolerance`, at its resolution or pixelPerfect zoom, and with
 * `roundPixels` or pixelPerfect's `pixelSnapping` every corner snaps to
 * the draw's grid, so a pointer near a circle's rim or a snapped edge
 * hits exactly what shows. All of it is read on each test, as a draw
 * reads it.
 *
 *   events(canvas, stage, { signal, view: mapPosition(view), hitTest: hitTestOf(view) })
 */
export function hitTestOf(view: Renderer): HitTest<Probe> {
  return {
    ...hitTest,
    contains: (node, probe) => {
      const root = drawRootOf(view)
      return containsPoint(node as Node, probe, {
        root,
        grid: gridOf(drawingOf(view), root),
        tolerance: checkedCurveTolerance(view.curveTolerance),
      })
    },
  }
}

/**
 * Whether the probe is on the node's own shape, as a draw under `root`
 * draws it: the point and the shape in the target's pixels, curves cut
 * at their size there within `tolerance`, every corner snapped to `grid`
 * when the draw snaps.
 */
function containsPoint(
  node: Node,
  probe: Probe,
  drawn: {
    readonly root: Matrix
    readonly grid: PixelGrid | undefined
    readonly tolerance: number
  },
): boolean {
  const world = times(drawn.root, probe.world)
  const [x, y] = apply(drawn.root, ...probe.global)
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
      return meshes.some((mesh) => on(moved(mesh.positions, world)))
    }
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

/** Whether (x, y) is in any of the triangles, three points each, edges included; one with no area covers nothing. */
function inTriangles(
  positions: readonly number[],
  x: number,
  y: number,
): boolean {
  const at = (i: number) => positions[i]!
  for (let i = 0; i + 5 < positions.length; i += 6) {
    const [ax, ay, bx, by, cx, cy] = [
      at(i),
      at(i + 1),
      at(i + 2),
      at(i + 3),
      at(i + 4),
      at(i + 5),
    ]
    // a triangle with no area covers no pixel: every point would be on its edges' line
    if ((bx - ax) * (cy - ay) === (by - ay) * (cx - ax)) continue
    // which side of each edge the point is on: all the same side (or on an edge) is inside
    const d1 = (x - bx) * (ay - by) - (ax - bx) * (y - by)
    const d2 = (x - cx) * (by - cy) - (bx - cx) * (y - cy)
    const d3 = (x - ax) * (cy - ay) - (cx - ax) * (y - ay)
    const negative = d1 < 0 || d2 < 0 || d3 < 0
    const positive = d1 > 0 || d2 > 0 || d3 > 0
    if (!(negative && positive)) return true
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
