import type { QuadBackend } from './backend'
import { apply, type Matrix } from './matrix'
import type { Node } from './nodes'
import type { Box, Drawing } from './renderer'
import type { Inside, Target } from './filtered'

/** A rectangle of the target, in whole real pixels. */
export interface Area {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/**
 * What the node covers on the target (its `filterArea`, or what it
 * draws, measured), grown by `padding` real pixels, clipped to the target
 * when asked; `null` when nothing is left.
 */
export function areaOf(
  view: Drawing,
  node: Node,
  world: Matrix,
  inside: Inside,
  { padding, clip }: { padding: number; clip: boolean },
): Area | null {
  const box = node.filterArea
    ? boxOfRect(node.filterArea, world)
    : measured(view, world, inside)
  const padded = grown(box, padding)
  return wholePixels(clip ? clipped(view, padded) : padded)
}

/** Grows `box` by `by` on every side, and gives it back. */
export function grown(box: Box, by: number): Box {
  ;[box[0], box[1], box[2], box[3]] = [
    box[0] - by,
    box[1] - by,
    box[2] + by,
    box[3] + by,
  ]
  return box
}

/** What the node would draw, gathered as a box instead of drawn. */
function measured(view: Drawing, world: Matrix, inside: Inside): Box {
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity]
  const backend = measuring(view.backend, box)
  const probe: Drawing = { ...view, backend, batches: new Map(), active: null }
  inside({ ...probe, measuring: box, target: undefined }, world, 'normal')
  return box
}

/** The backend, but every quad and triangle only grows `box`, and nothing is drawn. */
function measuring(
  real: QuadBackend<any, any, any, any>,
  box: Box,
): QuadBackend<any, any, any, any> {
  return {
    ...real,
    batch: () => null,
    flush: () => {},
    addQuad: (_batch, _texture, quad) => void covers(box, quad.corners),
    addTriangles: (_batch, _texture, set) => void covers(box, set.positions),
  }
}

function covers(box: Box, points: readonly number[]): void {
  for (let i = 0; i < points.length; i += 2) {
    box[0] = Math.min(box[0], points[i]!)
    box[1] = Math.min(box[1], points[i + 1]!)
    box[2] = Math.max(box[2], points[i]!)
    box[3] = Math.max(box[3], points[i + 1]!)
  }
}

/** A rectangle in the node's space, as the box its corners cover on the target. */
function boxOfRect(rect: readonly number[], world: Matrix): Box {
  const [x, y, w, h] = rect as [number, number, number, number]
  const at = (cx: number, cy: number) => apply(world, cx, cy)
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity]
  covers(box, [
    ...at(x, y),
    ...at(x + w, y),
    ...at(x + w, y + h),
    ...at(x, y + h),
  ])
  return box
}

function clipped(view: Drawing, box: Box): Box {
  const target = view.target as Target | undefined
  const { width, height } = view.backend.targetSize(view.gpu, target)
  return [
    Math.max(box[0], 0),
    Math.max(box[1], 0),
    Math.min(box[2], width),
    Math.min(box[3], height),
  ]
}

/** Out to whole pixels; `null` when nothing is left (or nothing was drawn). */
function wholePixels([left, top, right, bottom]: Box): Area | null {
  const [x, y] = [Math.floor(left), Math.floor(top)]
  const [width, height] = [Math.ceil(right) - x, Math.ceil(bottom) - y]
  return width > 0 && height > 0 ? { x, y, width, height } : null
}
