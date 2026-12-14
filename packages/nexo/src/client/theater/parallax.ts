import { animate } from './animate'
import type { Playback } from './playback'
import { REDUCED_MOTION_QUERY } from '../motion/reduce'
import { scroll, vertical, type ScrollAxis } from './scroll'

export interface ParallaxOptions {
  /**
   * How much it lags behind the scroll: 0 moves with the page, 0.5 at
   * about half its speed (far away), negative ahead of it (near).
   */
  depth: number
  /** `block` by default. */
  axis?: ScrollAxis
  /** Required: as `scroll`'s, it unlinks the layer when it aborts. */
  signal: AbortSignal
}

/** Half a viewport each way at depth 1. */
const REACH = 50

/**
 * A layer moving at its own speed while its element crosses the viewport.
 * It is exactly `scroll(animate(el, { translate }), { subject: el })`
 * — with that piece's fallback and signal. Under reduced motion there is
 * no parallax at all: the layer stays where the page puts it, and it
 * follows the preference while the page is open (the visitor may turn it
 * on just when the parallax bothers them).
 *
 *   parallax(far, { depth: 0.2, signal })
 */
export function parallax(el: Element, options: ParallaxOptions): void {
  const reach = options.depth * REACH
  const isVertical = vertical(options.axis)
  const at = (amount: number) =>
    isVertical ? `0 ${amount}vh` : `${amount}vw 0`
  const keyframes = { translate: [at(-reach), at(reach)] }
  const timing = { duration: 1000, easing: 'linear', reduce: false } as const
  const { axis, signal } = options
  const preference = matchMedia(REDUCED_MOTION_QUERY)

  // Linked while the visitor doesn't ask for less motion; let go (back to where the page puts it) while they do.
  let link: { layer: Playback; unlinked: AbortController } | null = null
  const followPreference = () => {
    if (preference.matches && link) {
      link.layer.cancel() // gone, not kept where it is: the page's own place
      link.unlinked.abort()
      link = null
    }
    if (preference.matches || link || signal.aborted) return
    const unlinked = new AbortController()
    const layer = animate(el, keyframes, timing)
    const linked = AbortSignal.any([signal, unlinked.signal])
    scroll(layer, { subject: el, axis, signal: linked })
    link = { layer, unlinked }
  }
  followPreference()
  preference.addEventListener('change', followPreference, { signal })
}
