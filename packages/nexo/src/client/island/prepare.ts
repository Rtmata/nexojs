import { DRAWERS } from './draw'
import { plansDrawn } from './filtered'
import { local, times, type Matrix } from './matrix'
import type { BlendMode, Node } from './nodes'
import { framingOf } from './pixel-perfect'
import {
  checkedResolution,
  drawingOf,
  type Drawing,
  type Renderer,
} from './renderer'

/**
 * Makes now what drawing `node` would make the first time, so that draw
 * doesn't stall the frame it lands in: text textures, bitmap fonts'
 * atlases, graphics' triangles and gradients, the batches and their
 * shaders, the shaders of filters, soft masks and blend modes. All
 * under `node` is made, whatever its alpha or `visible` say (a level
 * fading in from alpha 0 is prepared too), masks' nodes and every layer
 * included; nothing is culled (what is off the screen now may come in
 * next) and nothing is drawn. It takes as long as it takes: call it on
 * a loading screen.
 *
 *   prepare(view, levelTwo)
 */
export function prepare(renderer: Renderer, node: Node): void {
  for (const item of workOf(renderer, node)) item()
}

type Blend = Exclude<BlendMode, 'inherit'>

/**
 * What preparing `node` makes, as items in the order a draw meets them:
 * each leaf drawn by a probe that draws nothing, and the shaders of each
 * node drawn apart. Places, blends and filters are read now, as the
 * nodes are.
 */
function workOf(renderer: Renderer, node: Node): (() => void)[] {
  const view = drawingOf(renderer)
  const real = view.backend
  const k = view.pixelPerfect
    ? framingOf(view.pixelPerfect, real.targetSize(view.gpu)).scale
    : checkedResolution(renderer.resolution) // the scale a draw would use: text and curves are made at the size they are drawn
  const probe: Drawing = {
    ...view, // its batches and what it made are the renderer's own: a draw finds them
    backend: {
      ...real,
      addQuad: () => {},
      addTriangles: () => {},
      flush: () => {},
    },
    resolution: k,
    target: undefined,
    grid: undefined,
    active: null,
    wanted: { blend: 'normal', stencil: undefined },
    measuring: [Infinity, Infinity, -Infinity, -Infinity], // as a filter measuring itself: particles are measured, their buffers made on their first draw
  }
  const work: (() => void)[] = []
  /**
   * `parentBlend`: what `inherit` gives the node, as a draw passes it
   * down; `chain`: as a layer's draw passes it (through no filter of a
   * parent); `shape`: inside a shape mask, written into the stencil, so
   * nothing in it is drawn apart.
   */
  const walk = (
    at: Node,
    parent: Matrix,
    parentBlend: Blend,
    chain: Blend,
    shape: boolean,
  ) => {
    const world = times(parent, local(at))
    const blend = at.blendMode === 'inherit' ? parentBlend : at.blendMode
    const own = at.blendMode === 'inherit' ? chain : at.blendMode
    const filters = at.filters.filter((f) => f.enabled)
    const soft = at.mask?.soft === true
    const drawn = shape ? null : plansDrawn(probe, filters, blend, soft)
    const plans = drawn
      ? [drawn.filters, drawn.mask ?? [], drawn.blend ?? []].flat()
      : []
    const mask = shape ? null : at.mask // a mask inside a shape mask is not drawn
    if (mask && !mask.soft) walk(mask.node, world, 'normal', 'normal', true)
    if (at.kind === 'group') {
      const inside = plans.length > 0 ? 'normal' : blend // drawn apart, its children are drawn in normal into its picture
      for (const child of at.children)
        walk(child, world, child.layer === null ? inside : own, own, shape)
    } else work.push(() => DRAWERS[at.kind](probe, at as never, world, 1)) // alpha 1: one that fades in later is made now
    if (mask?.soft) walk(mask.node, world, 'normal', 'normal', false)
    if (plans.length > 0) work.push(() => real.prepareFilters(view.gpu, plans)) // compiling one is the longest stall of a first draw
  }
  walk(node, [k, 0, 0, k, 0, 0], 'normal', 'normal', false)
  return work
}
