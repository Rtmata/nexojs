import type { Filter } from '../line/nodes'
import type { PixelGrid } from './backend'
import { areaOf, grown } from './filter-area'
import {
  paddingOf,
  plansOf,
  resolved,
  scaledSize,
  scaleOf,
  type Job,
  type Size,
} from './filter-plan'
import type { Matrix } from './matrix'
import type { BlendMode, Node } from './nodes'
import { batchFor, drawActive, stencilNow, type Drawing } from './renderer'

type Blend = Exclude<BlendMode, 'inherit'>

/** A backend's target, as island sees it: something with a texture. */
export type Target = { readonly texture: any }

/** Draws a node (and what's in it) into `view`, placed by `world`, mixed by `blend`. */
export type Inside = (view: Drawing, world: Matrix, blend: Blend) => void

/**
 * Draws `node` through its enabled filters: into a borrowed target the
 * size of what it covers (plus padding, at the filters' resolution),
 * through every filter, then back as one quad, mixed and masked as the
 * node. Without filters, while a mask is written, it is drawn as it is;
 * while measuring, its padding grows what is measured.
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
  const job = jobOf(view, node, world, filters, inside)
  if (job) drawFiltered(view, job, inside, blendOf(filters, blend))
}

/** What drawing `node` through `filters` takes, or `null` when there is nothing to draw (or it was measured). */
function jobOf(
  view: Drawing,
  node: Node,
  world: Matrix,
  filters: readonly Filter[],
  inside: Inside,
): Job | null {
  const plans = plansOf(filters)
  const snapRoom = view.grid ? view.grid.size / 2 : 0 // a snapped vertex moves up to half a grid cell past what was measured
  const padding = paddingOf(plans, view.resolution) + snapRoom
  if (view.measuring) return measuredWith(view, world, inside, padding)
  const clip = filters.every((f) => f.clipToViewport)
  const area = areaOf(view, node, world, inside, { padding, clip })
  const scale = scaleOf(filters, view.resolution)
  return area && { plans, area, scale, size: scaledSize(area, scale), world }
}

/** Inside a measured node, a filtered one grows the box by its padding too. */
function measuredWith(
  view: Drawing,
  world: Matrix,
  inside: Inside,
  padding: number,
): null {
  inside(view, world, 'normal')
  grown(view.measuring!, padding)
  return null
}

/** The last filter's blend, unless it inherits: then the node's. */
function blendOf(filters: readonly Filter[], blend: Blend): Blend {
  const own = filters[filters.length - 1]!.blendMode
  return own === 'inherit' ? blend : own
}

function drawFiltered(
  view: Drawing,
  job: Job,
  inside: Inside,
  blend: Blend,
): void {
  const content = drawnInto(view, job.size, (lent) => {
    if (view.grid) view.grid = gridIn(view.grid, job, lent)
    inside(view, placed(job, lent), 'normal')
  })
  const result = throughFilters(view, job, content)
  composite(view, result, job, blend)
  view.backend.giveBack(poolOf(view), result)
}

/** The node drawn alone into a borrowed, cleared target, its own masks starting over. */
function drawnInto(
  view: Drawing,
  size: Size,
  draw: (lent: Target) => void,
): Target {
  drawActive(view)
  const { target, level, inverted, grid } = view
  const content = view.backend.borrow(poolOf(view), size)
  view.backend.clear(view.gpu, [0, 0, 0, 0], { target: content })
  Object.assign(view, { target: content, level: 0, inverted: 0, active: null })
  draw(content)
  drawActive(view)
  Object.assign(view, { target, level, inverted, grid, active: null })
  return content
}

/** `content` through every filter into a borrowed target; `content` goes back. */
function throughFilters(view: Drawing, job: Job, content: Target): Target {
  const [backend, pool] = [view.backend, poolOf(view)]
  const result = backend.borrow(pool, job.size)
  const plans = resolved(job, content.texture)
  const options = { input: content, target: result, pool, area: job.size }
  backend.applyFilters(view.gpu, plans, options)
  backend.giveBack(pool, content)
  return result
}

/** The filtered picture as one quad over the area, drawn now: its target goes back after. */
function composite(
  view: Drawing,
  result: Target,
  job: Job,
  blend: Blend,
): void {
  view.wanted = { blend, stencil: stencilNow(view) }
  const quad = { ...quadOver(job, result), tint: [1, 1, 1, 1] } as const
  const grid = view.grid
  view.grid = undefined // the area is whole target pixels already, maybe off a reference-pixel grid
  view.backend.addQuad(batchFor(view, 'plain'), result.texture, quad)
  drawActive(view)
  Object.assign(view, { active: null, grid })
}

/** The area's corners, and the part of the lent target the filters drew: bottom-left, rows bottom up. */
function quadOver(job: Job, result: Target) {
  const { x, y, width: w, height: h } = job.area
  const { width: lentW, height: lentH } = result.texture
  return {
    corners: [x, y, x + w, y, x + w, y + h, x, y + h],
    uv: [0, job.size.height / lentH, job.size.width / lentW, 0],
  }
}

/**
 * The node's placement for the lent target: moved so the area's corner
 * is the target's bottom-left one (where passes read, as Pixi's frame),
 * at the filters' scale. In draw pixels, y down, that corner is
 * `lent height − size height` from the top.
 */
function placed(job: Job, lent: Target): Matrix {
  const [a, b, c, d, tx, ty] = job.world
  const [k, { x, y }] = [job.scale, job.area]
  const fromTop = lent.texture.height - job.size.height
  return [a * k, b * k, c * k, d * k, (tx - x) * k, (ty - y) * k + fromTop]
}

/** The draw's pixel grid as the lent target sees it: moved and scaled as `placed` moves the node. */
function gridIn(grid: PixelGrid, job: Job, lent: Target): PixelGrid {
  const [k, { x, y }] = [job.scale, job.area]
  const fromTop = lent.texture.height - job.size.height
  const [gx, gy] = grid.origin
  return { size: grid.size * k, origin: [(gx - x) * k, (gy - y) * k + fromTop] }
}

/** Where filters and pixel-perfect drawing borrow their targets, made when first needed. */
export function poolOf(view: Drawing): unknown {
  view.pool ??= view.backend.pool(view.gpu, { signal: view.signal })
  return view.pool
}
