import type { Rect } from '../line/nodes'
import type { BasicBlend, Target } from './filtered'
import { boundsAsDrawn } from './bounds'
import { IDENTITY, type Matrix } from './matrix'
import type { Node } from './nodes'
import {
  batchFor,
  checkedResolution,
  counted,
  drawActive,
  stencilNow,
  type Box,
  type Drawing,
} from './renderer'
import { cornersOf } from './shapes'
import { premultipliedTint, type Tint } from './tint'

/** A node's cached texture in one renderer: where it was drawn, what for, and its life. */
export interface Cached {
  readonly target: Target
  /** What the texture was drawn for: the node's `cacheVersion`, the resolution, the renderer's curve tolerance, antialias, scale mode and the context's restores (a lost context empties it); set once all of it is drawn. */
  key: string
  /** What its framebuffer was made for: size, antialias and scale mode; another needs another framebuffer. */
  readonly shape: string
  /** The part of the node's own space it holds, and at how many texture pixels per scene pixel. */
  frame: Rect
  resolution: number
  readonly life: AbortController
}

/**
 * Draws a node with `cacheAsTexture` as one quad of its cached texture,
 * placed by `world`, in `tint`, mixed by `blend`. The texture is drawn
 * first when there is none yet or it is stale: `content` draws what the
 * node holds (its own tint, alpha, mask and filters left for the quad)
 * into it, in the node's own space.
 */
export function drawCached(
  view: Drawing,
  node: Node,
  world: Matrix,
  tint: Tint,
  blend: BasicBlend,
  content: (view: Drawing, world: Matrix) => void,
): void {
  const settings = node.cacheAsTexture!
  const { backend, gpu } = view
  const r = checkedResolution(settings.resolution ?? view.resolution)
  const antialias = settings.antialias ?? backend.targetAntialias(gpu)
  const scaleMode = settings.scaleMode ?? 'linear'
  const restores = backend.contextRestoresOf(gpu)
  const curves = view.curveTolerance // the renderer's: a change rounds the curves inside again, as a draw would
  const key = `${node.cacheVersion} ${r} ${curves} ${antialias} ${scaleMode} ${restores}`
  let cached = view.caches.get(node)
  if (cached?.key !== key) {
    // its curves as they are drawn into it: at its resolution, the renderer's tolerance
    const asDrawn = { scale: r, tolerance: curves, filtersInside: true } // a filter inside spreads past what it covers
    const frame = boundsAsDrawn(node, IDENTITY, asDrawn)
    const width = Math.ceil(frame.width * r)
    const height = Math.ceil(frame.height * r)
    if (width <= 0 || height <= 0) {
      // nothing covered: no texture, and none kept from before
      cached?.life.abort()
      view.caches.delete(node)
      return
    }
    const shape = `${width} ${height} ${antialias} ${scaleMode}`
    if (cached?.shape !== shape) {
      // a framebuffer of this size and kind, the old one freed; one of the same kind is drawn over again
      cached?.life.abort()
      const life = new AbortController()
      const signal = AbortSignal.any([view.signal, life.signal])
      const size = { width, height }
      const options = { antialias, scaleMode, topRowFirst: true, signal }
      const target = backend.framebuffer(gpu, size, options)
      counted(view, 'framebuffers', signal)
      cached = { target, key: '', shape, frame, resolution: r, life }
      view.caches.set(node, cached)
    }
    Object.assign(cached, { frame, resolution: r })
    {
      // what the node holds, drawn alone into it: the frame's corner at the texture's, its own masks starting over
      drawActive(view) // what is batched before goes where it was going, first
      const { target: outer, resolution, grid: outerGrid } = view
      const { viewport: outerViewport, inWhole: outerWhole } = view
      const { level, openInverseMasks } = view
      const target = cached.target
      cached.key = '' // drawn for no key until it is all drawn: a content that throws leaves it to be drawn again, whatever key comes next
      backend.clear(gpu, [0, 0, 0, 0], { target })
      const whole = { size: 1, origin: [0, 0] as const } // whole texture pixels, when the draw snaps at all
      const grid = view.grid ? whole : undefined
      const all: Box = [0, 0, width, height] // drawn once for every place it is shown: none of it is clipped
      const inWhole = { x: 0, y: 0, scale: 1, width, height } // shown in many places: its own texture is its whole
      Object.assign(view, {
        target,
        resolution: r,
        grid,
        viewport: all,
        inWhole,
      })
      Object.assign(view, { level: 0, openInverseMasks: 0, active: null })
      try {
        content(view, [r, 0, 0, r, -frame.x * r, -frame.y * r])
      } finally {
        // after a content that threw too: what it batched goes into the texture, and what is drawn after goes where it was going, even if drawing that batch throws
        try {
          drawActive(view)
        } finally {
          Object.assign(view, { target: outer, resolution, grid: outerGrid })
          Object.assign(view, { viewport: outerViewport, inWhole: outerWhole })
          Object.assign(view, { level, openInverseMasks, active: null })
        }
      }
      if (antialias) backend.resolveSamples(gpu, target)
      cached.key = key // only once it is all drawn: a content that threw is drawn again by the next draw
    }
  }
  if (tint[3] <= 0) return
  {
    // one quad over the frame, the texture's whole pixels: rounding up made it a little larger
    const { frame, resolution, target } = cached
    const { x, y } = frame
    const { width, height } = target.texture
    const rect = [
      x,
      y,
      x + width / resolution,
      y + height / resolution,
    ] as const
    view.wanted.blend = blend
    view.wanted.stencil = stencilNow(view)
    view.backend.addQuad(batchFor(view, 'plain'), target.texture, {
      corners: cornersOf(rect, world),
      tint: premultipliedTint(tint),
    })
  }
}
