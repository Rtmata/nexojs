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
      : direction.startIn(checkedShown(target), container)
  const offset =
    options.offset ??
    (typeof target === 'number' ? 0 : keptRoom(target, container, isVertical))
  const maxScroll = Math.max(
    direction.size(container) - direction.viewport(container),
    0,
  )
  // A scroller that runs backward (right to left, a reversed flex column) counts from 0 down to -maxScroll.
  const [min, max] = runsBackward(container, isVertical)
    ? [-maxScroll, 0]
    : [0, maxScroll]
  const to = Math.min(Math.max(at - offset, min), max)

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
    container.scrollTo(instantlyTo(v, isVertical))
    // Where the browser left it, not what was asked: it holds the scroll at the ends and on snap points itself.
    written = direction.scrolled(container)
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
function checkedShown(target: Element): Element {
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
  const containerStyle = getComputedStyle(container)
  const targetStyle = getComputedStyle(target)
  const px = (value: string) => Number.parseFloat(value) || 0 // `auto` is none
  // A scroll-padding in % stays one when computed: a share of the scroller's visible size.
  const viewport = new Direction(isVertical).viewport(container)
  const padding = (value: string) =>
    value.endsWith('%') ? (px(value) * viewport) / 100 : px(value)
  return isVertical
    ? padding(containerStyle.scrollPaddingTop) + px(targetStyle.scrollMarginTop)
    : padding(containerStyle.scrollPaddingLeft) +
        px(targetStyle.scrollMarginLeft)
}

/**
 * Whether the scroll along this axis counts down from 0: its scroll origin
 * is at the far end. Along the text's line (inline) that is text running
 * right to left, or bottom to top (a vertical writing mode in `rtl`, or
 * `sideways-lr` in `ltr`); across the lines (block), lines stacking right
 * to left (`vertical-rl`, `sideways-rl`). A reversed flex container turns
 * its main axis round once more (a chat log in `column-reverse`).
 */
function runsBackward(container: Element, isVertical: boolean): boolean {
  const { direction, writingMode, display, flexDirection } =
    getComputedStyle(container)
  const isRtl = direction === 'rtl'
  const isFlex = display.endsWith('flex') // flex, inline-flex
  const textRunsBackward = writingMode === 'sideways-lr' ? !isRtl : isRtl
  const linesStackBackward = writingMode.endsWith('-rl')
  const isRowReversed = isFlex && flexDirection === 'row-reverse'
  const isColumnReversed = isFlex && flexDirection === 'column-reverse'
  // A reversed row or column turns its axis round: backward unless it already was
  const inlineRunsBackward = textRunsBackward !== isRowReversed
  const blockRunsBackward = linesStackBackward !== isColumnReversed
  const linesAreVertical = writingMode !== 'horizontal-tb'
  return isVertical === linesAreVertical
    ? inlineRunsBackward
    : blockRunsBackward
}

/** `instant`: under `scroll-behavior: smooth` each frame's write would start the browser's own glide. */
function instantlyTo(
  position: number,
  isVertical: boolean,
): { top?: number; left?: number; behavior: ScrollBehavior } {
  const at = isVertical ? { top: position } : { left: position }
  return { ...at, behavior: 'instant' }
}
