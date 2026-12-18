import {
  DEFAULT_EASING,
  delayOf,
  durationOf,
  type AnimateOptions,
} from '../../shared/theater/options'
import { reducedMotion } from '../motion/reduce'
import { speedOf } from '../motion/speed'
import { keepWhatIsSeen, runningFill, type Fill } from './element'
import { AnimationGroup } from './group'
import { applyJumps, splitForReduce, type Keyframes } from './keyframes'
import type { Playback } from './playback'
import { listOf, type Targets } from './targets'

/**
 * `animate`'s options an element on WAAPI alone can take: the browser's
 * own easing (a CSS string), no spring or `repeatDelay` (theater's
 * curves sample those), and a delay that may differ per element.
 */
interface ElementTiming extends Pick<
  AnimateOptions,
  'duration' | 'iterations' | 'direction' | 'reduce' | 'signal'
> {
  /** In ms, before speed; a function gives each element of a list its own (`stagger`). */
  readonly delay?: number | ((index: number, count: number) => number)
  /** A CSS easing, as WAAPI reads it. `ease` by default (CSS's). */
  readonly easing?: string
  /** As `animate`'s. */
  readonly fill?: Fill
}

/** `[ms, fn]`: ms from the start (delay included), before speed. */
type TimedCall = readonly [ms: number, fn: () => unknown]

/**
 * The options; `calls` runs each function once, so with them `iterations`
 * is 1: a call has no single time in a repeat (WAAPI's delay comes once).
 */
export type AnimateElementsOptions = ElementTiming &
  (
    | { readonly calls?: undefined }
    | { readonly calls: readonly TimedCall[]; readonly iterations?: 1 }
  )

/**
 * `animate` for elements only, on the browser's own WAAPI: the same
 * options as far as WAAPI goes, the same `Animation` shape back, the
 * same speed and reduced motion, and what you see stays at the end. It
 * brings none of theater's curves, springs, values or sequences, so a
 * panel's script stays small. `calls` runs functions at their time, on
 * the same clock (see `Call`).
 *
 *   animateElements(cards, { opacity: [0, 1], translate: ['0 24px', '0 0'] }, { delay: stagger(60) })
 *   animateElements(layer, { opacity: [1, 0] }, { duration: 300, calls: [[0, showPage], [300, () => layer.remove()]] })
 */
export function animateElements(
  targets: Targets,
  keyframes: Keyframes,
  options: AnimateElementsOptions = {},
): Playback {
  const calls = [...(options.calls ?? [])]
  calls.forEach(checkCall)
  if (calls.length > 0 && (options.iterations ?? 1) !== 1)
    throw new RangeError(
      `theater: animateElements: calls runs each function once, and iterations is ${String(options.iterations)}; for calls on every time through, use animate with a sequence`,
    )
  const list = listOf(targets) // in a worker it says elements are the page's
  const animations: Playback[] = list.map((el, index) => {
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
            fill: runningFill(options.fill),
          }
    const animation = el.animate(split.keyframes, timing)
    keepWhatIsSeen(animation, options.signal)
    return animation
  })
  if (calls.length === 0 && targets instanceof Element) return animations[0]!

  // Each call an empty animation on the first element, in the group: it
  // keeps the elements' speed, pauses, finishes and cancels with them.
  // By time, so finish() ends them, and runs them, in order.
  const host = list[0] ?? document.documentElement
  const speed = speedOf(host)
  const jump = reducedMotion() && options.reduce === 'jump'
  calls.sort((a, b) => a[0] - b[0])
  for (const [ms, fn] of calls) {
    // filled as the elements' are, so even one at 0 ms stays listed (getAnimations) until it ends; retired the same way
    const timing = {
      duration: jump ? 0 : ms / speed,
      fill: 'forwards' as const,
    }
    const empty = host.animate([], timing)
    animations.push(new Call(empty, fn))
    keepWhatIsSeen(empty, options.signal)
  }
  return new AnimationGroup(animations)
}

/** Throws, saying how to fix it, when an entry of `calls` is not `[ms, fn]`. */
function checkCall(
  call: readonly [number, () => unknown],
  index: number,
): void {
  const [ms, fn] = call
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) {
    throw new RangeError(
      `theater: animateElements: calls[${index}] runs at ${String(ms)} ms; write a finite number of ms from 0 (the animation's start, delay included)`,
    )
  }
  if (typeof fn !== 'function') {
    throw new TypeError(
      `theater: animateElements: calls[${index}] is [ms, function]; its second item is a ${typeof fn}`,
    )
  }
}

/**
 * One entry of `calls`: an empty WAAPI animation whose end runs the
 * function, as `animate`'s function segments run: only moving forwards
 * (not after `reverse()`, not on a seek), pending ones at once on
 * `finish()`, none after `cancel()` or the signal's abort. One that
 * throws is reported, and the others still run. It runs once: its
 * `finished` resolves after the function ran, so the group's resolves
 * after the last.
 * (pattern: decorator — the animation's own `Playback`, telling a seek
 * from a pass.)
 */
class Call implements Playback {
  readonly #animation: Animation

  readonly finished: Promise<Call>
  /** Seeked to its end (and not back before it): what a seek goes over doesn't run. */
  #seeked = false

  constructor(animation: Animation, fn: () => unknown) {
    this.#animation = animation
    this.finished = animation.finished.then(() => {
      if (!this.#seeked && animation.playbackRate > 0) {
        try {
          fn()
        } catch (error) {
          reportError(error) // as a panel's handler: the others go on
        }
      }
      return this
    })
    this.finished.catch(() => {})
  }

  play(): void {
    this.#animation.play()
  }

  pause(): void {
    this.#animation.pause()
  }

  reverse(): void {
    this.#animation.reverse()
  }

  finish(): void {
    this.#animation.finish()
  }

  cancel(): void {
    this.#animation.cancel()
  }

  get currentTime(): CSSNumberish | null {
    return this.#animation.currentTime
  }

  set currentTime(ms: CSSNumberish | null) {
    const end = this.#animation.effect?.getComputedTiming().endTime
    this.#seeked = Number(ms) >= Number(end) // a seek back before it leaves it to run when the clock passes it
    this.#animation.currentTime = ms
  }

  get playbackRate(): number {
    return this.#animation.playbackRate
  }

  set playbackRate(rate: number) {
    this.#animation.playbackRate = rate
  }

  get playState(): AnimationPlayState {
    return this.#animation.playState
  }
}
