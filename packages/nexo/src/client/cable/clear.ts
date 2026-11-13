import type { Cable } from './cable'
import { aim, type Framebuffer } from './framebuffer'

/** A colour as four numbers from 0 to 1: red, green, blue, alpha. */
export type Color = readonly [number, number, number, number]

/**
 * Fills the surface, or a framebuffer, with one colour (premultiplied:
 * a half-transparent red is `[0.5, 0, 0, 0.5]`), and empties its stencil
 * (every mask level back to 0).
 *
 *   clear(gpu, [0, 0, 0, 1])
 */
export function clear(
  gpu: Cable,
  color: Color,
  options: { readonly target?: Framebuffer } = {},
): void {
  const { gl } = gpu
  aim(gpu, options.target)
  gl.clearColor(...color)
  gl.clearStencil(0)
  gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT)
}
