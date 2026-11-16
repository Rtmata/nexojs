import { drawFramed } from './draw'
import { plansDrawn } from './filtered'
import type { Node } from './nodes'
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
 * shaders, the shaders of filters, soft masks and blend modes. It walks
 * as a draw does, every layer too, but sees all as a filter measuring
 * itself does: nothing is culled (what is off the screen now may come
 * in next) and nothing is drawn. It takes as long as it takes: call it
 * on a loading screen.
 *
 *   prepare(view, levelTwo)
 */
export function prepare(renderer: Renderer, node: Node): void {
  const view = drawingOf(renderer)
  const real = view.backend
  const probe: Drawing = {
    ...view, // its batches and what it made are the renderer's own: a draw finds them
    backend: {
      ...real,
      addQuad: () => {},
      addTriangles: () => {},
      flush: () => {},
    },
    measuring: [Infinity, Infinity, -Infinity, -Infinity], // grown by nothing: it only makes the walk see all
  }
  const k = view.pixelPerfect
    ? framingOf(view.pixelPerfect, real.targetSize(view.gpu)).scale
    : checkedResolution(renderer.resolution) // the scale a draw would use: text and curves are made at the size they are drawn
  const layers = new Set<string>()
  const find = (inside: Node) => {
    if (inside.layer !== null) layers.add(inside.layer)
    if (inside.kind === 'group') inside.children.forEach(find)
  }
  find(node)
  drawFramed(probe, node, [k, 0, 0, k, 0, 0], { target: undefined })
  for (const layer of layers)
    drawFramed(probe, node, [k, 0, 0, k, 0, 0], { target: undefined, layer })
  {
    // the shaders a node drawn apart runs through: compiling one is the longest stall of a first draw
    const compile = (inside: Node) => {
      if (!inside.visible) return
      const filters = inside.filters.filter((f) => f.enabled)
      const own = inside.blendMode === 'inherit' ? 'normal' : inside.blendMode // inherited, it is a parent's basic blend: an advanced parent draws its children in normal
      const drawn = plansDrawn(view, filters, own, inside.mask?.soft === true)
      const plans = [drawn.filters, drawn.mask ?? [], drawn.blend ?? []].flat()
      if (plans.length > 0) real.prepareFilters(view.gpu, plans)
      if (inside.kind === 'group') inside.children.forEach(compile)
    }
    compile(node)
  }
}
