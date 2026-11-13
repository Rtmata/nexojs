import type { Filter } from '../line/nodes'
import type { QuadBackend } from './backend'
import { apply, type Matrix } from './matrix'
import type { BlendMode, Node } from './nodes'
import {
  batchFor,
  drawActive,
  stencilNow,
  type Box,
  type Drawing,
} from './renderer'

type Blend = Exclude<BlendMode, 'inherit'>

/** A backend's target, as island sees it: something with a texture. */
type Target = { readonly texture: any }

/** Draws a node (and what's in it) into `view`, placed by `world`, mixed by `blend`. */
export type Inside = (view: Drawing, world: Matrix, blend: Blend) => void

/** A width and a height, in real pixels. */
type Size = { readonly width: number; readonly height: number }

/** A rectangle of the target, in whole real pixels. */
interface Area {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/**
 * Draws `node` through its enabled filters: into a borrowed target the
 * size of what it covers (plus padding), through every filter, then back
 * as one quad, mixed and masked as the node. Without filters, while a
 * mask is written, or while measuring, it is drawn as it is.
 */
export function filtered(
  view: Drawing,
  node: Node,
  world: Matrix,
  blend: Blend,
  inside: Inside,
): void {
  const filters = node.filters.filter((f) => f.enabled)
  if (filters.length === 0 || view.masking) return inside(view, world, blend)
  if (view.measuring) return measuredWith(view, filters, world, blend, inside)
  const area = areaOf(view, node, world, filters, inside)
  if (area)
    drawFiltered(view, filters, area, inside, world, blendOf(filters, blend))
}

/** Inside a measured node, a filtered one grows the box by its padding too. */
function measuredWith(
  view: Drawing,
  filters: readonly Filter[],
  world: Matrix,
  blend: Blend,
  inside: Inside,
): void {
  inside(view, world, blend)
  grown(view.measuring!, paddingOf(view, filters))
}

/** The last filter's blend, unless it inherits: then the node's. */
function blendOf(filters: readonly Filter[], blend: Blend): Blend {
  const own = filters[filters.length - 1]!.blendMode
  return own === 'inherit' ? blend : own
}

function drawFiltered(
  view: Drawing,
  filters: readonly Filter[],
  area: Area,
  inside: Inside,
  world: Matrix,
  blend: Blend,
): void {
  const content = drawnInto(view, area, (lent) =>
    inside(view, shifted(world, area, lent), 'normal'),
  )
  const result = throughFilters(view, filters, content, sizeOf(area))
  composite(view, result, area, blend)
  view.backend.giveBack(poolOf(view), result)
}

/** The node drawn alone into a borrowed, cleared target, its own masks starting over. */
function drawnInto(
  view: Drawing,
  area: Area,
  draw: (lent: Target) => void,
): Target {
  drawActive(view)
  const { target, level, inverted } = view
  const content = view.backend.borrow(poolOf(view), sizeOf(area))
  view.backend.clear(view.gpu, [0, 0, 0, 0], { target: content })
  Object.assign(view, { target: content, level: 0, inverted: 0, active: null })
  draw(content)
  drawActive(view)
  Object.assign(view, { target, level, inverted, active: null })
  return content
}

/** `content` through every filter into a borrowed target; `content` goes back. */
function throughFilters(
  view: Drawing,
  filters: readonly Filter[],
  content: Target,
  area: Size,
): Target {
  const [backend, pool] = [view.backend, poolOf(view)]
  const result = backend.borrow(pool, area)
  const options = { input: content, target: result, pool, area }
  backend.applyFilters(view.gpu, filters, options)
  backend.giveBack(pool, content)
  return result
}

/** The filtered picture as one quad where the node was, drawn now: its target goes back after. */
function composite(
  view: Drawing,
  result: Target,
  area: Area,
  blend: Blend,
): void {
  view.wanted = { blend, stencil: stencilNow(view) }
  const { x, y, width: w, height: h } = area
  const corners = [x, y, x + w, y, x + w, y + h, x, y + h]
  const { width: lentW, height: lentH } = result.texture
  const uv = [0, h / lentH, w / lentW, 0] // the area sits in the lent target's bottom corner, its rows bottom up
  const quad = { corners, uv, tint: [1, 1, 1, 1] } as const
  view.backend.addQuad(batchFor(view, 'plain'), result.texture, quad)
  drawActive(view)
  view.active = null
}

/** What the node covers on the target, padded, clipped to it; nothing when that's empty. */
function areaOf(
  view: Drawing,
  node: Node,
  world: Matrix,
  filters: readonly Filter[],
  inside: Inside,
): Area | null {
  const box = node.filterArea
    ? boxOfRect(node.filterArea, world)
    : measured(view, world, inside)
  const padded = grown(box, paddingOf(view, filters))
  const clip = filters.every((f) => f.clipToViewport)
  return wholePixels(clip ? clipped(view, padded) : padded)
}

/** The filters' paddings added up (each may spread further), in real pixels. */
function paddingOf(view: Drawing, filters: readonly Filter[]): number {
  return filters.reduce((sum, f) => sum + f.padding, 0) * view.resolution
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

function grown(box: Box, by: number): Box {
  ;[box[0], box[1], box[2], box[3]] = [
    box[0] - by,
    box[1] - by,
    box[2] + by,
    box[3] + by,
  ]
  return box
}

function clipped(view: Drawing, box: Box): Box {
  const { width, height } = view.backend.targetSize(
    view.gpu,
    view.target as Target | undefined,
  )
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

/** Only the size: a target is lent by it. */
const sizeOf = ({ width, height }: Area) => ({ width, height })

/**
 * The same placement, moved so the area's corner is the lent target's
 * bottom-left one, where passes read it (Pixi's frame): in draw pixels,
 * y down, that is `lent height − area height` from the top.
 */
function shifted(
  [a, b, c, d, tx, ty]: Matrix,
  area: Area,
  lent: Target,
): Matrix {
  const fromTop = lent.texture.height - area.height
  return [a, b, c, d, tx - area.x, ty - area.y + fromTop]
}

function poolOf(view: Drawing): unknown {
  view.pool ??= view.backend.pool(view.gpu, { signal: view.signal })
  return view.pool
}
