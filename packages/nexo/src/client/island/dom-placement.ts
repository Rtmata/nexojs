import { pathTo } from './coordinates'
import { IDENTITY, local, times, type Matrix } from './matrix'
import type { Node } from './nodes'
import { framingOf } from './pixel-perfect'
import { checkedResolution, drawingOf, type Renderer } from './renderer'

/**
 * Where an HTML element over the canvas goes to sit on `node`, as CSS
 * values: `transform` is a `matrix(…)` that takes the element's own
 * (0, 0) to the node's, turned, scaled and slanted as the node is drawn
 * (by `view`, under `root`), in the canvas's CSS pixels; `opacity` is
 * the node's alpha times its parents'; `visible` says whether it and
 * every parent are visible. For an element placed at the canvas's
 * top-left corner (`position: absolute`) with `transform-origin: 0 0`.
 * CSS pixels are the canvas's real pixels over the renderer's
 * `resolution`, as `fitCanvas` keeps them. A query that only reads: in a
 * worker, post what it gives to the page.
 *
 *   const { transform, opacity, visible } = domPlacementOf(sign, { root: stage, view })
 *   Object.assign(nameInput.style, { transform, opacity, display: visible ? '' : 'none' })
 */
export function domPlacementOf(
  node: Node,
  options: { readonly root: Node; readonly view: Renderer },
): { transform: string; opacity: number; visible: boolean } {
  const { root, view } = options
  const path = pathTo(root, node)
  if (!path)
    throw new Error(
      "island: domPlacementOf takes a node under root; this one isn't there (add it, or pass the root it is under)",
    )
  const world = path.reduce((at, step) => times(at, local(step)), IDENTITY)
  const r = checkedResolution(view.resolution)
  const drawing = drawingOf(view)
  const settings = drawing.pixelPerfect
  let scene: Matrix = [r, 0, 0, r, 0, 0] // scene pixels to the canvas's real ones: the scene is in CSS pixels
  if (settings) {
    // placed as a pixel-perfect draw places it: zoomed and centred, and when drawn apart, stretched over its rect
    const size = drawing.backend.targetSize(drawing.gpu)
    const { scale: k, origin, apart } = framingOf(settings, size)
    const [sx, sy] = apart
      ? [
          apart.rect.width / apart.size.width,
          apart.rect.height / apart.size.height,
        ]
      : [1, 1]
    const [x, y] = apart ? [apart.rect.x, apart.rect.y] : [0, 0]
    scene = [k * sx, 0, 0, k * sy, x + origin[0] * sx, y + origin[1] * sy]
  }
  const [a, b, c, d, tx, ty] = times(
    [1 / r, 0, 0, 1 / r, 0, 0],
    times(scene, world),
  )
  return {
    transform: `matrix(${a}, ${b}, ${c}, ${d}, ${tx}, ${ty})`,
    opacity: path.reduce((alpha, step) => alpha * step.alpha, 1),
    visible: path.every((step) => step.visible),
  }
}
