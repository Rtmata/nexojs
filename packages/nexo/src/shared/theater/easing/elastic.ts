import { inOut, out, type Easing } from './easing'

/** Penner's period, as a share of the whole run: the curve of Svelte's `svelte/easing`. */
const PERIOD = 4 / 13

/**
 * The three elastic easings with an amplitude and a period of your own,
 * gsap's formula: `elasticWith(1, 0.3)` is its `elastic.out`, and
 * `elasticWith(1, 0.45)` its `elastic.inOut`. A bigger amplitude swings
 * further; a smaller period swings more often. Below 1, gsap keeps the
 * amplitude at 1 and stretches the period instead: a smaller swing would
 * not start at 0.
 *
 *   const { elasticOut } = elasticWith(1, 0.3)
 */
export function elasticWith(
  amplitude = 1,
  period = PERIOD,
): { elasticIn: Easing; elasticOut: Easing; elasticInOut: Easing } {
  if (!(amplitude > 0 && Number.isFinite(amplitude)))
    throw new RangeError(
      `theater: elastic: amplitude is ${amplitude}; give a number above 0, 1 by default`,
    )
  if (!(period > 0 && Number.isFinite(period)))
    throw new RangeError(
      `theater: elastic: period is ${period}; give a number above 0, 4/13 by default`,
    )
  const swing = Math.max(amplitude, 1)
  const wave = period / Math.min(amplitude, 1)
  // where the wave starts, so the curve leaves 0 at 0
  const shift = (wave / (2 * Math.PI)) * Math.asin(1 / swing)
  const elasticIn: Easing = (t) =>
    t === 0
      ? 0
      : -swing *
        2 ** (10 * (t - 1)) *
        Math.sin(((1 - t - shift) * 2 * Math.PI) / wave)
  return {
    elasticIn,
    elasticOut: out(elasticIn),
    elasticInOut: inOut(elasticIn),
  }
}

/**
 * A spring released from a stretch: swings past both ends. Robert
 * Penner's curve, the same values as Svelte's `svelte/easing` (each of In
 * / Out / InOut); `elasticWith` gives them with gsap's amplitude and period.
 *
 *   animate(cover, keyframes, { easing: elasticOut })
 */
export const { elasticIn, elasticOut, elasticInOut } = elasticWith()
