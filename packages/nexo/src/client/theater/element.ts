import {
  curveOf,
  DEFAULT_EASING,
  delayOf,
  durationOf,
  repeatDelayOf,
  type AnimateOptions,
} from '../../shared/theater/options'
import { restingTiming } from '../../shared/theater/part-clock'
import { onAbortUntil } from '../settle/abort'
import { applyJumps, splitForReduce, type Keyframes } from './keyframes'
import { reducedMotion } from '../motion/reduce'
import { speedOf } from '../motion/speed'

/**
 * WAAPI timing from theater's options: time divided
 * by the element's speed; a CSS easing passed as it is (the browser reads
 * it exactly); a function or a spring sampled into `linear()`, and so is
 * any easing with a rest between iterations, which WAAPI has not.
 */
function timingOf(
  options: ElementAnimateOptions,
  speed: number,
): KeyframeAnimationOptions {
  const base = {
    delay: delayOf(options) / speed,
    iterations: options.iterations ?? 1,
    direction: options.direction ?? 'normal',
    composite: compositeOf(options),
    fill: runningFill(options.fill),
  }
  const repeatDelay = repeatDelayOf(options) / speed
  if (repeatDelay === 0) return { ...base, ...curveTiming(options, speed) }
  const curve = curveOf(options, speed)
  const once = [
    { at: 0, value: 0 },
    { at: curve.duration, value: 1 },
  ]
  const { iterations, direction } = base
  const progress = (f: number) => curve.at(f * curve.duration)
  return {
    ...base,
    ...restingTiming(
      once,
      { length: curve.duration, repeatDelay, iterations, direction },
      progress,
    ),
  }
}

/** WAAPI's fill values; `'auto'` is left out: on an animation it means `'none'`. */
export type Fill = 'none' | 'backwards' | 'forwards' | 'both'

/** `animate`'s options for elements: those of any target, plus `composite` and `fill`. */
export interface ElementAnimateOptions extends AnimateOptions {
  /**
   * WAAPI's: how it combines with what is under it — `'replace'` (the
   * default), `'add'` (on top: FLIP over a drag), `'accumulate'`.
   */
  composite?: CompositeOperation
  /**
   * WAAPI's. The end always stays (what you see stays); `fill` only
   * decides the delay: `'backwards'` or `'both'` show the first frame
   * while the element waits, `'forwards'` (the default) or `'none'` its
   * own style.
   */
  fill?: Fill
}

/**
 * The fill the browser runs: forwards always, so the end is there to
 * keep; backwards too when the option asks to hold the first frame.
 */
export function runningFill(fill: Fill = 'forwards'): FillMode {
  if (!FILLS.includes(fill))
    throw new TypeError(
      `theater: fill is ${JSON.stringify(fill)}; write 'none', 'backwards', 'forwards' or 'both'`,
    )
  return fill === 'backwards' || fill === 'both' ? 'both' : 'forwards'
}

const FILLS: readonly unknown[] = ['none', 'backwards', 'forwards', 'both']

function compositeOf(options: ElementAnimateOptions): CompositeOperation {
  return options.composite ?? 'replace'
}

export function curveTiming(
  options: AnimateOptions,
  speed: number,
): KeyframeAnimationOptions {
  const duration = durationOf(options) / speed
  const easing = options.easing ?? DEFAULT_EASING
  if (!options.spring && typeof easing === 'string') return { duration, easing }
  const curve = curveOf(options, speed)
  return { duration: curve.duration, easing: curve.toCss() }
}

/**
 * "What you see stays": at its end the animation's values are
 * written inline and it is retired, so nothing jumps back and nothing
 * piles up. Aborting the signal does the same where it is. An explicit
 * `cancel()` is WAAPI's: back to the start.
 */
export function keepWhatIsSeen(
  animation: Animation,
  signal?: AbortSignal,
): void {
  const retire = () => settle(animation)
  const ended = animation.finished.then(
    () => settleAtEnd(animation),
    () => {},
  )
  onAbortUntil(signal, retire, ended)
}

/**
 * Animations whose end adds nothing to what is under them (FLIP, added on
 * top and ending at no offset): at their end there is nothing to write
 * inline, and writing would freeze what is under them (a drag's live
 * `translate`). Stopped early, they keep where they are, as any.
 */
const restingAtEnd = new WeakSet<Animation>()

export function endsAtRest(animation: Animation): void {
  restingAtEnd.add(animation)
}

function settleAtEnd(animation: Animation): void {
  if (restingAtEnd.has(animation)) animation.cancel()
  else settle(animation)
}

/**
 * Animations driven by scroll: reaching their end is not the end of
 * them — scrolling back runs them again — so they are only retired when
 * unlinked (the scroll's signal aborts).
 */
const scrollLinked = new WeakSet<Animation>()

export function linkToScroll(animation: Animation): void {
  scrollLinked.add(animation)
}

/** Unlinks it from the scroll and retires it where it is. */
export function unlinkFromScroll(animation: Animation): void {
  scrollLinked.delete(animation)
  settle(animation)
}

export function settle(animation: Animation): void {
  if (scrollLinked.has(animation) || animation.playState === 'idle') return
  const pseudo = (animation.effect as KeyframeEffect | null)?.pseudoElement
  if (pseudo) return // a pseudo-element has no style attribute: it keeps its fill
  try {
    commitIfRendered(animation)
  } finally {
    animation.cancel() // whatever happened, a fill-forwards animation never stays behind
  }
}

/**
 * What `commitStyles` throws where there is nothing to keep: an element no
 * longer rendered (an exit removed it, `display: none` hid it) or one with
 * no style attribute to write to.
 */
const NOTHING_TO_KEEP = new Set([
  'InvalidStateError',
  'NoModificationAllowedError',
])

function commitIfRendered(animation: Animation): void {
  // WebKit (Playwright's 2370, 2026-12) commits a stale value, often the
  // first frame, after an animation with a delay ends on its own: 5 of 5
  // fresh pages at a 100 ms delay. Seeking to where it is refreshes it (0
  // of 5); pause(), finish(), two frames or reading the style did not.
  // Kept until WebKit fixes it: VISION lists it to re-measure.
  if (animation.currentTime !== null)
    animation.currentTime = animation.currentTime
  try {
    animation.commitStyles()
  } catch (error) {
    if (!NOTHING_TO_KEEP.has((error as DOMException).name)) throw error
  }
}

/**
 * Where a sequence puts an element's animation: it runs for the whole
 * sequence, as often, as late, resting and in the direction the sequence
 * does, and its `easing` (a `linear()` from the part's clock) says where
 * its keyframes are at each moment — waiting in its first state before
 * its place and holding its last after. The sequence, not the part,
 * settles it.
 */
export interface Place {
  duration: number
  easing: string
  iterations: number
  direction: PlaybackDirection
  delay: number
  iterationStart: number
  endDelay: number
}

/**
 * One element's animation on WAAPI: the browser runs it (transform
 * and opacity off the main thread) and `getAnimations()` sees it, so
 * omino's exits wait for it. Reduced motion is applied when it starts.
 */
export function animateElement(
  el: Element,
  keyframes: Keyframes,
  options: ElementAnimateOptions,
  place?: Place,
): Animation {
  const reduced = reducedMotion()
  const running = runningKeyframes(el, keyframes, options)
  const animation = el.animate(running, timingFor(el, options, reduced, place))
  if (!place) keepWhatIsSeen(animation, options.signal)
  return animation
}

/**
 * Reduced motion applied to one element's keyframes: what jumps is
 * written now (see `jump`), what runs is returned.
 */
export function runningKeyframes(
  el: Element,
  keyframes: Keyframes,
  options: ElementAnimateOptions,
): Keyframes {
  const split = splitForReduce(keyframes, options.reduce, reducedMotion())
  jump(el, split.jumps, options)
  return split.keyframes
}

/**
 * What reduced motion takes out goes straight to its end: written
 * inline, or — added on top of what is under it — as an instant
 * animation with the same composite, settled as any. In a
 * sequence it lands at once too, as an inline jump does: not at its
 * part's delay, and outside the sequence's seek.
 */
function jump(
  el: Element,
  jumps: Map<string, string>,
  options: ElementAnimateOptions,
): void {
  const composite = compositeOf(options)
  if (composite === 'replace') return applyJumps(el, jumps)
  if (jumps.size === 0) return
  const end = Object.fromEntries(jumps)
  const timing = { duration: 0, fill: 'forwards' as const, composite }
  keepWhatIsSeen(el.animate([end], timing), options.signal)
}

/** All jumps under `reduce: 'jump'`; in a sequence, its place; else the options' timing. */
function timingFor(
  el: Element,
  options: ElementAnimateOptions,
  reduced: boolean,
  place?: Place,
): KeyframeAnimationOptions {
  const composite = compositeOf(options)
  if (reduced && options.reduce === 'jump') return { duration: 0, composite }
  if (place) return { ...place, composite, fill: 'both' }
  return timingOf(options, speedOf(el))
}
