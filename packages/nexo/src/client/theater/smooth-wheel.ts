import { frames } from './frame'
import { reducedMotion } from '../motion/reduce'
import { givesOverflowToPage, MOVED_PX, pageScroller } from './scroll'

export interface SmoothWheelOptions {
  /** Turns it off. Required: nothing else ever ends it. */
  signal: AbortSignal
  /** True for what the wheel should scroll natively, left to the browser with no smoothing (a modal, a map). */
  keepNative?: (node: Element) => boolean
  /** How long the glide takes to close most of the gap, in ms. `SMOOTHING_MS` (120) by default. */
  smoothing?: number
}

/** Close enough to stop gliding. */
const REST_PX = 0.5
/** How long the glide takes to close most of the gap, by default. */
const SMOOTHING_MS = 120
/** A wheel line, in px, as browsers count one. */
const LINE_PX = 16

/**
 * The page's wheel, smoothed (Lenis's model): only the vertical
 * wheel — touch, keys, scrollbars and anchors stay native, and so does
 * the page's own scroll (sticky, find-in-page); when one of them moves
 * the page, the glide lets go and starts again from there. Off unless
 * you turn it on; while the visitor asks for reduced motion the wheel
 * stays native (asked at each wheel: the preference can change with the
 * page open). Sideways wheels (shift too), wheels over a nested scroller,
 * with ctrl (a zoom), over what `keepNative` names, or with no room left
 * that way scroll natively.
 *
 *   smoothWheel({ signal, keepNative: (node) => node.closest('dialog') !== null })
 */
export function smoothWheel(options: SmoothWheelOptions): void {
  checkSmoothing(options.smoothing)
  new Glide(options)
}

/** A negative or NaN time would make the glide run away from its target. */
function checkSmoothing(smoothing?: number): void {
  if (smoothing === undefined || (Number.isFinite(smoothing) && smoothing >= 0))
    return
  throw new RangeError(
    `theater: smoothWheel: smoothing must be a time in ms, 0 or more (got ${smoothing})`,
  )
}

class Glide {
  readonly #options: SmoothWheelOptions

  #target = 0
  /** Where the glide is, with its fractions: the browser rounds `scrollTop`, and sub-pixel steps would be lost. */
  #current = 0
  #gliding: AbortController | null = null
  readonly #page = pageScroller()

  constructor(options: SmoothWheelOptions) {
    this.#options = options
    const listen = { signal: options.signal, passive: false }
    // The frame job ends with the signal too: nothing else to let go on abort.
    window.addEventListener('wheel', (e) => this.#wheel(e), listen)
  }

  #wheel(event: WheelEvent): void {
    if (this.#native(event)) return
    if (this.#movedOnItsOwn()) this.#rest()
    const target = this.#clamped(this.#from() + pixels(event))
    if (target === this.#page.scrollTop) return // no room that way: native (an outer frame may scroll)
    event.preventDefault()
    this.#target = target
    this.#glide()
  }

  /** Reduced motion, sideways, a zoom, a nested scroller, or what the page asked to keep native. */
  #native(event: WheelEvent): boolean {
    const target = event.target instanceof Element ? event.target : null
    if (reducedMotion() || event.ctrlKey || !target || !vertical(event))
      return true
    if (this.#options.keepNative?.(target)) return true
    return nestedScroller(target, this.#page)
  }

  /** Where a new wheel adds to: the glide's target, or the page as it is. */
  #from(): number {
    return this.#gliding ? this.#target : this.#page.scrollTop
  }

  #clamped(top: number): number {
    const room = this.#page.scrollHeight - this.#page.clientHeight
    return Math.min(Math.max(top, 0), room)
  }

  /** A scrollbar drag, a key, an anchor jump moved the page mid-glide: theirs wins. */
  #movedOnItsOwn(): boolean {
    if (!this.#gliding) return false
    return Math.abs(this.#page.scrollTop - this.#current) > MOVED_PX
  }

  #glide(): void {
    if (this.#gliding) return
    this.#current = this.#page.scrollTop
    this.#gliding = new AbortController()
    const step = ({ delta }: { delta: number }) => this.#step(delta)
    frames().every('update', step, {
      signal: AbortSignal.any([this.#options.signal, this.#gliding.signal]),
    })
  }

  /** Each frame closes part of the gap (an exponential glide, frame-rate independent). */
  #step(delta: number): void {
    if (this.#movedOnItsOwn()) return this.#rest()
    const gap = this.#target - this.#current
    const arrived = Math.abs(gap) <= REST_PX
    const smoothing = this.#options.smoothing ?? SMOOTHING_MS
    const share = 1 - Math.exp(-delta / smoothing)
    this.#current += arrived ? gap : gap * share
    // `instant`: a page with `scroll-behavior: smooth` would start its own glide on every write
    this.#page.scrollTo({ top: this.#current, behavior: 'instant' })
    if (arrived) this.#rest()
  }

  #rest(): void {
    this.#gliding?.abort()
    this.#gliding = null
  }
}

/** Mostly up or down, without shift (which turns the wheel sideways). */
function vertical(event: WheelEvent): boolean {
  return !event.shiftKey && Math.abs(event.deltaY) > Math.abs(event.deltaX)
}

/** The wheel's distance in px (lines and pages too). */
function pixels(event: WheelEvent): number {
  if (event.deltaMode === WheelEvent.DOM_DELTA_LINE)
    return event.deltaY * LINE_PX
  if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE)
    return event.deltaY * innerHeight
  return event.deltaY
}

/**
 * An ancestor below the page that scrolls vertically (whether or not it
 * has room left that way): it keeps the wheel. The body whose overflow
 * goes to the page's viewport (`overflow-x: hidden` makes its overflow-y
 * `auto`) doesn't scroll itself: the page does.
 */
function nestedScroller(el: Element, page: Element): boolean {
  for (let at: Element | null = el; at && at !== page; at = at.parentElement) {
    if (givesOverflowToPage(at)) continue
    const { overflowY } = getComputedStyle(at)
    if (/(auto|scroll)/.test(overflowY) && at.scrollHeight > at.clientHeight)
      return true
  }
  return false
}
