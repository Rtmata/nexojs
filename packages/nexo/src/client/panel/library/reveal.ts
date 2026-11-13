import { panel } from '../panel'
import { boolean, number, string } from '../params'

/** Marks the element while it is in view: the page's CSS animates it. */
export const IN_VIEW = 'data-in-view'

/** What `revealPanel` needs from an in-view piece, as a value: theater's `inView` fits as it is. */
export type InViewPiece = (
  targets: Element,
  enter: (entry: unknown, run: { signal: AbortSignal }) => unknown,
  options: {
    amount: number
    once: boolean
    margin: string
    signal: AbortSignal
  },
) => void

/**
 * Reveal: `data-in-view` is on the element while it is in view, so CSS
 * can animate its arrival; the in-view piece given (theater's `inView`)
 * underneath, a visit per entry. `data-reveal-amount` (0–1, how much must
 * show), `-once`, `-margin` (CSS margins around the viewport).
 *
 *   import { inView } from '@nexoamigos/nexo/theater/in-view'
 *   registry({ reveal: revealPanel(inView) })
 *   <section data-panel="reveal" data-reveal-amount="0.3">
 *   [data-in-view] { animation: rise 0.4s both }
 */
export function revealPanel(inView: InViewPiece) {
  return panel({
    params: { amount: number(0), once: boolean(), margin: string('0px') },
    connect(el, { amount, once, margin }, { signal }) {
      inView(el, marking(el, once), { amount, once, margin, signal })
    },
  })
}

/** Each visit sets the mark; it goes when the visit ends, unless once. */
function marking(el: Element, once: boolean) {
  return (_: unknown, run: { signal: AbortSignal }) => {
    el.setAttribute(IN_VIEW, '')
    if (!once)
      run.signal.addEventListener('abort', () => el.removeAttribute(IN_VIEW))
  }
}
