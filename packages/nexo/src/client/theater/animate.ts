import { delayOf, type ValueAnimateOptions } from '../../shared/theater/options'
import { animateElement, type ElementAnimateOptions } from './element'
import { AnimationGroup } from './group'
import type { Keyframes } from './keyframes'
import { writerOf, type Playback, type ValueTarget } from './playback'
import {
  animateSequence,
  isSequence,
  type Sequence,
  type SequenceItem,
  type SequenceOptions,
} from './sequence'
import { pageSpeed } from '../motion/speed'
import { listOf, type Targets } from './targets'
import {
  isValueCall,
  startValue,
  valueTrack,
  type ValueAnimation,
} from './value'

export type {
  AnimateOptions,
  ValueAnimateOptions,
} from '../../shared/theater/options'
export type { ElementAnimateOptions, Fill } from './element'
export type { Keyframes } from './keyframes'
export type {
  CallSegmentOptions,
  ElementSegmentOptions,
  Segment,
  SequenceItem,
  SequenceOptions,
  SequenceSegmentOptions,
  ValueSegmentOptions,
} from './sequence'

export type { Targets } from './targets'

/**
 * A journey from A to B, on the clock its target asks for:
 * an element (or a list) runs on WAAPI, a value on theater's frame loop.
 * It returns WAAPI's `Animation` shape either way. Each target takes its
 * own options: an element `composite` and `fill`, a value `inertia`.
 *
 *   animate(cover, { opacity: [0, 1], translate: ['0 24px', '0 0'] }, { spring: { bounce: 0.2 } })
 *   animate([0, 1200], (n) => (count.textContent = String(Math.round(n))), { duration: 800 })
 */
export function animate(
  targets: Targets,
  keyframes: Keyframes,
  options?: ElementAnimateOptions,
): Playback
export function animate(
  keyframes: readonly number[],
  target: ValueTarget<number>,
  options?: ValueAnimateOptions,
): ValueAnimation
export function animate(
  sequence: readonly SequenceItem[],
  options?: SequenceOptions,
): Sequence
export function animate(
  first: Targets | readonly number[] | readonly SequenceItem[],
  second?: Keyframes | ValueTarget<number> | SequenceOptions,
  options: ElementAnimateOptions | ValueAnimateOptions = {},
): Playback {
  if (isValueCall(first, second)) {
    return animateValue(first, second as ValueTarget<number>, options)
  }
  if (isSequence(first))
    return animateSequence(first, second as SequenceOptions)
  return animateElementTargets(
    first as Targets,
    second as Keyframes,
    options as ElementAnimateOptions,
  )
}

function animateElementTargets(
  targets: Targets,
  keyframes: Keyframes,
  options: ElementAnimateOptions,
): Playback {
  const list = listOf(targets) // first: in a worker it says elements are the page's
  if (targets instanceof Element) {
    return animateElement(targets, keyframes, options)
  }
  const delay = (i: number) => delayOf(options, i, list.length)
  const each = (el: Element, i: number) =>
    animateElement(el, keyframes, { ...options, delay: delay(i) })
  return new AnimationGroup(list.map(each))
}

/**
 * A value on theater's frame loop, at the speed that reaches `<html>` (in
 * a worker, the page's as `followMotion` heard it). Reduced motion leaves
 * it alone unless `reduce: 'jump'`.
 */
function animateValue(
  keyframes: readonly number[],
  target: ValueTarget<number>,
  options: ValueAnimateOptions,
): ValueAnimation {
  const speed = pageSpeed()
  const track = valueTrack(keyframes, options, speed)
  return startValue(track, writerOf(target), options, speed)
}
