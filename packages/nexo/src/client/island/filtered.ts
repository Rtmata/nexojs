import type {
  AdvancedBlendMode,
  Filter,
  FilterPlan,
  TextureLike,
} from '../line/nodes'
import type { PixelGrid } from './backend'
import { areaOf, grown } from './filter-area'
import {
  antialiasOf,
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
import {
  batchFor,
  drawActive,
  stencilNow,
  type Box,
  type Drawing,
  type InWhole,
} from './renderer'

type Blend = Exclude<BlendMode, 'inherit'>

/** A blend the GPU mixes by itself, as each draw lands: all but the advanced ones. */
export type BasicBlend = Exclude<Blend, AdvancedBlendMode>

/** A backend's target, as island sees it: something with a texture. */
export type Target = { readonly texture: any }

/** Draws a node (and what's in it) into `view`, placed by `world`, mixed by `blend`. */
export type Inside = (view: Drawing, world: Matrix, blend: BasicBlend) => void

/** A soft mask as `filtered` takes it: what it reads, and `draw`, its node drawn in the masked node's space. */
export interface SoftMask {
  readonly channel: 'alpha' | 'luminance' | 'red'
  readonly inverse: boolean
  readonly draw: Inside
}

/**
 * Draws `node` through its enabled filters: into a borrowed target the
 * size of what it covers (plus padding, at the filters' resolution),
 * through every filter, then back as one quad, mixed and masked as the
 * node. A node with an advanced blend mode is drawn so too, filters or
 * not, and mixed with a copy of what is below it; so is a node with a
 * soft mask, its picture kept as much as the mask's picture says, after
 * its filters and before its mode. Without any of them, or
 * while a mask is written, it is drawn as it is; while measuring, its
 * padding grows what is measured.
 */
export function filtered(
  view: Drawing,
  node: Node,
  world: Matrix,
  blend: Blend,
  inside: Inside,
  soft: SoftMask | null,
): void {
  const straight = blendDrawnStraight(view, node, blend, soft !== null)
  if (straight) return inside(view, world, straight)
  const filters = node.filters.filter((f) => f.enabled)
  const drawn = plansDrawn(view, filters, blend, soft !== null)
  const job = jobOf(view, node, world, filters, drawn.filters, inside)
  if (!job) return
  drawFiltered(view, job, inside, filters, drawn, soft)
}

/**
 * How `node` mixes when it is drawn straight into the target, as it is:
 * while a mask is written (its shape is written the same, whatever it
 * mixes with), or with no enabled filter, no advanced `blend` and no
 * soft mask. `null` when it is drawn apart. Asked before `filtered` by
 * a draw too, so a plain node is drawn with nothing made for it.
 */
export function blendDrawnStraight(
  view: Drawing,
  node: Node,
  blend: Blend,
  soft: boolean,
): BasicBlend | null {
  if (view.masking) return 'normal'
  if (soft || isAdvanced(blend)) return null
  for (const filter of node.filters) if (filter.enabled) return null
  return blend
}

/** The plans a node drawn apart runs through, in order, as `plansDrawn` gives them. */
export interface PlansDrawn {
  /** Each enabled filter's. */
  readonly filters: FilterPlan[]
  /** A soft mask's pass, after the filters. */
  readonly mask: FilterPlan | null
  /** The advanced blend mode's pass, last; with it, `blend` is that mode. */
  readonly blend: FilterPlan | null
  /** How the node mixes with what is below it: the last filter's blend, or the node's. */
  readonly mixed: Blend
}

/**
 * What drawing a node apart runs through: its enabled `filters`' plans,
 * a soft mask's pass (`soft`), the advanced blend mode's pass, given the
 * blend it is drawn with. Only the shaders: a draw adds the textures
 * and values it fills in, `prepare` compiles them ahead.
 */
export function plansDrawn(
  view: Drawing,
  filters: readonly Filter[],
  blend: Blend,
  soft: boolean,
): PlansDrawn {
  const mixed = blendOf(filters, blend)
  const only = (fragment: string) => ({ passes: [{ fragment }], padding: 0 })
  return {
    filters: plansOf(filters),
    mask: soft ? only(view.backend.MASK_FRAGMENT) : null,
    blend: isAdvanced(mixed) ? only(view.backend.BLEND_FRAGMENTS[mixed]) : null,
    mixed,
  }
}

/** Whether the GPU can't mix `blend` alone: it needs the backdrop, in a pass of its own. */
function isAdvanced(blend: Blend): blend is AdvancedBlendMode {
  return !(blend in GPU)
}

/** Every mode the GPU mixes alone, checked complete by the compiler. */
const GPU: Readonly<Record<BasicBlend, true>> = {
  normal: true,
  add: true,
  multiply: true,
  screen: true,
  erase: true,
  none: true,
  min: true,
  max: true,
  'normal-npm': true,
  'add-npm': true,
  'screen-npm': true,
}

/** What drawing `node` through `filters` takes, or `null` when there is nothing to draw (or it was measured). */
function jobOf(
  view: Drawing,
  node: Node,
  world: Matrix,
  filters: readonly Filter[],
  plans: readonly FilterPlan[],
  inside: Inside,
): Job | null {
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

/** The last filter's blend, unless it inherits (or there are no filters): then the node's. */
function blendOf(filters: readonly Filter[], blend: Blend): Blend {
  const own = filters.at(-1)?.blendMode ?? 'inherit'
  return own === 'inherit' ? blend : own
}

function drawFiltered(
  view: Drawing,
  job: Job,
  inside: Inside,
  filters: readonly Filter[],
  drawn: PlansDrawn,
  soft: SoftMask | null,
): void {
  const blend = drawn.mixed
  const [backend, pool] = [view.backend, poolOf(view)]
  const where = backend.targetAntialias(
    view.gpu,
    view.target as Target | undefined,
  ) // where this node is drawn: the surface, a target given to draw, a parent's filter room
  const room = { size: job.size, antialias: antialiasOf(filters, where) }
  const content = drawnInto(view, room, () => {
    if (view.grid) view.grid = gridIn(view.grid, job)
    view.viewport = viewportIn(view.viewport, job)
    view.inWhole = inWholeIn(view.inWhole, job)
    inside(view, placed(job), 'normal')
  })
  // the soft mask's node, drawn the same way over the same area: its picture lines up with the node's, its edges as smooth
  const mask = soft
    ? drawnInto(view, room, () => {
        if (view.grid) view.grid = gridIn(view.grid, job)
        view.viewport = viewportIn(view.viewport, job)
        view.inWhole = inWholeIn(view.inWhole, job)
        soft.draw(view, placed(job), 'normal')
      })
    : null
  const reads = isAdvanced(blend) || filters.some((f) => f.backdrop)
  if (reads && job.scale !== 1) throw new Error(BACKDROP_SCALE) // a copy is the same size: it can't make the backdrop smaller
  const back: Target | null = reads ? backend.borrow(pool, job.size) : null
  if (back) {
    // what is drawn below the area now, copied into the borrowed target laid out as the node's picture
    const source = view.target as Target | undefined
    const destination = back.texture
    backend.clear(view.gpu, [0, 0, 0, 0], { target: back }) // what the copy can't reach, past the target's edge, is empty
    backend.copyToTexture(view.gpu, { source, rect: job.area, destination })
  }
  const backdrop = { uBackTexture: back?.texture }
  const plans = resolved(job, content.texture).map((plan, i) =>
    filters[i]!.backdrop ? withSamplers(plan, backdrop) : plan,
  )
  if (soft && mask && drawn.mask) {
    // the mask's pass, after the node's own filters: the picture kept as much as the mask's says
    const samplers = { uMaskTexture: mask.texture }
    const uChannel = CHANNELS[soft.channel]
    if (uChannel === undefined)
      throw new Error(
        `island: a soft mask's channel is ${soft.channel}; it's 'alpha', 'luminance' or 'red'`,
      )
    const uniforms = { uChannel, uInverse: soft.inverse ? 1 : 0 }
    const passes = drawn.mask.passes.map((p) => ({ ...p, samplers, uniforms }))
    plans.push({ ...drawn.mask, passes })
  }
  if (drawn.blend) plans.push(withSamplers(drawn.blend, backdrop)) // the mode's own pass, last: the node's picture mixed with the backdrop
  const { result, screened } = throughFilters(view, job, content, plans)
  if (back) backend.giveBack(pool, back)
  if (mask) backend.giveBack(pool, mask)
  composite(view, result, job, isAdvanced(blend) ? 'none' : blend) // already mixed with what it covers: it replaces it
  backend.giveBack(pool, result)
  for (const light of screened) {
    // a filter's screened picture (bloom's halo), over the node and whatever is below it: it only lightens
    composite(view, light, job, 'screen')
    backend.giveBack(pool, light)
  }
}

/** A soft mask's channel as the mask pass's `uChannel` reads it. */
const CHANNELS: Readonly<Record<string, number>> = {
  red: 0,
  alpha: 1,
  luminance: 2,
}

const BACKDROP_SCALE =
  "island: a node that reads what is below it (an advanced blendMode, or a filter with backdrop) is filtered at the renderer's resolution; leave its filters' resolution at 'inherit'"

/** Every pass of `plan` also reads `samplers`. */
function withSamplers(
  plan: FilterPlan,
  samplers: Readonly<Record<string, TextureLike>>,
): FilterPlan {
  const passes = plan.passes.map((p) => ({
    ...p,
    samplers: { ...p.samplers, ...samplers },
  }))
  return { ...plan, passes }
}

/**
 * The node drawn alone into a borrowed, cleared target, its own masks
 * starting over. Antialiased as `antialiasOf` says: drawn
 * multisampled, then resolved so the passes read smooth edges.
 */
function drawnInto(
  view: Drawing,
  room: { readonly size: Size; readonly antialias: boolean },
  draw: (lent: Target) => void,
): Target {
  drawActive(view)
  const { target, level, inverted, grid, viewport, inWhole } = view
  const { size, antialias } = room
  const content = view.backend.borrow(poolOf(view), size, { antialias })
  view.backend.clear(view.gpu, [0, 0, 0, 0], { target: content })
  Object.assign(view, { target: content, level: 0, inverted: 0, active: null })
  draw(content)
  drawActive(view)
  if (antialias) view.backend.resolveSamples(view.gpu, content)
  Object.assign(view, { target, level, inverted, grid, viewport, inWhole })
  view.active = null
  return content
}

/**
 * `content` through every plan into a borrowed target, `result`; and each
 * plan's `screened` passes, from what that filter receives, into a
 * borrowed target of their own, in order. `content` goes back.
 */
function throughFilters(
  view: Drawing,
  job: Job,
  content: Target,
  plans: readonly FilterPlan[],
): { result: Target; screened: Target[] } {
  const [backend, pool] = [view.backend, poolOf(view)]
  const resolution = view.resolution * job.scale // real pixels per scene pixel where the filters work: their distances stay scene pixels
  const globalFrame = globalFrameOf(view.inWhole, job) // a pattern fixed to the screen finds its pixel there
  const options = { pool, area: job.size, resolution, globalFrame }
  const through = (part: readonly FilterPlan[], input: Target) => {
    const target = backend.borrow(pool, job.size)
    backend.applyFilters(view.gpu, part, { ...options, input, target })
    return target
  }
  const screened: Target[] = []
  let [source, from] = [content, 0] // the node so far, and the first plan it hasn't been through
  for (const [i, plan] of plans.entries()) {
    if (!plan.screened) continue
    if (i > from) {
      // the node through the filters before this one: what this one receives
      const before = through(plans.slice(from, i), source)
      backend.giveBack(pool, source)
      ;[source, from] = [before, i]
    }
    const { screened: passes, uniforms } = plan
    screened.push(through([{ passes, uniforms, padding: 0 }], source))
  }
  const result = through(plans.slice(from), source)
  backend.giveBack(pool, source)
  return { result, screened }
}

/** The filtered picture as one quad over the area, drawn now: its target goes back after. */
function composite(
  view: Drawing,
  result: Target,
  job: Job,
  blend: BasicBlend,
): void {
  view.wanted.blend = blend
  view.wanted.stencil = stencilNow(view)
  const quad = { ...quadOver(job, result), tint: [1, 1, 1, 1] } as const
  const grid = view.grid
  view.grid = undefined // the area is whole target pixels already, maybe off a reference-pixel grid
  view.backend.addQuad(batchFor(view, 'plain'), result.texture, quad)
  drawActive(view)
  Object.assign(view, { active: null, grid })
}

/** The area's corners, and the part of the lent target the filters drew: its top-left, top row first. */
function quadOver(job: Job, result: Target) {
  const { x, y, width: w, height: h } = job.area
  const { width: lentW, height: lentH } = result.texture
  return {
    corners: [x, y, x + w, y, x + w, y + h, x, y + h],
    uv: [0, 0, job.size.width / lentW, job.size.height / lentH],
  }
}

/**
 * The node's placement for the lent target: moved so the area's corner
 * is the target's top-left one (where passes read, as Pixi's frame), at
 * the filters' scale.
 */
function placed(job: Job): Matrix {
  const [a, b, c, d, tx, ty] = job.world
  const [k, { x, y }] = [job.scale, job.area]
  return [a * k, b * k, c * k, d * k, (tx - x) * k, (ty - y) * k]
}

/** The draw's pixel grid as the lent target sees it: moved and scaled as `placed` moves the node. */
function gridIn(grid: PixelGrid, job: Job): PixelGrid {
  const [k, { x, y }] = [job.scale, job.area]
  const [gx, gy] = grid.origin
  return { size: grid.size * k, origin: [(gx - x) * k, (gy - y) * k] }
}

/** The draw's viewport as the lent target sees it: moved and scaled as `placed` moves the node. */
function viewportIn(viewport: Box, job: Job): Box {
  const [k, { x, y }] = [job.scale, job.area]
  const [left, top, right, bottom] = viewport
  return [(left - x) * k, (top - y) * k, (right - x) * k, (bottom - y) * k]
}

/** Where the target drawn into now sits in the whole one, as the lent target sees it: moved and scaled as `placed` moves the node. */
function inWholeIn(inWhole: InWhole, job: Job): InWhole {
  const { x, y, scale } = inWhole
  return {
    ...inWhole,
    x: x + job.area.x / scale,
    y: y + job.area.y / scale,
    scale: scale * job.scale,
  }
}

/** The area's corner in the whole target, and the whole's size: what the passes get as `uGlobalFrame`. */
function globalFrameOf(
  inWhole: InWhole,
  job: Job,
): [number, number, number, number] {
  const { x, y, scale, width, height } = inWhole
  return [x + job.area.x / scale, y + job.area.y / scale, width, height]
}

/** Where filters and pixel-perfect drawing borrow their targets, made when first needed. */
export function poolOf(view: Drawing): unknown {
  view.pool ??= view.backend.pool(view.gpu, { signal: view.signal })
  return view.pool
}
