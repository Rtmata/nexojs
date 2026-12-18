import type { InertiaOptions } from '../../shared/theater/inertia'
import type {
  AnimateOptions,
  ValueAnimateOptions,
} from '../../shared/theater/options'
import type { SpringOptions } from '../../shared/theater/spring'
import { animate } from './animate'
import { borrowTouchAction, elasticOf, GestureMotion } from './gesture'
import { AnimationGroup } from './group'
import type { Playback } from './playback'
import { PointerTrack, type TrackEvents } from '../motion/pointer'

export interface Bounds {
  min?: number
  max?: number
}

export interface DragOptions {
  /** `both` by default. The other way keeps scrolling (`touch-action`). */
  axis?: 'x' | 'y' | 'both'
  /** Where it may go, in px from where it started: for every axis, or per axis. */
  bounds?:
    | (Bounds & { x?: never; y?: never })
    | { x?: Bounds; y?: Bounds; min?: never; max?: never }
  /** Past a bound it follows at this share of the pointer: 0 stops, 1 is free. 0.35 by default (Motion's). */
  elastic?: number
  /** After release: inertia (the default), or a spring back inside the bounds. */
  release?:
    | { inertia?: Omit<InertiaOptions, 'velocity' | 'bounds'>; spring?: never }
    | { spring: SpringOptions; inertia?: never }
  /** Required: its listeners live until it aborts. */
  signal: AbortSignal
}

/** A dragged element's place, and a way to move it without dragging (WCAG 2.5.7). */
export interface Draggable {
  readonly x: number
  readonly y: number
  set(to: { x?: number; y?: number }, options?: AnimateOptions): Playback
}

/** A press that hardly moves is a tap, not a drag (Android's touch slop, 8 dp). */
const SLOP = 8
/** The spring a `set` moves with when given no options. */
const SET_SPRING = { duration: 400 }
/** The way that keeps scrolling, per axis; its keys are the axes `drag` takes. */
const TOUCH_ACTION = { x: 'pan-y', y: 'pan-x', both: 'none' } as const

/** One axis of a drag: where it is, and its bounds. */
class Axis {
  readonly #elastic: number

  value = 0

  constructor(
    readonly name: 'x' | 'y',
    readonly bounds: Bounds,
    elastic: number,
  ) {
    this.#elastic = elastic
    checkBounds(name, bounds)
  }

  /** Past a bound, the pointer pulls it only part of the way (`elastic`). */
  stretched(raw: number): number {
    const { min = -Infinity, max = Infinity } = this.bounds
    if (raw < min) return min - (min - raw) * this.#elastic
    if (raw > max) return max + (raw - max) * this.#elastic
    return raw
  }

  /** Its value, inside the bounds. */
  limited(): number {
    const { min = -Infinity, max = Infinity } = this.bounds
    return Math.min(Math.max(this.value, min), max)
  }
}

function axisOf(options: DragOptions): 'x' | 'y' | 'both' {
  const axis = options.axis ?? 'both'
  if (Object.hasOwn(TOUCH_ACTION, axis)) return axis
  throw new RangeError(
    `theater: drag's axis is 'x', 'y' or 'both', got ${String(axis)}`,
  )
}

/** Unset sides are open; NaN fails the comparison too. */
function checkBounds(name: 'x' | 'y', bounds: Bounds): void {
  const { min = -Infinity, max = Infinity } = bounds
  if (min <= max) return
  throw new RangeError(
    `theater: drag's bounds on ${name} need numbers with min ≤ max, got ${min} and ${max}`,
  )
}

function boundsFor(
  name: 'x' | 'y',
  bounds: DragOptions['bounds'] = {},
): Bounds {
  const perAxis = 'x' in bounds || 'y' in bounds
  return perAxis
    ? ((bounds as { x?: Bounds; y?: Bounds })[name] ?? {})
    : (bounds as Bounds)
}

/**
 * Drags an element with the pointer: it follows through `translate`,
 * stretching past its bounds, and on release keeps the pointer's real
 * speed — inertia with its edge spring and snap — or springs back
 * inside. A press that hardly moves stays a click. Give the same moves a
 * button too (WCAG 2.5.7): `set` animates it there.
 *
 *   const shelfDrag = drag(shelf, { axis: 'x', bounds: { min: -4000, max: 0 },
 *     release: { inertia: { snap: (x) => Math.round(x / 220) * 220 } }, signal })
 *   next.onclick = () => shelfDrag.set({ x: shelfDrag.x - 220 })
 */
export function drag(el: HTMLElement, options: DragOptions): Draggable {
  return new Drag(el, options)
}

class Drag implements Draggable, TrackEvents {
  readonly #el: HTMLElement
  readonly #options: DragOptions

  readonly #axes: Axis[]
  #start = { x: 0, y: 0 }
  #tracking = false
  /** Past the slop: a drag, not a click. */
  #dragging = false
  /** The element's own inline user-select, taken on the press and given back when it ends (drag or click). */
  #ownSelect = { standard: '', webkit: '' }
  /** What runs on `motion` (a release, a `set`), one per axis, while it may still run. */
  #moving: Playback[] = []
  /** The press stopped a motion partway: its release still lands on a snap point. */
  #stoppedMotion = false
  readonly #motion: GestureMotion

  constructor(el: HTMLElement, options: DragOptions) {
    this.#el = el
    this.#options = options
    const axis = axisOf(options)
    const names = axis === 'both' ? (['x', 'y'] as const) : [axis]
    const elastic = elasticOf(options.elastic, 'drag')
    this.#axes = names.map(
      (n) => new Axis(n, boundsFor(n, options.bounds), elastic),
    )
    this.#motion = new GestureMotion(options.signal)
    borrowTouchAction(el, TOUCH_ACTION[axis], options.signal)
    this.#listen(options.signal)
  }

  /** An abort mid-drag takes the track's listeners too: no `end` will come to stop it. */
  #listen(signal: AbortSignal): void {
    this.#el.addEventListener('pointerdown', (e) => this.#down(e), { signal })
    signal.addEventListener('abort', () => this.#stopTracking(), {
      once: true,
    })
  }

  get x(): number {
    return this.#axes.find((a) => a.name === 'x')?.value ?? 0
  }

  get y(): number {
    return this.#axes.find((a) => a.name === 'y')?.value ?? 0
  }

  set(
    to: { x?: number; y?: number },
    options: AnimateOptions = { spring: SET_SPRING },
  ): Playback {
    this.#checkTarget(to)
    this.#motion.restart()
    const signal = this.#motion.signal(options.signal)
    const movingAxes = this.#axes.filter((axis) => to[axis.name] !== undefined)
    const run = (axis: Axis) =>
      this.#run(axis, [axis.value, to[axis.name]!], { ...options, signal })
    return new AnimationGroup(movingAxes.map(run))
  }

  /** `{ left: 10 }`, or `y` on an `x` drag, would otherwise do nothing, silently. */
  #checkTarget(to: Record<string, unknown>): void {
    const names = this.#axes.map((axis) => axis.name as string)
    for (const [key, value] of Object.entries(to)) {
      if (names.includes(key)) checkPlace(key, value)
      else
        throw new TypeError(
          `theater: this drag's set takes ${names.join(' and ')}, got ${key}`,
        )
    }
  }

  /**
   * The text under the pointer is not selected while it is pressed —
   * `-webkit-user-select` too, which Safari needs: a mouse starts selecting
   * on the press, and Firefox keeps what was selected before the slop.
   */
  #down(event: PointerEvent): void {
    if (event.button !== 0 || this.#tracking) return
    this.#stoppedMotion = this.#moving.some((m) => m.playState === 'running')
    this.#moving = []
    this.#motion.restart()
    this.#tracking = true
    this.#start = { x: this.x, y: this.y }
    const style = this.#el.style
    this.#ownSelect = {
      standard: style.userSelect,
      webkit: style.webkitUserSelect,
    }
    style.webkitUserSelect = style.userSelect = 'none'
    new PointerTrack(event, this, this.#options.signal)
  }

  /** Nothing moves until the pointer passes the slop: a press that trembles stays a click. */
  move(track: PointerTrack): void {
    if (!this.#dragging && Math.hypot(track.offset.x, track.offset.y) < SLOP)
      return
    if (!this.#dragging) this.#startDragging()
    for (const axis of this.#axes)
      axis.value = axis.stretched(
        this.#start[axis.name] + track.offset[axis.name],
      )
    this.#write()
  }

  /** Marked once it is a drag: a plain click never shows it, not even for a frame. */
  #startDragging(): void {
    this.#dragging = true
    this.#el.setAttribute('data-dragging', '')
  }

  end(track: PointerTrack, released: boolean): void {
    const dragged = this.#dragging
    this.#stopTracking()
    if (dragged) swallowClick(this.#el)
    // a click flings nothing; it only brings back inside the bounds what is past them, or onto a snap point a motion it stopped (a fling, a set)
    const outside = this.#axes.some((axis) => axis.value !== axis.limited())
    const snaps = this.#options.release?.inertia?.snap !== undefined
    if (!dragged && !outside && !(snaps && this.#stoppedMotion)) return
    this.#motion.restart()
    const signal = this.#motion.signal()
    const flung = dragged && released
    for (const axis of this.#axes)
      this.#release(axis, flung ? track.velocity[axis.name] : 0, signal)
  }

  /** Inertia from the pointer's speed, or a spring back inside the bounds. */
  #release(axis: Axis, velocity: number, signal: AbortSignal): void {
    const { inertia, spring } = this.#options.release ?? {}
    if (spring)
      return void this.#run(axis, [axis.value, axis.limited()], {
        spring,
        signal,
      })
    const fling = { ...inertia, velocity, bounds: axis.bounds }
    this.#run(axis, [axis.value], { inertia: fling, signal })
  }

  /** A value animation of one axis; under reduced motion it jumps (it moves the element). */
  #run(
    axis: Axis,
    keyframes: number[],
    options: ValueAnimateOptions,
  ): Playback {
    const write = (v: number) => {
      axis.value = v
      this.#write()
    }
    const playback = animate(keyframes, write, { ...options, reduce: 'jump' })
    this.#moving = [
      ...this.#moving.filter((m) => m.playState === 'running'),
      playback,
    ]
    return playback
  }

  #stopTracking(): void {
    if (!this.#tracking) return
    this.#tracking = false
    this.#el.style.userSelect = this.#ownSelect.standard
    this.#el.style.webkitUserSelect = this.#ownSelect.webkit
    if (!this.#dragging) return
    this.#dragging = false
    this.#el.removeAttribute('data-dragging')
  }

  #write(): void {
    this.#el.style.translate = `${this.x}px ${this.y}px`
  }
}

function checkPlace(name: string, value: unknown): void {
  if (value === undefined || Number.isFinite(value)) return
  throw new RangeError(
    `theater: drag's set takes ${name} in px (a finite number), got ${String(value)}`,
  )
}

/** After a real drag, the click it ends with is not a click on what was under it. */
function swallowClick(el: HTMLElement): void {
  const swallow = (event: Event) => {
    event.preventDefault()
    event.stopPropagation()
  }
  el.addEventListener('click', swallow, { capture: true, once: true })
  setTimeout(
    () => el.removeEventListener('click', swallow, { capture: true }),
    0,
  )
}
