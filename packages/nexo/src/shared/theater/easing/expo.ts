import { inOut, out, type Easing } from './easing'

/**
 * Exponential: doubles every tenth of the way. gsap's blend of Robert
 * Penner's curve: Penner's starts at 2⁻¹⁰, not 0, so it jumps at its
 * start, as Svelte's `svelte/easing` does; weighted by `t`, with a little
 * of `t⁶` to make up for it, it leaves 0 smoothly and lands on 1.
 *
 *   animate(cover, keyframes, { easing: expoOut })
 */
export const expoIn: Easing = (t) => 2 ** (10 * (t - 1)) * t + t ** 6 * (1 - t)
export const expoOut: Easing = out(expoIn)
export const expoInOut: Easing = inOut(expoIn)
