import { premultiplied } from '../color/css'
import type { ColorSource, Rect, TextureLike } from '../line/nodes'
import { localBoundsOf } from './bounds'
import { drawFramed } from './draw'
import { inverse, local, times, type Matrix } from './matrix'
import type { Node } from './nodes'
import { checkedResolution, drawingOf, type Renderer } from './renderer'

/**
 * What `generateTexture` gives, as island needs it: the backend's
 * framebuffer, its picture in `texture`. With cable it is cable's
 * `Framebuffer`.
 */
export interface GeneratedTexture {
  readonly texture: TextureLike
}

/**
 * `node` drawn once into a texture of its own, as Pixi's
 * `generateTexture`: `frame` (in the node's own space; what it covers,
 * `localBoundsOf`, by default) at `resolution` real pixels per scene
 * pixel (the renderer's by default), over `clearColor` (see-through by
 * default), antialiased as the surface is unless `antialias` says. The
 * node's own place, turn and scale are left out: its top-left corner is
 * the frame's. Its top row is stored first, so it is upright as a
 * sprite. What it returns is the backend's framebuffer (`.texture` is
 * the picture), freed when `signal` aborts.
 *
 *   const star = generateTexture(view, starShape, { signal, resolution: 2 })
 *   const field = particles(star.texture, { capacity: 1000 })
 */
export function generateTexture(
  renderer: Renderer,
  node: Node,
  options: {
    readonly signal: AbortSignal
    readonly resolution?: number
    readonly frame?: Rect
    readonly antialias?: boolean
    readonly clearColor?: ColorSource
  },
): GeneratedTexture {
  const view = drawingOf(renderer)
  const frame = options.frame ?? localBoundsOf(node)
  const r = checkedResolution(options.resolution ?? renderer.resolution)
  const width = Math.ceil(frame.width * r)
  const height = Math.ceil(frame.height * r)
  if (width <= 0 || height <= 0)
    throw new Error(
      `island: generateTexture: the frame is ${frame.width} × ${frame.height}, nothing to draw; give the node something it covers, or pass a frame`,
    )
  const [a, b, c, d] = local(node)
  if (a * d - b * c === 0)
    throw new Error(
      "island: generateTexture: the node is scaled to nothing (scaleX or scaleY 0), so its own space can't be drawn; make the texture before you shrink it",
    )
  const { backend, gpu } = view
  const antialias = options.antialias ?? backend.targetAntialias(gpu)
  const target = backend.framebuffer(
    gpu,
    { width, height },
    {
      antialias,
      topRowFirst: true,
      signal: options.signal,
    },
  )
  backend.clear(
    gpu,
    premultiplied(options.clearColor ?? [0, 0, 0, 0], 'island'),
    {
      target,
    },
  )
  {
    // the frame's corner at the target's, the node's own place undone so its space is what is drawn
    const root: Matrix = [r, 0, 0, r, -frame.x * r, -frame.y * r]
    drawFramed(view, node, root, target, times(root, inverse(local(node))))
  }
  if (antialias) backend.resolveSamples(gpu, target)
  return target
}
