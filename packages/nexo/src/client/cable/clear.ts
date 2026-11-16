import { premultiplied } from '../color/css'
import type { ColorSource } from '../line/nodes'
import type { Cable } from './cable'
import { aim, type Framebuffer } from './framebuffer'

/** A colour as four numbers from 0 to 1, premultiplied: red, green, blue, alpha, as a tint takes it. */
export type Color = readonly [number, number, number, number]

/**
 * Fills the surface, or a framebuffer, with one colour, any `ColorSource`
 * (`'#1099bb'`, `0x1099bb`, `[r, g, b, a?]` not premultiplied: cable
 * premultiplies it), and empties its stencil (every mask level back to 0).
 * While the context is lost it does nothing.
 *
 *   clear(gpu, '#1099bb')
 *   clear(gpu, [1, 0, 0, 0.5], { target }) // half-transparent red
 */
export function clear(
  gpu: Cable,
  color: ColorSource,
  options: { readonly target?: Framebuffer } = {},
): void {
  const { gl } = gpu
  const rgba = premultiplied(color, 'cable') // a wrong colour throws even while the context is lost
  if (gl.isContextLost()) return
  aim(gpu, options.target)
  gl.clearColor(...rgba)
  gl.clearStencil(0)
  gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT)
}
