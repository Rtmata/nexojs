import type { GpuBlendMode } from '../line/nodes'

/**
 * How a draw is mixed with what is already there, premultiplied as every
 * colour in cable, with Pixi's names and factors: `normal` lays it over,
 * `add` adds light, `multiply` darkens, `screen` lightens, `erase` cuts
 * its shape out of what's below, `none` replaces it (for a picture
 * already mixed with its backdrop by a shader, as an advanced blend mode
 * is), `min` and `max` keep the smaller or larger in each channel; the
 * `-npm` ones take a colour whose alpha isn't premultiplied.
 */
export type BlendMode = GpuBlendMode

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
  | 'ONE'
  | 'ZERO'
  | 'SRC_ALPHA'
  | 'ONE_MINUS_SRC_ALPHA'
  | 'DST_COLOR'
  | 'ONE_MINUS_SRC_COLOR'

/**
 * Pixi v8.23's factors (`mapWebGLBlendModesToPixi`): source and
 * destination for the colour, then for the alpha, and how the two are
 * put together. Where Pixi gives two factors, the alpha takes the same.
 */
const BLENDS: Record<
  BlendMode,
  readonly [Factor, Factor, Factor, Factor, 'FUNC_ADD' | 'MIN' | 'MAX']
> = {
  normal: [
    'ONE',
    'ONE_MINUS_SRC_ALPHA',
    'ONE',
    'ONE_MINUS_SRC_ALPHA',
    'FUNC_ADD',
  ],
  add: ['ONE', 'ONE', 'ONE', 'ONE', 'FUNC_ADD'],
  multiply: [
    'DST_COLOR',
    'ONE_MINUS_SRC_ALPHA',
    'ONE',
    'ONE_MINUS_SRC_ALPHA',
    'FUNC_ADD',
  ],
  screen: [
    'ONE',
    'ONE_MINUS_SRC_COLOR',
    'ONE',
    'ONE_MINUS_SRC_ALPHA',
    'FUNC_ADD',
  ],
  erase: [
    'ZERO',
    'ONE_MINUS_SRC_ALPHA',
    'ZERO',
    'ONE_MINUS_SRC_ALPHA',
    'FUNC_ADD',
  ],
  none: ['ONE', 'ZERO', 'ONE', 'ZERO', 'FUNC_ADD'], // Pixi turns blending off: the same pixels
  min: ['ONE', 'ONE', 'ONE', 'ONE', 'MIN'],
  max: ['ONE', 'ONE', 'ONE', 'ONE', 'MAX'],
  'normal-npm': [
    'SRC_ALPHA',
    'ONE_MINUS_SRC_ALPHA',
    'ONE',
    'ONE_MINUS_SRC_ALPHA',
    'FUNC_ADD',
  ],
  'add-npm': ['SRC_ALPHA', 'ONE', 'ONE', 'ONE', 'FUNC_ADD'],
  'screen-npm': [
    'SRC_ALPHA',
    'ONE_MINUS_SRC_COLOR',
    'ONE',
    'ONE_MINUS_SRC_ALPHA',
    'FUNC_ADD',
  ],
}

/** Sets the blend for the next draws; a mode cable doesn't know throws, naming the ones it does. */
export function useBlend(
  gl: WebGL2RenderingContext,
  mode: BlendMode = 'normal',
): void {
  const blend = BLENDS[mode]
  if (!blend)
    throw new Error(
      `cable: blend "${mode}" is not one of ${Object.keys(BLENDS).join(', ')}`,
    )
  const [
    sourceColor,
    destinationColor,
    sourceAlpha,
    destinationAlpha,
    equation,
  ] = blend
  gl.blendFuncSeparate(
    gl[sourceColor],
    gl[destinationColor],
    gl[sourceAlpha],
    gl[destinationAlpha],
  )
  gl.blendEquation(gl[equation])
}

/** Sets the stencil for the next draws, or turns it off when there is none. */
export function useStencil(
  gl: WebGL2RenderingContext,
  stencil?: Stencil,
): void {
  if (!stencil) {
    gl.disable(gl.STENCIL_TEST)
    return
  }
  gl.enable(gl.STENCIL_TEST)
  gl.stencilFunc(gl.EQUAL, stencil.level, 0xff)
  gl.stencilOp(gl.KEEP, gl.KEEP, gl[OPS[stencil.mode]])
  const drawsColour = stencil.mode === 'test' // writing a mask draws no colour
  gl.colorMask(drawsColour, drawsColour, drawsColour, drawsColour)
}

const OPS = { increment: 'INCR', decrement: 'DECR', test: 'KEEP' } as const

/** Back to drawing colour everywhere, mixed normally: what a draw without these options expects. */
export function resetState(gl: WebGL2RenderingContext): void {
  gl.colorMask(true, true, true, true)
  gl.disable(gl.STENCIL_TEST)
  useBlend(gl, 'normal')
}
