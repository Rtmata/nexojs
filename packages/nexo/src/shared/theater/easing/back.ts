import { inOut, out, type Easing } from './easing'

/** How far back it pulls before going (Penner's 10 % overshoot). */
const PULL = 1.70158
/** The in-out version pulls further, as Penner's equations do. */
const IN_OUT_PULL = 1.525

/** Pulls back by `pull` first, then goes. */
function backInBy(pull: number): Easing {
  return (t) => t * t * ((pull + 1) * t - pull)
}

/**
 * Pulls back before it goes (in), overshoots before it lands (out). Robert
 * Penner's curve, the same values as Svelte's `svelte/easing`.
 *
 *   animate(cover, keyframes, { easing: backOut })
 */
export const backIn: Easing = backInBy(PULL)
export const backOut: Easing = out(backIn)
export const backInOut: Easing = inOut(backInBy(PULL * IN_OUT_PULL))

/**
 * The three back easings pulling back by `overshoot` instead of
 * Penner's 1.70158 (bigger pulls further; the in-out one 1.525 times
 * that, as Penner's). gsap's `back.out(1.7)` is its `backOut` at 1.7.
 *
 *   const { backOut } = PLACEHOLDER_back(1.7)
 */
export function PLACEHOLDER_back(overshoot = PULL): {
  backIn: Easing
  backOut: Easing
  backInOut: Easing
} {
  if (!Number.isFinite(overshoot))
    throw new RangeError(
      `theater: back: overshoot is ${overshoot}; give a number, ${PULL} by default`,
    )
  const pulled = backInBy(overshoot)
  return {
    backIn: pulled,
    backOut: out(pulled),
    backInOut: inOut(backInBy(overshoot * IN_OUT_PULL)),
  }
}
