import type { AnimateOptions } from '../../shared/theater/options'
import { animateElement, endsAtRest } from './element'
import { AnimationGroup } from './group'
import { reducedMotion } from '../motion/reduce'
import type { Playback } from './playback'

/** Where elements were: the "first" of FLIP. */
export interface Measured {
  readonly boxes: ReadonlyMap<Element, DOMRect>
}

/**
 * Takes the elements' boxes now, before a change made elsewhere (an omino
 * render, a bridge swap). Pass what it returns to `flip` after the change.
 *
 *   const before = measure(covers)
 *   await swap
 *   flip(before, { spring: { duration: 400 } })
 */
export function measure(elements: Iterable<Element>): Measured {
  return {
    boxes: new Map([...elements].map((el) => [el, el.getBoundingClientRect()])),
  }
}

/**
 * The offset and scale that put an element's box back where it was. The
 * scale grows from the element's `transform-origin` (`origin`, in px from
 * its box's corner), so the offset makes up for where that point is: a
 * box scaled from its corner keeps its corner in place.
 */
function inverseOf(
  first: DOMRect,
  last: DOMRect,
  origin: { x: number; y: number },
): Keyframe[] | null {
  const sx = last.width ? first.width / last.width : 1
  const sy = last.height ? first.height / last.height : 1
  const dx = first.x - last.x - origin.x * (1 - sx)
  const dy = first.y - last.y - origin.y * (1 - sy)
  if (dx === 0 && dy === 0 && sx === 1 && sy === 1) return null
  return [
    { translate: `${dx}px ${dy}px`, scale: `${sx} ${sy}` },
    { translate: '0 0', scale: '1 1' },
  ]
}

/**
 * Module-level on purpose: each element's FLIP in flight. A newer FLIP of
 * the same element replaces it: measured with the old one still running,
 * its "last" box would carry the old offset, and the old one's end would
 * write over the new one's.
 */
const inFlight = new WeakMap<Element, Playback>()

function land(el: Element): void {
  inFlight.get(el)?.cancel()
  inFlight.delete(el)
}

/**
 * Animates the measured elements from where they were to where they are
 * now (the "last, invert, play" of FLIP), on WAAPI with theater's
 * curve, speed and reduced motion. Elements that didn't move, or left
 * the page, are skipped.
 */
export function flip(before: Measured, options: AnimateOptions = {}): Playback {
  for (const el of before.boxes.keys()) land(el)
  if (reducedMotion() && options.reduce !== false) return new AnimationGroup([]) // it only moves, to where it already is
  const animations = [...before.boxes].flatMap(([el, first]) => {
    const keyframes = el.isConnected
      ? inverseOf(first, el.getBoundingClientRect(), originOf(el))
      : null
    return keyframes ? [flipOne(el, keyframes, options)] : []
  })
  return new AnimationGroup(animations)
}

/** Where an element's `transform-origin` is, in px from its box's corner (computed, so always px). */
function originOf(el: Element): { x: number; y: number } {
  const [x = 0, y = 0] = getComputedStyle(el)
    .transformOrigin.split(' ')
    .map(Number.parseFloat)
  return { x, y }
}

/**
 * Added on top of what is under it: a drag's inline
 * `translate` goes on moving during the FLIP, and at the end nothing is
 * written inline (it ends at no offset).
 */
function flipOne(
  el: Element,
  keyframes: Keyframe[],
  options: AnimateOptions,
): Playback {
  const animation = animateElement(el, keyframes, {
    ...options,
    composite: 'add',
  })
  endsAtRest(animation)
  inFlight.set(el, animation)
  return animation
}

/**
 * `measure`, your change, `flip` — in one call.
 *
 *   layout(covers, () => applyFilter(), { spring: { duration: 400 }, signal })
 */
export function layout(
  elements: Iterable<Element>,
  update: () => void,
  options: AnimateOptions = {},
): Playback {
  const before = measure(elements)
  update()
  return flip(before, options)
}

/** What omino's `<For move={…}>` calls: the rows' elements, and the reorder. */
export type MoveFn = (rows: Element[], update: () => void) => unknown

/**
 * A row mover for omino's `<For move={moves(options)}>`: FLIP with
 * theater's curve. omino calls it with the rows and the reorder; it never
 * imports theater.
 *
 *   <For each={games} key={(g) => g.id} move={moves({ spring: { duration: 400 } })}>
 */
export function moves(options: AnimateOptions = {}): MoveFn {
  return (rows, update) => layout(rows, update, options)
}
