import { freeWith, type Cable } from './cable'
import { texture, type ScaleMode, type Texture } from './texture'

/** A texture `render` can draw into, and then read like any other. */
export interface Framebuffer {
  readonly handle: WebGLFramebuffer
  readonly texture: Texture
}

/**
 * An empty texture to draw into instead of the surface: a pass of a
 * filter, a cached layer. Freed with the context, or with `signal`.
 *
 *   const pass = framebuffer(gpu, { width: 320, height: 240 })
 *   render(gpu, { …, target: pass })
 */
export function framebuffer(
  gpu: Cable,
  size: { readonly width: number; readonly height: number },
  options: {
    readonly scaleMode?: ScaleMode
    readonly signal?: AbortSignal
  } = {},
): Framebuffer {
  const { gl } = gpu
  const color = texture(gpu, size, options)
  const handle = gl.createFramebuffer()!
  const stencil = stencilFor(gl, size)
  attach(gl, handle, color, stencil)
  freeWith(gpu, options.signal, () => free(gl, handle, stencil))
  return { handle, texture: color }
}

function attach(
  gl: WebGL2RenderingContext,
  handle: WebGLFramebuffer,
  color: Texture,
  stencil: WebGLRenderbuffer,
): void {
  const { FRAMEBUFFER: F, COLOR_ATTACHMENT0, TEXTURE_2D, RENDERBUFFER } = gl
  gl.bindFramebuffer(F, handle)
  gl.framebufferTexture2D(F, COLOR_ATTACHMENT0, TEXTURE_2D, color.handle, 0)
  gl.framebufferRenderbuffer(F, gl.STENCIL_ATTACHMENT, RENDERBUFFER, stencil)
  gl.bindFramebuffer(F, null)
}

/** A stencil the framebuffer's size, so masks work when drawing into it. */
function stencilFor(
  gl: WebGL2RenderingContext,
  size: { width: number; height: number },
): WebGLRenderbuffer {
  const stencil = gl.createRenderbuffer()!
  gl.bindRenderbuffer(gl.RENDERBUFFER, stencil)
  gl.renderbufferStorage(
    gl.RENDERBUFFER,
    gl.STENCIL_INDEX8,
    size.width,
    size.height,
  )
  gl.bindRenderbuffer(gl.RENDERBUFFER, null)
  return stencil
}

function free(
  gl: WebGL2RenderingContext,
  handle: WebGLFramebuffer,
  stencil: WebGLRenderbuffer,
): void {
  gl.deleteFramebuffer(handle)
  gl.deleteRenderbuffer(stencil)
}

/** Points drawing at a framebuffer, or the surface when none, sized to it. */
export function aim(gpu: Cable, target: Framebuffer | undefined): void {
  const { gl, surface } = gpu
  gl.bindFramebuffer(gl.FRAMEBUFFER, target?.handle ?? null)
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
