import { straight } from '../color/css'
import type { Wrap } from './backend'
import type { ColorSource, Rect } from '../line/nodes'
import { boundsAsDrawn } from './bounds'
import { drawFramed } from './draw'
import { IDENTITY, inverse, local, times, type Matrix } from './matrix'
import type { Node } from './nodes'
import { checkedCurveTolerance } from './vector/mesh'
import { checkedResolution, drawingOf, type Renderer } from './renderer'

/**
 * What `generateTexture` gives: the framebuffer the backend made, as cable
 * shapes one, so cable's `readPixels` and `sprite` take it as it is. Its
 * picture is `texture`; its `rowsBottomUp` is always false here (its top
 * row is stored first).
 */
export interface GeneratedTexture {
  readonly handle: WebGLFramebuffer
  readonly texture: {
    readonly handle: WebGLTexture
    readonly width: number
    readonly height: number
    readonly resolution: number
    readonly mipmaps: boolean
    readonly scaleMode: 'nearest' | 'linear' | 'sharp'
    readonly wrapS: Wrap
    readonly wrapT: Wrap
    readonly rowsBottomUp: boolean
  }
  readonly multisampled: WebGLFramebuffer | null
}

/**
 * `node` drawn once into a texture of its own, as Pixi's
 * `generateTexture`: `frame` (in the node's own space; by default what
 * it covers, its curves measured as they are drawn into the texture, and
 * for a node inside with filters the room they draw in) at
 * `resolution` real pixels per scene pixel (the renderer's by default),
 * over `clearColor` (see-through by default), antialiased as the surface
 * is unless `antialias` says. The node's own place, turn and scale are
 * left out: its top-left corner is the frame's. Its texture carries
 * the resolution it was drawn at, as Pixi's does, so a sprite of it is
 * the frame's size in scene pixels at any resolution. Its top row is
 * stored first, so it is upright as a sprite. What it returns is the backend's
 * framebuffer (`.texture` is the picture), freed when `signal` aborts.
 * Only the GPU holds its pixels: after a lost context comes back it is
 * empty, so make it again in cable's `onContextRestored`. `wrap` (or
 * `wrapS` across and `wrapT` down) says how its texture is read past
 * its edges, as cable's `texture`: `repeat` for a `tiling` or a
 * `pattern` of it, `clamp` by default.
 *
 *   const star = generateTexture(view, starShape, { signal, resolution: 2 })
 *   const field = particles(star.texture, { capacity: 1000 })
 *   const bricks = generateTexture(view, brickShape, { signal, wrap: 'repeat' })
 *   const wall = tiling(bricks.texture, { width: 800, height: 200 })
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
    readonly wrap?: Wrap
    readonly wrapS?: Wrap
    readonly wrapT?: Wrap
  },
): GeneratedTexture {
  const view = drawingOf(renderer)
  view.curveTolerance = checkedCurveTolerance(renderer.curveTolerance) // read now, as a draw does: it may have changed
  const r = checkedResolution(options.resolution ?? renderer.resolution)
  // by default its curves as they are drawn into it (at its resolution, the renderer's tolerance), and the room filters inside draw in
  const asDrawn = {
    scale: r,
    tolerance: view.curveTolerance,
    filtersInside: true,
  }
  const frame = options.frame ?? boundsAsDrawn(node, IDENTITY, asDrawn)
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
      resolution: r, // drawn at r: a sprite of it is the frame's size in scene pixels
      wrap: options.wrap,
      wrapS: options.wrapS,
      wrapT: options.wrapT,
      signal: options.signal,
    },
  )
  backend.clear(gpu, straight(options.clearColor ?? [0, 0, 0, 0], 'island'), {
    target,
  })
  {
    // the frame's corner at the target's, the node's own place undone so its space is what is drawn
    const root: Matrix = [r, 0, 0, r, -frame.x * r, -frame.y * r]
    const parent = times(root, inverse(local(node)))
    drawFramed(view, node, root, { target, parent })
  }
  if (antialias) backend.resolveSamples(gpu, target)
  return target
}
