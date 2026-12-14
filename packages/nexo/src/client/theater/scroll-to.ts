import type { AnimateOptions } from '../../shared/theater/options'
import { animate } from './animate'
import type { Playback } from './playback'
import {
  Direction,
  MOVED_PX,
  pageScroller,
  vertical,
  type ScrollAxis,
} from './scroll'

export interface ScrollToOptions extends AnimateOptions {
  /** The scroller. The page's by default. */
  container?: Element
  /** `block` (vertical) by default. */
  axis?: ScrollAxis
  /**
   * Px left before the target (a sticky header's height). By default, for
   * an element, what the page already keeps there for anchors and
   * `scrollIntoView`: the container's `scroll-padding` plus the target's
   * `scroll-margin`.
   */
  offset?: number
}

/**
 * Scrolls to an element or a position with theater's curve: a
 * value on the frame loop, stopped by its signal, and let go when the
 * visitor scrolls during it (theirs wins). It ends where the scroller can
 * go: a target past the end glides to the end. Under reduced motion it
 * jumps there at once (`reduce: 'jump'`: it moves the whole page). Note
 * that importing it shadows `window.scrollTo` in your file.
 *
 *   scrollTo(nesRoom, { spring: { duration: 600 }, signal })
 */
export function scrollTo(
  target: Element | number,
  options: ScrollToOptions = {},
): Playback {
  const container = options.container ?? pageScroller()
  const isVertical = vertical(options.axis)
  const direction = new Direction(isVertical)
  const from = direction.scrolled(container)
  const at =
    typeof target === 'number'
      ? checkedPosition(target)
      : direction.startIn(shown(target), container)
  const offset =
    options.offset ??
    (typeof target === 'number' ? 0 : keptRoom(target, container, isVertical))
  const room = direction.size(container) - direction.viewport(container)
  const to = Math.min(Math.max(at - offset, 0), Math.max(room, 0))

  // The visitor scrolling during it (wheel, keys, a finger) lets it go where they put it.
  const letGo = new AbortController()
  const signal = options.signal
    ? AbortSignal.any([options.signal, letGo.signal])
    : letGo.signal
  let written = from
  const write = (v: number) => {
    if (Math.abs(direction.scrolled(container) - written) > MOVED_PX) {
      letGo.abort()
      return
    }
    written = v
    container.scrollTo(instantlyTo(v, isVertical))
  }
  return animate([from, to], write, { ...options, signal, reduce: 'jump' })
}

function checkedPosition(position: number): number {
  if (Number.isFinite(position)) return position
  throw new RangeError(
    `theater: scrollTo takes a finite position in px, got ${position}`,
  )
}

/** A target with no box would read as the top of the page: refused, saying why. */
function shown(target: Element): Element {
  if (target.isConnected && target.getClientRects().length > 0) return target
  throw new TypeError(
    'theater: scrollTo: the element has no box (display: none, or not in the page); scroll to something shown',
  )
}

/** The room the page keeps before an element it scrolls to: the container's scroll-padding and the target's scroll-margin. */
function keptRoom(
  target: Element,
  container: Element,
  isVertical: boolean,
): number {
  const padding = getComputedStyle(container)
  const margin = getComputedStyle(target)
  const px = (value: string) => Number.parseFloat(value) || 0 // `auto` is none
  return isVertical
    ? px(padding.scrollPaddingTop) + px(margin.scrollMarginTop)
    : px(padding.scrollPaddingLeft) + px(margin.scrollMarginLeft)
}

/** `instant`: under `scroll-behavior: smooth` each frame's write would start the browser's own glide. */
function instantlyTo(
  position: number,
  isVertical: boolean,
): { top?: number; left?: number; behavior: ScrollBehavior } {
  const at = isVertical ? { top: position } : { left: position }
  return { ...at, behavior: 'instant' }
}
