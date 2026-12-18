import {
  rangePoint,
  scrollProgress,
  viewProgress,
  type RangePoint,
} from '../../shared/theater/scroll-range'
import { linkToScroll, unlinkFromScroll } from './element'
import { frames } from './frame'
import { AnimationGroup } from './group'
import type { Playback } from './playback'
import { ValueAnimation } from './value'

/** Further than this from where a glide last put the page: something else scrolled it. */
export const MOVED_PX = 1

/** Which way the scroll goes: CSS's logical names, or plain x / y. */
export type ScrollAxis = 'block' | 'inline' | 'x' | 'y'

/**
 * What drives the animation, in the platform's own words: a
 * `ScrollTimeline` of `source`, or — with `subject` — a `ViewTimeline` of
 * that element crossing its scroller. A view follows its subject's nearest
 * scroller, so it takes no `source`; a range is a view's, so only it takes
 * `rangeStart` / `rangeEnd`.
 */
export type ScrollOptions = ScrollCommon & (ViewOf | ScrollOf)

interface ScrollCommon {
  /** `block` by default. */
  axis?: ScrollAxis
  /** Required: aborting unlinks it; elements stay as they are. */
  signal: AbortSignal
}

/** A view: `subject` crossing its nearest scroller. */
interface ViewOf {
  /** An element whose crossing of the scroller is the timeline. */
  subject: Element
  source?: never
  /** A view's range: `'entry 0%'`, `'cover 50%'`… `cover 0%` by default. */
  rangeStart?: string
  /** `cover 100%` by default. */
  rangeEnd?: string
}

/** A scroll timeline of `source`. */
interface ScrollOf {
  /** The scroller: the page's by default. */
  source?: Element
  subject?: never
  rangeStart?: never
  rangeEnd?: never
}

/** `block` and `y` scroll vertically here; writing modes are not read. */
export function vertical(axis: ScrollAxis = 'block'): boolean {
  return axis === 'block' || axis === 'y'
}

/**
 * The nearest scroll container above it, else the page's scroller: the
 * one a `ViewTimeline` picks, so the fallback follows the same box.
 */
function scrollerOf(el: Element): Element {
  for (let at = el.parentElement; at; at = at.parentElement)
    if (isScrollContainer(at)) return at
  return pageScroller()
}

/** The page's scroller: `<html>` where the browser names none. */
export function pageScroller(): Element {
  return document.scrollingElement ?? document.documentElement
}

/** Any overflow but `visible` / `clip` makes one, `hidden` too (CSS Overflow 3). */
function isScrollContainer(el: Element): boolean {
  if (el === document.documentElement || givesOverflowToPage(el)) return false
  const { overflowX, overflowY } = getComputedStyle(el)
  return /(auto|scroll|hidden)/.test(overflowX + overflowY)
}

/** `<body>`'s overflow goes to the page's viewport while `<html>` keeps its own visible. */
export function givesOverflowToPage(el: Element): boolean {
  if (el !== document.body) return false
  const { overflowX, overflowY } = getComputedStyle(document.documentElement)
  return overflowX === 'visible' && overflowY === 'visible'
}

/** One scroll direction's measures (pattern: strategy, vertical or horizontal). */
export class Direction {
  readonly #vertical: boolean

  constructor(vertical: boolean) {
    this.#vertical = vertical
  }

  scrolled(el: Element): number {
    return this.#vertical ? el.scrollTop : el.scrollLeft
  }

  size(el: Element): number {
    return this.#vertical ? el.scrollHeight : el.scrollWidth
  }

  viewport(el: Element): number {
    return this.#vertical ? el.clientHeight : el.clientWidth
  }

  /** Where a box starts and how long it is, along this direction. */
  span(box: DOMRect): [number, number] {
    return this.#vertical ? [box.top, box.height] : [box.left, box.width]
  }

  /** Where `el` starts in `scroller`'s content; the page's scroller counts from the page's top. */
  startIn(el: Element, scroller: Element): number {
    const [start] = this.span(el.getBoundingClientRect())
    const page = scroller === document.scrollingElement
    const origin = page ? 0 : this.span(scroller.getBoundingClientRect())[0]
    return start - origin + this.scrolled(scroller)
  }

  /**
   * Where `el`'s layout box starts in `scroller`'s content, and its size:
   * transforms left out, as a view timeline measures its subject — a layer
   * that a scroll moves by `translate` must not read its own move back.
   * From the offsets (offsetTop and each offset parent's border up to the
   * page), which neither transforms nor scrolling change. An SVG element
   * has no offsets: its box as drawn, transforms in.
   */
  layoutIn(el: Element, scroller: Element): [number, number] {
    if (!(el instanceof HTMLElement && scroller instanceof HTMLElement))
      return [
        this.startIn(el, scroller),
        this.span(el.getBoundingClientRect())[1],
      ]
    const size = this.#vertical ? el.offsetHeight : el.offsetWidth
    if (scroller === document.scrollingElement)
      return [this.#pageStart(el), size]
    const border = this.#vertical ? scroller.clientTop : scroller.clientLeft
    return [this.#pageStart(el) - this.#pageStart(scroller) - border, size]
  }

  /** Where `el`'s border box starts in the page, by its offsets: each offset parent's own offset and border added. */
  #pageStart(el: HTMLElement): number {
    let start = 0
    for (let at: HTMLElement | null = el; at;) {
      start += this.#vertical ? at.offsetTop : at.offsetLeft
      const parent = at.offsetParent as HTMLElement | null
      if (parent === document.body) return start + this.#bodyStart(parent)
      if (!parent) break
      start += this.#vertical ? parent.clientTop : parent.clientLeft
      at = parent
    }
    return start
  }

  /**
   * Where the body's children count from: the page itself, unless the body
   * is positioned, then its padding box. Its own offsets are always 0, so
   * where it is comes from its box.
   */
  #bodyStart(body: HTMLElement): number {
    if (getComputedStyle(body).position === 'static') return 0
    const [start] = this.span(body.getBoundingClientRect())
    const border = this.#vertical ? body.clientTop : body.clientLeft
    return start + this.scrolled(pageScroller()) + border
  }
}

/**
 * Reads the scroll's progress from the page's geometry: the fallback where
 * the browser has no scroll timelines, and how values follow it.
 */
class Gauge {
  readonly source: Element
  readonly #direction: Direction
  readonly #from: RangePoint
  readonly #to: RangePoint
  readonly #subject?: Element

  constructor(options: ScrollOptions) {
    const { subject } = options
    this.#subject = subject
    this.source = subject
      ? scrollerOf(subject)
      : (options.source ?? pageScroller())
    this.#direction = new Direction(vertical(options.axis))
    this.#from = rangePoint(options.rangeStart ?? 'cover 0%')
    this.#to = rangePoint(options.rangeEnd ?? 'cover 100%')
  }

  /** 0 to 1: how far through the timeline the scroll is now. */
  progress(): number {
    const direction = this.#direction
    const source = this.source
    const [scrolled, viewport] = [
      direction.scrolled(source),
      direction.viewport(source),
    ]
    if (!this.#subject)
      return scrollProgress(scrolled, direction.size(source), viewport)
    const view = { ...this.#subjectOf(this.#subject), viewport }
    return viewProgress(scrolled, view, this.#from, this.#to)
  }

  /** The subject's start in the scroller's content, and its size, as laid out (its own transforms left out). */
  #subjectOf(subject: Element) {
    const [start, size] = this.#direction.layoutIn(subject, this.source)
    return { subjectStart: start, subjectSize: size }
  }
}

/** Where the browser can, the timeline is its own (off the main thread). */
function nativeTimeline(options: ScrollOptions): AnimationTimeline | null {
  if (typeof ScrollTimeline === 'undefined') return null
  const axis = options.axis ?? 'block'
  if (options.subject)
    return new ViewTimeline({ subject: options.subject, axis })
  return new ScrollTimeline({
    source: options.source ?? document.scrollingElement,
    axis,
  })
}

/** A range needs `Animation.rangeStart`, which not every browser with timelines has. */
function rangesFit(options: ScrollOptions): boolean {
  const ranged =
    options.rangeStart !== undefined || options.rangeEnd !== undefined
  return !ranged || 'rangeStart' in Animation.prototype
}

/** Hands an element animation to the browser's timeline; false where it can't. */
function linkNative(animation: Animation, options: ScrollOptions): boolean {
  const timeline = rangesFit(options) ? nativeTimeline(options) : null
  if (!timeline) return false
  animation.timeline = timeline
  const ranged = animation as Animation & {
    rangeStart?: string
    rangeEnd?: string
  }
  if (options.rangeStart) ranged.rangeStart = options.rangeStart
  if (options.rangeEnd) ranged.rangeEnd = options.rangeEnd
  return true
}

/** A group's members, or the one animation. */
function membersOf(target: Playback): readonly Playback[] {
  return target instanceof AnimationGroup ? target.members : [target]
}

/** Where a member ends: an element's animation, or a value's. Anything else runs on time, not on a position. */
function endOf(member: Playback): number {
  checkScrollable(member)
  if (member instanceof ValueAnimation) return member.end
  return Number(member.effect?.getComputedTiming().endTime ?? 0)
}

/** Throws unless `member` is a value or an element animation: what a scroll can drive. */
function checkScrollable(
  member: Playback,
): asserts member is ValueAnimation | Animation {
  if (member instanceof ValueAnimation || member instanceof Animation) return
  throw new TypeError(
    "theater: scroll: a sequence's functions (and animateElements' calls) run on time, not on a scroll position; link the parts without them, and run a function from scroll((p) => …)",
  )
}

/** Pauses the member and returns how to move it to a progress of its whole length. */
function pausedSeeker(member: Playback): (progress: number) => void {
  const end = endOf(member)
  member.pause()
  return (progress) => {
    member.currentTime = progress * end
  }
}

/** The members the browser can't drive, as functions of progress. */
function seekersOf(
  target: Playback,
  options: ScrollOptions,
): ((p: number) => void)[] {
  const members = membersOf(target)
  members.forEach(checkScrollable) // all checked before any is linked
  for (const member of members)
    if (member instanceof Animation) linkToScroll(member)
  const left = members.filter(
    (m) => !(m instanceof Animation && linkNative(m, options)),
  )
  return left.map(pausedSeeker)
}

/** Follows the scroll: reads it in a frame's read phase, writes in render. */
class ScrollFollower {
  readonly #seekers: ((p: number) => void)[]
  readonly #gauge: Gauge
  readonly #signal: AbortSignal

  constructor(
    seekers: ((p: number) => void)[],
    gauge: Gauge,
    signal: AbortSignal,
  ) {
    this.#seekers = seekers
    this.#gauge = gauge
    this.#signal = signal
  }

  listen(): void {
    const update = () => this.#update()
    const page = this.#gauge.source === document.scrollingElement
    const listen = { passive: true, signal: this.#signal }
    const source = page ? window : this.#gauge.source
    source.addEventListener('scroll', update, listen)
    window.addEventListener('resize', update, listen)
    update()
  }

  #update(): void {
    frames().next('read', () => {
      const progress = this.#gauge.progress()
      frames().next('render', () => this.#seek(progress))
    })
  }

  /** A frame already asked for when the signal aborts must not bring back what was let go. */
  #seek(progress: number): void {
    if (this.#signal.aborted) return
    for (const seek of this.#seekers) seek(progress)
  }
}

/** On abort (or already aborted), element members are unlinked and kept where they are. */
function unlinkOnAbort(target: Playback, signal: AbortSignal): void {
  const members = membersOf(target)
  const unlink = () =>
    members.forEach((m) => m instanceof Animation && unlinkFromScroll(m))
  if (signal.aborted) return unlink()
  signal.addEventListener('abort', unlink, { once: true })
}

/**
 * Links an animation (or a function of progress) to a scroll: the
 * scroll position drives its time. Element animations go to the
 * browser's `ScrollTimeline` / `ViewTimeline` where there is one; values,
 * functions and browsers without timelines follow a listener doing the
 * same. For CSS-only pages, use `animation-timeline` inside
 * `@supports (animation-timeline: view())`.
 *
 *   scroll(animate(cover, { rotate: ['-8deg', '8deg'] }), { subject: cover, signal })
 *   scroll((p) => bar.style.setProperty('--read', String(p)), { signal })
 */
export function scroll(
  target: Playback | ((progress: number) => void),
  options: ScrollOptions,
): void {
  checkTimeline(options)
  if (typeof target === 'function') return followScroll([target], options)
  const seekers = seekersOf(target, options)
  unlinkOnAbort(target, options.signal)
  if (seekers.length > 0) followScroll(seekers, options)
}

/**
 * A view's scroller is its subject's nearest (the browser's `ViewTimeline`
 * takes no other), so a `source` beside a `subject` would be followed only
 * where there are no timelines; a range given to a scroll timeline would be
 * used only where there are: the same code moving differently by browser.
 * Both refused: the type refuses them in TypeScript, this for a call from
 * JavaScript.
 */
function checkTimeline(options: ScrollOptions): void {
  if (options.subject && options.source)
    throw new TypeError(
      "theater: scroll: a view follows its subject's nearest scroller, so subject and source can't go together; give the subject only, or a source without a subject",
    )
  const ranged =
    options.rangeStart !== undefined || options.rangeEnd !== undefined
  if (!options.subject && ranged)
    throw new TypeError(
      "theater: scroll: rangeStart and rangeEnd are a view's; give a subject, or leave the range out",
    )
}

/** The scroll read on the page's frames and handed to `seekers`. */
function followScroll(
  seekers: ((p: number) => void)[],
  options: ScrollOptions,
): void {
  new ScrollFollower(seekers, new Gauge(options), options.signal).listen()
}
