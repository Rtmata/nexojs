import type { Rect } from '../line/nodes'
import type { HeldBackend, HeldBatch } from './backend'
import type { Matrix } from './matrix'
import type { Node } from './nodes'
import type { Box, Drawing } from './renderer'
import type { Inside } from './filtered'
import { cornersOf } from './shapes'

/**
 * What the node covers on the target (its `filterArea`, or what it
 * draws, measured), clipped to the draw's viewport when asked, out to
 * whole pixels, then grown by `padding` real pixels, as Pixi rounds it
 * (`paddingOf` takes its whole part in scene pixels); out to whole pixels
 * again, for a resolution or a snap room that makes it a fraction; `null`
 * when nothing is left.
 *
 * The padding comes after the clip so it reaches past the viewport's edge
 * too: a blur by the edge reads what lies past it, as anywhere else,
 * instead of the edge's last row stretched by the sampler.
 */
export function areaOf(
  view: Drawing,
  node: Node,
  world: Matrix,
  inside: Inside,
  { padding, clip }: { padding: number; clip: boolean },
): Rect | null {
  const box = node.filterArea
    ? boxOfRect(node.filterArea, world)
    : measured(view, world, inside)
  const whole = outToWhole(clip ? clipped(view, box) : box)
  const [left, top, right, bottom] = outToWhole(grown(whole, padding))
  const [width, height] = [right - left, bottom - top]
  return width > 0 && height > 0 ? { x: left, y: top, width, height } : null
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
  const probe: Drawing = {
    ...view,
    ...{ backend, batches: new Map(), active: null },
    // its own draw state: leaves write into it, and the real one's may be holding a batch not drawn yet
    ...{ wanted: { ...view.wanted }, held: { ...view.held } },
  }
  inside({ ...probe, measuring: box, target: undefined }, world, 'normal')
  return box
}

/** The backend, but every quad and triangle only grows `box`, and nothing is drawn. */
function measuring(real: HeldBackend, box: Box): HeldBackend {
  return {
    ...real,
    batch: () => ({ draw: {} }) as unknown as HeldBatch, // nothing is drawn: island only sets where its flushes would go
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
export function boxOfRect(rect: readonly number[], world: Matrix): Box {
  const [x, y, w, h] = rect as [number, number, number, number]
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity]
  covers(box, cornersOf([x, y, x + w, y + h], world))
  return box
}

function clipped(view: Drawing, box: Box): Box {
  const [left, top, right, bottom] = view.viewport
  return [
    Math.max(box[0], left),
    Math.max(box[1], top),
    Math.min(box[2], right),
    Math.min(box[3], bottom),
  ]
}

/** Out to whole pixels. */
function outToWhole([left, top, right, bottom]: Box): Box {
  return [
    Math.floor(left),
    Math.floor(top),
    Math.ceil(right),
    Math.ceil(bottom),
  ]
}
