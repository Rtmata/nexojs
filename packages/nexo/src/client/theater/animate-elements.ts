import {
  DEFAULT_EASING,
  delayOf,
  durationOf,
  type AnimateOptions,
} from '../../shared/theater/options'
import { reducedMotion } from '../motion/reduce'
import { speedOf } from '../motion/speed'
import { keepWhatIsSeen } from './element'
import { AnimationGroup } from './group'
import { applyJumps, splitForReduce, type Keyframes } from './keyframes'
import type { Playback } from './playback'
import { listOf, type Targets } from './targets'

/**
 * `animate`'s options an element on WAAPI alone can take: the browser's
 * own easing (a CSS string), no spring or `repeatDelay` (theater's
 * curves sample those), and a delay that may differ per element.
 */
export interface AnimateElementsOptions extends Pick<
  AnimateOptions,
  'duration' | 'iterations' | 'direction' | 'reduce' | 'signal'
> {
  /** In ms, before speed; a function gives each element of a list its own (`stagger`). */
  readonly delay?: number | ((index: number, count: number) => number)
  /** A CSS easing, as WAAPI reads it. `ease` by default (CSS's). */
  readonly easing?: string
}

/**
 * `animate` for elements only, on the browser's own WAAPI: the same
 * options as far as WAAPI goes, the same `Animation` shape back, the
 * same speed and reduced motion, and what you see stays at the end. It
 * brings none of theater's curves, springs, values or sequences, so a
 * panel's script stays small.
 *
 *   animateElements(cards, { opacity: [0, 1], translate: ['0 24px', '0 0'] }, { delay: stagger(60) })
 */
export function animateElements(
  targets: Targets,
  keyframes: Keyframes,
  options: AnimateElementsOptions = {},
): Playback {
  const list = listOf(targets) // first: in a worker it says elements are the page's
  const animations = list.map((el, index) => {
    // what reduced motion takes out jumps to its end now; the rest runs
    const reduced = reducedMotion()
    const split = splitForReduce(keyframes, options.reduce, reduced)
    applyJumps(el, split.jumps)
    // animate's timing on WAAPI: time divided by the speed below the element
    const speed = speedOf(el)
    const timing: KeyframeAnimationOptions =
      reduced && options.reduce === 'jump'
        ? { duration: 0 }
        : {
            duration: durationOf(options) / speed,
            delay: delayOf(options, index, list.length) / speed,
            easing: options.easing ?? DEFAULT_EASING,
            iterations: options.iterations ?? 1,
            direction: options.direction ?? 'normal',
            fill: 'forwards',
          }
    const animation = el.animate(split.keyframes, timing)
    keepWhatIsSeen(animation, options.signal)
    return animation
  })
  if (targets instanceof Element) return animations[0]!
  return new AnimationGroup(animations)
}
