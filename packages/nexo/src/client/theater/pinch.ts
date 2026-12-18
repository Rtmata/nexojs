import type { AnimateOptions } from '../../shared/theater/options'
import type { SpringOptions } from '../../shared/theater/spring'
import { recentOf, velocityOf, type Sample } from '../motion/velocity'
import { animate } from './animate'
import { borrowTouchAction, elasticOf, GestureMotion } from './gesture'
import type { Playback } from './playback'

export interface PinchOptions {
  /** How far it zooms: `SCALE_LIMITS` (1 to 4) by default. */
  scale?: { min?: number; max?: number }
  /** Two fingers turn it too. */
  rotate?: boolean
  /** Two fingers move it too (then the page doesn't scroll on it: `touch-action: none`). */
  pan?: boolean
  /** Past a limit it follows at this share: 0.35 by default. */
  elastic?: number
  /** The spring back inside the limits on release. */
  release?: { spring?: SpringOptions }
  /** Required: its listeners live until it aborts. */
  signal: AbortSignal
}

/** A pinchable element's zoom, and a way to zoom it without two fingers (buttons). */
export interface Pinchable {
  readonly scale: number
  set(scale: number, options?: AnimateOptions): Playback
}

/** The zoom's spring: a `set` given no options, and the release back inside the limits (a perceptual one fills in from it). */
const SPRING = { duration: 300, bounce: 0.3 }
/** How far it zooms when the options say nothing. */
const SCALE_LIMITS = { min: 1, max: 4 }
/** Chrome and Firefox send a trackpad pinch as a ctrl + wheel: this much zoom per wheel unit. */
const WHEEL_ZOOM = 0.01

type Point = { x: number; y: number }

/** Safari's gesture events, which the DOM's types don't list: `scale` relative to the gesture's start. */
type GestureEvent = Event & { scale: number }

/** The events pinch listens to, by name: the DOM's, and Safari's gesture events. */
interface PinchEvents extends HTMLElementEventMap {
  gesturestart: GestureEvent
  gesturechange: GestureEvent
  gestureend: GestureEvent
}

type Listen = <K extends keyof PinchEvents>(
  target: HTMLElement | Document,
  name: K,
  run: (e: PinchEvents[K]) => void,
  passive?: boolean,
) => void

/** The two fingers: how far apart, at what angle, around which point. */
function spanOf(a: Point, b: Point) {
  return {
    distance: Math.hypot(b.x - a.x, b.y - a.y),
    angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
    middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
  }
}

type Span = ReturnType<typeof spanOf>

/**
 * What drives a pinch. iOS Safari sends both two touch pointers and its
 * gesture events for one pinch: one source at a time, or each would
 * overwrite the other's start (the gesture's has no real span).
 */
type Source = 'pointers' | 'gesture'

/** Where a pinch began, and what drives it. */
interface Start {
  by: Source
  span: Span
  scale: number
  rotation: number
  offset: Point
}

/** Safari's gesture events give their own `scale`: a span of 1 leaves it as it is. */
const GESTURE_SPAN = spanOf({ x: 0, y: 0 }, { x: 1, y: 0 })

/**
 * Zooms (and turns, and moves) an element with two fingers or a trackpad:
 * scale, rotation and offset follow the fingers' distance, angle
 * and middle point; past its limits the zoom stretches, and on release a
 * spring brings it back, at the speed it had (the velocity drag measures). Give it
 * zoom buttons too: `set` animates the zoom.
 *
 *   const zoom = pinch(screen, { scale: { min: 1, max: 4 }, pan: true, signal })
 *   plus.onclick = () => zoom.set(zoom.scale * 1.5)
 */
export function pinch(el: HTMLElement, options: PinchOptions): Pinchable {
  return new Pinch(el, options)
}

class Pinch implements Pinchable {
  scale: number
  private rotation: number
  private offset: Point
  private readonly pointers = new Map<number, Point>()
  private start: Start | null = null
  private samples: Sample[] = []
  private readonly motion: GestureMotion
  private readonly elastic: number

  constructor(
    private readonly el: HTMLElement,
    private readonly options: PinchOptions,
  ) {
    checkScale(options.scale)
    this.elastic = elasticOf(options.elastic, 'pinch')
    this.motion = new GestureMotion(options.signal)
    // it starts from what the element shows: its own scale, rotation and offset where pinch moves them
    const shown = getComputedStyle(el)
    this.scale = Number.parseFloat(shown.scale) || 1 // `none` is 1
    const degrees = Number.parseFloat(shown.rotate) // NaN for `none`
    this.rotation = options.rotate && Number.isFinite(degrees) ? degrees : 0
    this.offset = options.pan
      ? offsetShown(el, shown.translate)
      : { x: 0, y: 0 }
    borrowTouchAction(el, options.pan ? 'none' : 'pan-x pan-y', options.signal)
    this.listen(options.signal)
  }

  set(scale: number, options: AnimateOptions = { spring: SPRING }): Playback {
    if (!Number.isFinite(scale))
      throw new RangeError(
        `theater: pinch's set takes a finite scale, got ${scale}`,
      )
    this.motion.restart()
    const signal = this.motion.signal(options.signal)
    const write = (v: number) => {
      this.scale = v
      this.write()
    }
    return animate([this.scale, this.limited(scale)], write, {
      ...options,
      signal,
      reduce: 'jump',
    })
  }

  private listen(signal: AbortSignal): void {
    const on: Listen = (target, name, run, passive = true) =>
      target.addEventListener(name, run as EventListener, { signal, passive })
    on(this.el, 'pointerdown', (e) => this.down(e))
    on(document, 'pointermove', (e) => this.moved(e))
    on(document, 'pointerup', (e) => this.up(e))
    on(document, 'pointercancel', (e) => this.up(e))
    // A finger whose `pointerup` never reached the document (stopped on the
    // way) would stay in the set: the end of its implicit capture says so too.
    on(this.el, 'lostpointercapture', (e) => this.up(e))
    this.listenTrackpad(on)
  }

  /** Trackpads: Chrome / Firefox as ctrl + wheel, Safari (and iOS) with its gesture events (not passive: they zoom the page otherwise). */
  private listenTrackpad(on: Listen): void {
    on(this.el, 'wheel', (e) => this.wheel(e), false)
    on(this.el, 'gesturestart', (e) => this.gestureStart(e), false)
    on(this.el, 'gesturechange', (e) => this.gestureChange(e), false)
    on(this.el, 'gestureend', (e) => this.gestureEnd(e), false)
  }

  /** The first two fingers pinch; a third is left out, so it can't break the pair. */
  private down(event: PointerEvent): void {
    if (this.pointers.size === 2) return
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (this.pointers.size === 2) this.begin('pointers', this.span())
  }

  /** A new pinch stops the release spring. Two fingers win over a gesture already running: their span is real. */
  private begin(by: Source, span: Span): void {
    this.motion.restart()
    this.start = {
      by,
      span,
      scale: this.scale,
      rotation: this.rotation,
      offset: { ...this.offset },
    }
    this.samples = []
  }

  private span(): Span {
    const [a, b] = [...this.pointers.values()] as [Point, Point]
    return spanOf(a, b)
  }

  private moved(event: PointerEvent): void {
    if (!this.pointers.has(event.pointerId)) return
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (this.start?.by === 'pointers') this.follow(this.start, event.timeStamp)
  }

  /**
   * Scale by the distance, turn by the angle, move by the middle — from
   * where the pinch began. Two fingers that came down on one point have no
   * distance to scale by: the pinch begins again once they part.
   */
  private follow(start: Start, time: number): void {
    const now = this.span()
    if (start.span.distance === 0) return this.begin('pointers', now)
    const zoom = now.distance / start.span.distance
    this.scale = this.stretched(start.scale * zoom)
    this.turnAndMove(start, now)
    // the scale rides on x: velocityOf measures one axis of pointer samples
    const sample = { t: time, x: this.scale, y: 0 }
    this.samples = recentOf([...this.samples, sample])
    this.write()
  }

  private turnAndMove(start: Start, now: Span): void {
    const { rotate, pan } = this.options
    if (rotate) this.rotation = start.rotation + now.angle - start.span.angle
    if (pan) this.offset = moved(start.offset, start.span.middle, now.middle)
  }

  private up(event: PointerEvent): void {
    const pinching = this.start?.by === 'pointers'
    if (!this.pointers.delete(event.pointerId) || !pinching) return
    this.start = null
    this.release(velocityOf(this.samples, 'x'))
  }

  /** Back inside the limits with a spring, starting at the zoom's speed. */
  private release(velocity: number): void {
    const target = this.limited(this.scale)
    const span = target - this.scale
    if (span === 0) return
    // SPRING fills in a perceptual spring; a physical one comes whole (with SPRING's duration it would be both forms)
    const own: SpringOptions = this.options.release?.spring ?? {}
    const base: SpringOptions =
      own.stiffness !== undefined ? own : { ...SPRING, ...own }
    const spring = { ...base, velocity: velocity / span }
    this.set(target, { spring })
  }

  /** A trackpad pinch in Chrome and Firefox: a wheel with ctrl held. Kept inside the limits; like a new pinch, it stops the release spring. */
  private wheel(event: WheelEvent): void {
    if (!event.ctrlKey) return
    event.preventDefault()
    this.motion.restart()
    this.scale = this.limited(this.scale * Math.exp(-event.deltaY * WHEEL_ZOOM))
    this.write()
  }

  /**
   * Safari's pinch: its own gesture events, `scale` relative to the start —
   * a trackpad's only source; on iOS, used only while two pointers aren't
   * already pinching. Prevented either way: they zoom the page otherwise.
   */
  private gestureStart(event: GestureEvent): void {
    event.preventDefault()
    if (this.start?.by !== 'pointers') this.begin('gesture', GESTURE_SPAN)
  }

  private gestureChange(event: GestureEvent): void {
    event.preventDefault()
    if (this.start?.by !== 'gesture') return
    this.scale = this.limited(this.start.scale * event.scale)
    this.write()
  }

  private gestureEnd(event: GestureEvent): void {
    event.preventDefault()
    if (this.start?.by === 'gesture') this.start = null
  }

  private limited(scale: number): number {
    const { min = SCALE_LIMITS.min, max = SCALE_LIMITS.max } =
      this.options.scale ?? {}
    return Math.min(Math.max(scale, min), max)
  }

  /** Past a limit, only part of the way (`elastic`). */
  private stretched(scale: number): number {
    const limit = this.limited(scale)
    return limit + (scale - limit) * this.elastic
  }

  /** Only what it moves: the scale always, rotate and translate when asked (else they stay the page's, or a drag's). */
  private write(): void {
    const style = this.el.style
    style.scale = String(this.scale)
    if (this.options.rotate) style.rotate = `${this.rotation}deg`
    if (this.options.pan)
      style.translate = `${this.offset.x}px ${this.offset.y}px`
  }
}

/**
 * The element's `translate` in px. The computed value keeps a `%`, which
 * is of the element's own box; `none` is no offset. Anything else (a
 * `calc()`) can't be read without layout: it comes from the page's CSS,
 * so it is reported and pinch starts from no offset.
 */
function offsetShown(el: HTMLElement, translate: string): Point {
  const px = (part: string, size: number) => {
    const isPercent = part.endsWith('%')
    const value = Number(part.slice(0, isPercent ? -1 : -2))
    const isRead = Number.isFinite(value) && (isPercent || part.endsWith('px'))
    if (!isRead) return NaN
    return isPercent ? (value * size) / 100 : value
  }
  if (translate === 'none') return { x: 0, y: 0 }
  const [x = '0px', y = '0px'] = translate.split(' ')
  const offset = { x: px(x, el.offsetWidth), y: px(y, el.offsetHeight) }
  if (Number.isFinite(offset.x) && Number.isFinite(offset.y)) return offset
  reportError(
    new TypeError(
      `theater: pinch with pan starts from the element's translate, in px or %; got ${translate}, so it starts from no offset`,
    ),
  )
  return { x: 0, y: 0 }
}

/** `offset` plus how far the middle point went. */
function moved(offset: Point, from: Point, to: Point): Point {
  return { x: offset.x + to.x - from.x, y: offset.y + to.y - from.y }
}

/** A minimum above the maximum would lock the zoom in silence: said at once, as drag's bounds. */
function checkScale(scale: PinchOptions['scale'] = {}): void {
  const { min = SCALE_LIMITS.min, max = SCALE_LIMITS.max } = scale
  if (min <= max) return
  throw new RangeError(
    `theater: pinch's scale needs numbers with min ≤ max, got ${min} and ${max}`,
  )
}
