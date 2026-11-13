import { panel } from '../panel'
import { boolean, number } from '../params'

/** What `pinchPanel` needs from a pinch piece, as a value: theater's `pinch` fits as it is. */
export type PinchPiece = (
  el: HTMLElement,
  options: {
    scale: { min: number; max: number }
    pan: boolean
    rotate: boolean
    signal: AbortSignal
  },
) => unknown

/**
 * Pinch: two fingers or a trackpad zoom the element — the pinch piece
 * given (theater's `pinch`) underneath. `data-pinch-min` / `-max` (1 to
 * 4), `-pan`, `-rotate`. Give zoom buttons too.
 *
 *   import { pinch } from '@nexoamigos/nexo/theater/pinch'
 *   registry({ pinch: pinchPanel(pinch) })
 *   <div data-panel="pinch" data-pinch-max="4" data-pinch-pan>
 */
export function pinchPanel(pinch: PinchPiece) {
  return panel({
    params: PINCH_PARAMS,
    connect(el, { min, max, pan, rotate }, { signal }) {
      pinch(el as HTMLElement, { scale: { min, max }, pan, rotate, signal })
    },
  })
}

const PINCH_PARAMS = {
  min: number(1),
  max: number(4),
  pan: boolean(),
  rotate: boolean(),
}
