import { framingOf } from './pixel-perfect'
import { checkedResolution, drawingOf, type Renderer } from './renderer'

/**
 * The part of the scene the canvas shows, in scene units: the canvas's
 * pixels over the renderer's `resolution` (its CSS pixels, as `fitCanvas`
 * keeps them), or, with `pixelPerfect`, over the zoom, only the reference
 * area's side where `cropFrame` cuts the rest. It reads the canvas's size
 * now: call it when you need it, every frame if you like, and it follows
 * a resize.
 *
 *   ticker(() => {
 *     const { width, height } = screenOf(view)
 *     ship.x = width / 2 // centred, whatever the window's size
 *     ship.y = height / 2
 *   }, { signal })
 *
 * With `pixelPerfect` the reference area is centred on the canvas, so the
 * middle of what shows is the reference area's middle, not this size's
 * half: the scene's (0, 0) is the reference area's corner.
 */
export function screenOf(renderer: Renderer): {
  width: number
  height: number
} {
  const view = drawingOf(renderer)
  const size = view.backend.targetSize(view.gpu)
  const settings = view.pixelPerfect
  if (!settings) {
    const r = checkedResolution(renderer.resolution) // read now: it may have changed since the last draw
    return { width: size.width / r, height: size.height / r }
  }
  const { scale, apart } = framingOf(settings, size)
  const shown = apart?.size ?? size // drawn apart: what is drawn is all that shows, stretched or not
  return { width: shown.width / scale, height: shown.height / scale }
}
