import {
  DRAWERS,
  drawnLive,
  prepareKept,
  prepareSmooth,
  renderGroupOf,
} from './draw'
import { WHITE } from './tint'
import { plansDrawn } from './filtered'
import { local, times, type Matrix } from './matrix'
import type { BlendMode, Node } from './nodes'
import { drawScaleOf, drawingOf, type Drawing, type Renderer } from './renderer'
import { checkedCurveTolerance } from './vector/mesh'

/**
 * Makes now what drawing `node` would make the first time, so that draw
 * doesn't stall the frame it lands in: text textures, bitmap fonts'
 * atlases, graphics' triangles and gradients, render groups' recordings,
 * the batches and their shaders, the shaders of filters, soft masks,
 * blend modes and tilings of a frame. All
 * under `node` is made, whatever its alpha or `visible` say (a level
 * fading in from alpha 0 is prepared too), masks' nodes and every layer
 * included; nothing is culled (what is off the screen now may come in
 * next) and nothing is drawn. It takes as long as it takes: call it on
 * a loading screen, or make it a step a frame with `prepareInSteps`.
 *
 *   prepare(view, levelTwo)
 */
export function prepare(renderer: Renderer, node: Node): void {
  for (const item of workOf(renderer, node)) item()
}

/** `prepare` by parts: what `prepareInSteps` gives, its work listed when it is called (nothing is added to it later). */
export interface PrepareQueue {
  /**
   * Makes the next items until about `ms` milliseconds have passed:
   * the clock is read between items, so one item may run past it. After
   * `done` it does nothing. It throws once the renderer has ended.
   */
  step(options: { readonly ms: number }): void
  /** Whether everything `prepare` would make has been made. */
  readonly done: boolean
}

/**
 * `prepare` by parts, for a loading screen that keeps moving: the same
 * items in the same order, made a few at a time by `step`, called from
 * your own loop (a ticker); no loop or timer of its own, so it works in
 * a worker too. The nodes are read when it is called, as `prepare`
 * reads them.
 *
 *   const job = prepareInSteps(view, levelTwo)
 *   ticker(() => {
 *     spinner.rotation += 0.1
 *     job.step({ ms: 8 })
 *     if (job.done) startLevel()
 *     draw(view, loadingScreen)
 *   }, { signal })
 */
export function prepareInSteps(renderer: Renderer, node: Node): PrepareQueue {
  const { signal } = drawingOf(renderer)
  const work = workOf(renderer, node)
  let next = 0 // the first item not made yet
  return {
    step({ ms }) {
      if (next === work.length) return
      if (signal.aborted)
        throw new Error(
          'island: prepareInSteps: the renderer has ended (its signal aborted); prepare with a renderer that is still running',
        )
      if (!(ms >= 0))
        throw new Error(
          `island: prepareInSteps: step's ms is ${ms}; give how many milliseconds a step may take, 0 or more`,
        )
      const start = performance.now()
      while (next < work.length) {
        work[next]!()
        next++ // after the item: one that throws is tried again on the next step
        if (performance.now() - start >= ms) return
      }
    },
    get done() {
      return next === work.length
    },
  }
}

type Blend = Exclude<BlendMode, 'inherit'>

/**
 * What preparing `node` makes, as items in the order a draw meets them
 * (`prepare` runs them all, `prepareInSteps` a few at a time):
 * each leaf drawn by a probe that draws nothing, and the shaders of each
 * node drawn apart. Places, blends and filters are read now, as the
 * nodes are.
 */
function workOf(renderer: Renderer, node: Node): (() => void)[] {
  const view = drawingOf(renderer)
  const real = view.backend
  const k = drawScaleOf(renderer) // the scale a draw would use: text and curves are made at the size they are drawn
  const probe: Drawing = {
    ...view, // its batches and what it made are the renderer's own: a draw finds them
    backend: {
      ...real,
      addQuad: () => {},
      addTriangles: () => {},
      flush: () => {},
    },
    resolution: k,
    curveTolerance: checkedCurveTolerance(renderer.curveTolerance), // as a draw reads it now: curves are made as they will be drawn
    target: undefined,
    grid: undefined,
    active: null,
    wanted: { blend: 'normal', stencil: undefined }, // its own, as leaves write into them
    held: { blend: 'normal', stencil: undefined },
    measuring: [Infinity, Infinity, -Infinity, -Infinity], // as a filter measuring itself: particles are measured, their buffers made on their first draw
  }
  const recorder: Drawing = { ...probe, backend: real, measuring: null } // the probe's settings, adding for real: a render group's recording is made by it
  const work: (() => void)[] = []
  /**
   * `parentBlend`: what `inherit` gives the node, as a draw passes it
   * down; `chain`: as a layer's draw passes it (through no filter of a
   * parent); `where`: inside a shape mask (written into the stencil, so
   * nothing in it is drawn apart), or inside a render group's recording
   * (so its graphics are recorded there, and keep none of their own).
   */
  const walk = (
    at: Node,
    parent: Matrix,
    parentBlend: Blend,
    chain: Blend,
    where: { readonly inShapeMask: boolean; readonly inRecording: boolean },
  ) => {
    const { inShapeMask } = where
    const world = times(parent, local(at))
    const blend = at.blendMode === 'inherit' ? parentBlend : at.blendMode
    const own = at.blendMode === 'inherit' ? chain : at.blendMode
    const filters = at.filters.filter((f) => f.enabled)
    const soft = at.mask?.soft === true
    const drawn = inShapeMask ? null : plansDrawn(probe, filters, blend, soft)
    const plans = drawn
      ? [drawn.filters, drawn.mask ?? [], drawn.blend ?? []].flat()
      : []
    const recorded = where.inRecording && at.layer === null && !drawnLive(at) // as a render group records it: in its run, not drawn live
    const mask = inShapeMask ? null : at.mask // a mask inside a shape mask is not drawn
    if (mask && !mask.soft)
      walk(mask.node, world, 'normal', 'normal', SHAPE_MASK)
    if (at.kind === 'group') {
      const inside = plans.length > 0 ? 'normal' : blend // drawn apart, its children are drawn in normal into its picture
      const inRecording = !inShapeMask && (recorded || at.renderGroup)
      for (const child of at.children)
        walk(child, world, child.layer === null ? inside : own, own, {
          inShapeMask,
          inRecording,
        })
      if (at.renderGroup && !inShapeMask)
        work.push(() => renderGroupOf(recorder, at, world)) // its leaves really added, into its recording on the GPU
    } else {
      work.push(() => DRAWERS[at.kind](probe, at as never, world, WHITE)) // opaque: one that fades in later is made now
      if (at.kind === 'tiling' && at.frame)
        work.push(() => real.prepareTiling(view.gpu)) // a tiling of a frame is drawn apart, by the backend's own shader
      const curves = probe.curveTolerance
      if (at.kind === 'graphics' && !recorded)
        work.push(() => prepareKept(view, at, world, curves)) // by the renderer itself, not the probe: its recording is copied to the GPU now
      if (at.kind === 'smoothGraphics' && !inShapeMask && !recorded)
        work.push(() => prepareSmooth(view, at, world, curves, k)) // recorded by the renderer itself, at the draw's resolution
    }
    if (mask?.soft) walk(mask.node, world, 'normal', 'normal', DRAWN)
    if (plans.length > 0) work.push(() => real.prepareFilters(view.gpu, plans)) // compiling one is the longest stall of a first draw
  }
  walk(node, [k, 0, 0, k, 0, 0], 'normal', 'normal', DRAWN)
  return work
}

/** Where a walk is: drawn as it is, or inside a shape mask's node. */
const DRAWN = { inShapeMask: false, inRecording: false } as const
const SHAPE_MASK = { inShapeMask: true, inRecording: false } as const
