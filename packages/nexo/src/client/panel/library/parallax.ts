import { panel } from '../panel'
import { number, oneOf } from '../params'

/** What `parallaxPanel` needs from a parallax piece, as a value: theater's `parallax` fits as it is. */
export type ParallaxPiece = (
  el: Element,
  options: {
    depth: number
    axis: 'block' | 'inline' | 'x' | 'y'
    signal: AbortSignal
  },
) => unknown

/**
 * Parallax: the element lags (or leads) the scroll by its depth — the
 * parallax piece given (theater's `parallax`, with its fallback and its
 * "nothing under reduced motion") underneath. `data-parallax-depth` (0.5
 * by default), `data-parallax-axis`.
 *
 *   import { parallax } from '@nexoamigos/nexo/theater/parallax'
 *   registry({ parallax: parallaxPanel(parallax) })
 *   <div data-panel="parallax" data-parallax-depth="0.3">
 */
export function parallaxPanel(parallax: ParallaxPiece) {
  return panel({
    params: {
      depth: number(0.5),
      axis: oneOf(['block', 'inline', 'x', 'y'], 'block'),
    },
    connect(el, { depth, axis }, { signal }) {
      parallax(el, { depth, axis, signal })
    },
  })
}
