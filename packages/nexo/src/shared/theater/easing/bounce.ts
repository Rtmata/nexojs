import { inOut, out, type Easing } from './easing'

/** Penner's numbers: how hard the ball falls, and the run cut in 2.75ths where it lands. */
const FALL = 7.5625
const WIDTH = 2.75

/**
 * A ball dropped on the floor: four bounces, each lower (out). Robert
 * Penner's curve, the same values as gsap's `bounce`: each bounce a
 * parabola that lands on 1. Svelte's `svelte/easing` draws other bounces
 * (its second one dips 0.05 lower, its last two split elsewhere).
 *
 *   animate(cover, keyframes, { easing: bounceOut })
 */
export const bounceOut: Easing = (t) => {
  if (t < 1 / WIDTH) return FALL * t * t
  if (t < 2 / WIDTH) return FALL * (t - 1.5 / WIDTH) ** 2 + 0.75
  if (t < 2.5 / WIDTH) return FALL * (t - 2.25 / WIDTH) ** 2 + 0.9375
  return FALL * (t - 2.625 / WIDTH) ** 2 + 0.984375
}
// the mirror works both ways: mirrored, an out is its in
export const bounceIn: Easing = out(bounceOut)
export const bounceInOut: Easing = inOut(bounceIn)
