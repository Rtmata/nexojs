/**
 * How a draw is mixed with what is already there, premultiplied as every
 * colour in cable: `normal` lays it over, `add` adds light, `multiply`
 * darkens, `screen` lightens, `erase` cuts its shape out of what's below,
 * `none` replaces it (Pixi's name): for a picture already mixed with its
 * backdrop by a shader, as an advanced blend mode is.
 */
export type BlendMode =
  'normal' | 'add' | 'multiply' | 'screen' | 'erase' | 'none'

/**
 * A draw's part in a stencil mask (a shape that hides or shows). The
 * stencil holds a level per pixel, 0 after `clear`:
 * - `increment`: where the level is `level`, it becomes `level + 1`; no colour is drawn;
 * - `decrement`: where the level is `level`, it becomes `level - 1`; no colour is drawn;
 * - `test`: colour is drawn only where the level is `level`.
 * Nested masks are levels: push with `increment` at the level shown now,
 * draw with `test` at the next, pop with `decrement` at that next level.
 */
export interface Stencil {
  readonly mode: 'increment' | 'decrement' | 'test'
  readonly level: number
}

type Factor =
  'ONE' | 'ZERO' | 'ONE_MINUS_SRC_ALPHA' | 'DST_COLOR' | 'ONE_MINUS_SRC_COLOR'

/** Source and destination factors for premultiplied colours. */
const BLENDS: Record<BlendMode, readonly [Factor, Factor]> = {
  normal: ['ONE', 'ONE_MINUS_SRC_ALPHA'],
  add: ['ONE', 'ONE'],
  multiply: ['DST_COLOR', 'ONE_MINUS_SRC_ALPHA'],
  screen: ['ONE', 'ONE_MINUS_SRC_COLOR'],
  erase: ['ZERO', 'ONE_MINUS_SRC_ALPHA'],
  none: ['ONE', 'ZERO'],
}

/** Sets the blend for the next draws; a mode cable doesn't know throws, naming the ones it does. */
export function useBlend(
  gl: WebGL2RenderingContext,
  mode: BlendMode = 'normal',
): void {
  const factors = BLENDS[mode]
  if (!factors)
    throw new Error(
      `cable: blend "${mode}" is not one of ${Object.keys(BLENDS).join(', ')}`,
    )
  gl.blendFunc(gl[factors[0]], gl[factors[1]])
}

/** Sets the stencil for the next draws, or turns it off when there is none. */
export function useStencil(
  gl: WebGL2RenderingContext,
  stencil?: Stencil,
): void {
  if (!stencil) return void gl.disable(gl.STENCIL_TEST)
  gl.enable(gl.STENCIL_TEST)
  gl.stencilFunc(gl.EQUAL, stencil.level, 0xff)
  gl.stencilOp(gl.KEEP, gl.KEEP, gl[OPS[stencil.mode]])
  const colour = stencil.mode === 'test' // writing a mask draws no colour
  gl.colorMask(colour, colour, colour, colour)
}

const OPS = { increment: 'INCR', decrement: 'DECR', test: 'KEEP' } as const

/** Back to drawing colour everywhere, mixed normally: what a draw without these options expects. */
export function resetState(gl: WebGL2RenderingContext): void {
  gl.colorMask(true, true, true, true)
  gl.disable(gl.STENCIL_TEST)
  useBlend(gl, 'normal')
}
