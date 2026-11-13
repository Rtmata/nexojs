import { freeWith, type Cable } from './cable'
import { texture, type Filter, type Texture } from './texture'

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
  options: { readonly filter?: Filter; readonly signal?: AbortSignal } = {},
): Framebuffer {
  const { gl } = gpu
  const color = texture(gpu, size, options)
  const handle = gl.createFramebuffer()!
  attach(gl, handle, color)
  freeWith(gpu, options.signal, () => gl.deleteFramebuffer(handle))
  return { handle, texture: color }
}

function attach(
  gl: WebGL2RenderingContext,
  handle: WebGLFramebuffer,
  color: Texture,
): void {
  const { FRAMEBUFFER: F, COLOR_ATTACHMENT0, TEXTURE_2D } = gl
  gl.bindFramebuffer(F, handle)
  gl.framebufferTexture2D(F, COLOR_ATTACHMENT0, TEXTURE_2D, color.handle, 0)
  gl.bindFramebuffer(F, null)
}

/** Points drawing at a framebuffer, or the surface when none, sized to it. */
export function aim(gpu: Cable, target: Framebuffer | undefined): void {
  const { gl, surface } = gpu
  gl.bindFramebuffer(gl.FRAMEBUFFER, target?.handle ?? null)
  const { width, height } = target?.texture ?? surface
  gl.viewport(0, 0, width, height)
}
