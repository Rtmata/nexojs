import type { Rect } from '../line/nodes'
import { current, keep, type Cable } from './cable'
import { madeTexture, type ScaleMode, type Texture, type Wrap } from './texture'

/** A texture `render` can draw into, and then read like any other. */
export interface Framebuffer {
  /** Made again, empty, on its first use after a lost context comes back, as are its texture and twin. */
  handle: WebGLFramebuffer
  readonly texture: Texture
  /**
   * Where draws go instead when it is antialiased: a multisampled twin,
   * smoothed into `texture` by `resolveSamples`. `null` when it is not.
   */
  multisampled: WebGLFramebuffer | null
  /**
   * Whether its top row is stored first, as an uploaded image's is, so
   * its texture is upright wherever it is drawn as a picture (a sprite).
   * Otherwise its rows run bottom up, as the surface's do. Draws into it
   * (a batch, particles, `upscale`), `copyToTexture` and `readPixels`
   * follow it.
   */
  readonly topRowFirst: boolean
}

/**
 * An empty texture to draw into instead of the surface: a pass of a
 * filter, a cached layer. Freed with the context, or with `signal`.
 * What was drawn into it is lost with the context: after the context
 * comes back, it is made again empty, on its next use.
 * `antialias` smooths the edges drawn into it, as the surface's own
 * option does: draws go to a multisampled twin (4 samples, or fewer if
 * the GPU has fewer), and `resolveSamples` turns them into the texture.
 * `topRowFirst` stores the top row first, as an image: what is drawn into
 * it is upright when its texture is drawn as a picture. `resolution` is
 * its texture's, as `texture`'s: how many of its pixels make one scene
 * pixel (1 by default), for a picture drawn into it at that density.
 * `wrap`, `wrapS` and `wrapT` are its texture's too, as `texture`'s:
 * how it is read past its edges, `clamp` by default.
 *
 *   const pass = framebuffer(gpu, { width: 320, height: 240 })
 *   render(gpu, { …, target: pass })
 *   const tile = framebuffer(gpu, { width: 64, height: 64 }, { wrap: 'repeat' }) // drawn into once, then repeated
 */
export function framebuffer(
  gpu: Cable,
  size: Size,
  options: {
    readonly scaleMode?: ScaleMode
    readonly wrap?: Wrap
    readonly wrapS?: Wrap
    readonly wrapT?: Wrap
    readonly antialias?: boolean
    readonly topRowFirst?: boolean
    readonly resolution?: number
    readonly signal?: AbortSignal
  } = {},
): Framebuffer {
  const { gl } = gpu
  const { FRAMEBUFFER: F, COLOR_ATTACHMENT0, STENCIL_ATTACHMENT: STENCIL } = gl
  const topRowFirst = options.topRowFirst ?? false
  const color = madeTexture(gpu, size, options, { topRowFirst })
  if (!topRowFirst) gpu.kept.bottomUp.add(color)
  let renderbuffers: WebGLRenderbuffer[] = [] // what `parts` made, freed with it
  const parts = () => {
    current(gpu, color) // attached below: made again first, when it is stale
    const handle = gl.createFramebuffer()!
    const samples = options.antialias
      ? Math.min(4, gl.getParameter(gl.MAX_SAMPLES))
      : 0
    const stencil = renderbuffer(gl, gl.STENCIL_INDEX8, size, samples) // masks work when drawing into it
    renderbuffers = [stencil]
    {
      // the texture, read after: drawn into too, unless a multisampled twin is
      gl.bindFramebuffer(F, handle)
      gl.framebufferTexture2D(
        F,
        COLOR_ATTACHMENT0,
        gl.TEXTURE_2D,
        color.handle,
        0,
      )
      if (!options.antialias)
        gl.framebufferRenderbuffer(F, STENCIL, gl.RENDERBUFFER, stencil)
    }
    const multisampled = options.antialias ? gl.createFramebuffer()! : null
    if (multisampled) {
      // the twin draws go to, its colour and stencil with the same samples
      const samplesColor = renderbuffer(gl, gl.RGBA8, size, samples)
      gl.bindFramebuffer(F, multisampled)
      gl.framebufferRenderbuffer(
        F,
        COLOR_ATTACHMENT0,
        gl.RENDERBUFFER,
        samplesColor,
      )
      gl.framebufferRenderbuffer(F, STENCIL, gl.RENDERBUFFER, stencil)
      renderbuffers.push(samplesColor)
    }
    gl.bindFramebuffer(F, null)
    return { handle, multisampled }
  }
  const made: Framebuffer = { ...parts(), texture: color, topRowFirst }
  keep(gpu, made, {
    remake: () => Object.assign(made, parts()),
    free: () => {
      for (const each of [made.handle, made.multisampled])
        gl.deleteFramebuffer(each)
      for (const each of renderbuffers) gl.deleteRenderbuffer(each)
    },
    signal: options.signal,
  })
  return made
}

type Size = { readonly width: number; readonly height: number }

/** Room for `size` pixels of `format`, `samples` each (0: one, not multisampled). */
function renderbuffer(
  gl: WebGL2RenderingContext,
  format: GLenum,
  size: Size,
  samples: number,
): WebGLRenderbuffer {
  const { width, height } = size
  const room = gl.createRenderbuffer()!
  gl.bindRenderbuffer(gl.RENDERBUFFER, room)
  gl.renderbufferStorageMultisample(
    gl.RENDERBUFFER,
    samples,
    format,
    width,
    height,
  )
  gl.bindRenderbuffer(gl.RENDERBUFFER, null)
  return room
}

/**
 * Smooths what was drawn into an antialiased framebuffer into its
 * texture, each pixel the average of its samples: call it after drawing
 * and before the texture is read (a filter's passes, a sprite).
 *
 *   resolveSamples(gpu, layer)
 */
export function resolveSamples(gpu: Cable, target: Framebuffer): void {
  const { gl } = gpu
  if (!target.multisampled) throw new Error(NOT_ANTIALIASED)
  if (gl.isContextLost()) return
  current(gpu, target)
  const { width: w, height: h } = target.texture
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, target.multisampled)
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, target.handle)
  gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST) // same size: each pixel its own samples' average
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)
}

const NOT_ANTIALIASED =
  'cable: resolveSamples: this framebuffer is not antialiased, its texture is already what was drawn; make it with framebuffer(gpu, size, { antialias: true }) to smooth its edges'

/** Points drawing at a framebuffer (its multisampled twin, if antialiased), or the surface when none, sized to it. */
export function aim(gpu: Cable, target: Framebuffer | undefined): void {
  const { gl, surface } = gpu
  if (target) current(gpu, target)
  const drawn = target ? (target.multisampled ?? target.handle) : null
  gl.bindFramebuffer(gl.FRAMEBUFFER, drawn)
  const { width, height } = target?.texture ?? surface
  gl.viewport(0, 0, width, height)
}

/**
 * The size of what draws go into: `target`, or the surface. In real
 * pixels.
 *
 *   const { width, height } = targetSize(gpu)
 */
export function targetSize(gpu: Cable, target?: Framebuffer) {
  const { width, height } = target?.texture ?? gpu.surface
  return { width, height }
}

/**
 * Whether what draws go into is antialiased: `target` (made with
 * `antialias`), or the surface (what its context really got, which is
 * what `cable`'s `antialias` asked for where the GPU can multisample).
 * island's filters that `inherit` follow it.
 *
 *   targetAntialias(gpu) // true after cable(canvas, { signal, antialias: true })
 *   targetAntialias(gpu, framebuffer(gpu, size)) // false: not made with antialias
 */
export function targetAntialias(gpu: Cable, target?: Framebuffer): boolean {
  if (target) return target.multisampled !== null
  return gpu.gl.getContextAttributes()?.antialias ?? false
}

export interface CopyOptions {
  /** What is copied: a framebuffer, or the surface when left out. */
  readonly source?: Framebuffer
  /** The part of it copied, y down, in its pixels. */
  readonly rect: Rect
  /**
   * Where it goes: from this texture's first row, in its own order — at
   * its top-left when its top row is first (a lent framebuffer's, where a
   * pass reads a picture), at its bottom-left when its rows run bottom up.
   */
  readonly destination: Texture
}

/**
 * Copies `rect` of what draws go into (the surface or a framebuffer) into
 * a texture, as Pixi's `copyToTexture`: what is already drawn below a
 * node, for a blend mode that mixes with it. Through `copyTexSubImage2D`,
 * which reads an antialiased surface too (`blitFramebuffer` can't in
 * Chromium and WebKit). An antialiased framebuffer is resolved first:
 * its samples can't be copied. Pixels of `rect` past the edge are left
 * as the texture had them. Same size only: a copy doesn't scale.
 *
 *   copyToTexture(gpu, { rect: { x: 10, y: 10, width: 64, height: 64 }, destination: back.texture })
 */
export function copyToTexture(gpu: Cable, options: CopyOptions): void {
  const { gl } = gpu
  const { x, y, width, height } = options.rect
  const { source, destination } = options
  if (gl.isContextLost()) return
  if (source) current(gpu, source)
  current(gpu, destination)
  if (source?.multisampled) resolveSamples(gpu, source)
  gl.bindFramebuffer(gl.FRAMEBUFFER, source?.handle ?? null)
  gl.bindTexture(gl.TEXTURE_2D, destination.handle)
  const fromBottom = targetSize(gpu, source).height - y - height // where `rect` starts among rows that run bottom up
  const sourceTopFirst = source?.topRowFirst ?? false
  const destinationTopFirst = !rowsBottomUp(gpu, destination)
  if (sourceTopFirst === destinationTopFirst) {
    // the same order: one copy
    const from = sourceTopFirst ? y : fromBottom
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, x, from, width, height)
    return
  }
  // opposite orders: copied one row at a time, turned over
  for (let row = 0; row < height; row++) {
    const from = sourceTopFirst
      ? y + height - 1 - row
      : fromBottom + height - 1 - row
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, row, x, from, width, 1)
  }
}

/**
 * The pixels of `rect` (y down, in its pixels; all of it by default) of
 * `target`, or of the surface, as RGBA bytes, premultiplied as they are
 * drawn, the top row first, whichever way the target stores its rows. An
 * antialiased framebuffer is resolved first. A `rect` past the target's
 * edge throws. While the context is lost, every byte is 0.
 *
 *   const pixels = readPixels(gpu, { rect: { x: 0, y: 0, width: 1, height: 1 } }) // the top-left pixel
 */
export function readPixels(
  gpu: Cable,
  options: { readonly target?: Framebuffer; readonly rect?: Rect } = {},
): Uint8Array {
  const { gl } = gpu
  const { target } = options
  const size = targetSize(gpu, target)
  const { x, y, width, height } = options.rect ?? { x: 0, y: 0, ...size }
  if (x < 0 || y < 0 || x + width > size.width || y + height > size.height)
    throw new RangeError(
      `cable: readPixels: rect ${x}, ${y}, ${width} × ${height} goes past the ${size.width} × ${size.height} target; read inside it`,
    )
  const out = new Uint8Array(width * height * 4)
  if (gl.isContextLost()) return out
  if (target) current(gpu, target)
  if (target?.multisampled) resolveSamples(gpu, target)
  const topRowFirst = target?.topRowFirst ?? false
  gl.bindFramebuffer(gl.FRAMEBUFFER, target?.handle ?? null)
  const row = topRowFirst ? y : size.height - y - height
  gl.readPixels(x, row, width, height, gl.RGBA, gl.UNSIGNED_BYTE, out)
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  if (topRowFirst) return out
  {
    // WebGL gives the bottom row first here: turned over
    const stride = width * 4
    const turned = new Uint8Array(out.length)
    for (let r = 0; r < height; r++)
      turned.set(
        out.subarray((height - 1 - r) * stride, (height - r) * stride),
        r * stride,
      )
    return turned
  }
}

/** Whether `texture`'s rows run bottom up: a framebuffer's made without `topRowFirst`. Images and `topRowFirst` framebuffers' textures have their top row first. */
export function rowsBottomUp(gpu: Cable, texture: Texture): boolean {
  return gpu.kept.bottomUp.has(texture)
}
