import type { HitTest } from '../line/hit'
import {
  checkedCurveTolerance,
  DEFAULT_CURVE_TOLERANCE,
  meshesOf,
} from './vector/mesh'
import { apply, IDENTITY, inverse, local, times, type Matrix } from './matrix'
import type { Node } from './nodes'
import { framingOf } from './pixel-perfect'
import { drawingOf, drawScaleOf, type Renderer } from './renderer'
import { boxOf, sizeOf } from './shapes'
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
    containsPoint(node as Node, probe, 1, DEFAULT_CURVE_TOLERANCE),
}

/**
 * island's hit test for the scene `view` draws: `hitTest`, with curves
 * cut as that renderer's draw cuts them (its `curveTolerance`, at its
 * resolution or pixelPerfect zoom), so a pointer on a circle's rim hits
 * exactly what shows. Both are read on each test, as a draw reads them.
 *
 *   events(canvas, stage, { signal, view: mapPosition(view), hitTest: hitTestOf(view) })
 */
export function hitTestOf(view: Renderer): HitTest<Probe> {
  return {
    ...hitTest,
    contains: (node, probe) =>
      containsPoint(
        node as Node,
        probe,
        drawScaleOf(view),
        checkedCurveTolerance(view.curveTolerance),
      ),
  }
}

/**
 * Whether the probe is on the node's own shape: the point in its own
 * space, its triangles at its size where they are cut (on screen times
 * `drawScale`, real pixels per scene pixel), within `tolerance`.
 */
function containsPoint(
  node: Node,
  probe: Probe,
  drawScale: number,
  tolerance: number,
): boolean {
  const [x, y] = hitTest.toPoint(probe)
  switch (node.kind) {
    case 'sprite':
    case 'tiling':
    case 'nineSlice': {
      const { width, height } = sizeOf(node)
      return inBox(boxOf(node.anchor, width, height), x, y)
    }
    case 'text':
    case 'bitmapText':
      return inBox(boxOf(node.anchor, node.width, node.height), x, y)
    case 'graphics': {
      const scale = Math.sqrt(Math.abs(determinant(probe.world))) * drawScale
      const meshes = meshesOf(node, scale, tolerance)
      return meshes.some((mesh) => inTriangles(mesh.positions, x, y))
    }
    case 'triangles':
    case 'pathStrip':
      return inTriangles(flat(node).positions, x, y)
    case 'group':
    case 'particles':
      return false // Pixi's containers and ParticleContainer have no shape of their own
  }
}

/** Whether (x, y) is in `[left, top, right, bottom]`, edges included. */
function inBox(
  [left, top, right, bottom]: readonly number[],
  x: number,
  y: number,
): boolean {
  return x >= left && x <= right && y >= top && y <= bottom
}

function determinant([a, b, c, d]: Matrix): number {
  return a * d - b * c
}

/** Whether (x, y) is in any of the triangles, three points each, edges included. */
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
