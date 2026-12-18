import { emit, panel } from '../panel'
import { boolean, number, oneOf } from '../params'
import { Marks } from './marks'
import { PointerTrack } from '../../motion/pointer'

type Direction = 'left' | 'right' | 'up' | 'down'

declare global {
  interface GlobalEventHandlersEventMap {
    'gesture:tap': CustomEvent<null>
    /** Which way, how far (px) and how fast (px/s) along the swipe's axis. */
    'gesture:swipe': CustomEvent<{
      direction: Direction
      distance: number
      velocity: number
    }>
  }
}

/**
 * Gestures: a tap, a swipe in four directions,
 * and optionally the element following the pointer meanwhile. Pointer
 * Events for touch, pen and mouse alike, one pointer at a time (a second
 * finger is ignored). `touch-action` is set by `axis` so the browser keeps
 * scrolling the other way (`x` → `pan-y`); when it takes the pointer over
 * (`pointercancel`) the gesture ends with nothing. The pointer is followed
 * on the document, not captured: a capture would redirect the click to the
 * element and take it from the buttons and links inside. Velocity is a
 * least-squares fit over the last 100 ms (Android's VelocityTracker
 * window); a pointer still for 40 ms has none. A swipe goes `threshold`
 * px (40) or faster than `velocity` px/s (300) along its axis.
 *
 * Events: `gesture:tap`, `gesture:swipe` with `{ direction, distance,
 * velocity }`. With `follow`, CSS sees `--gesture-x` / `--gesture-y` and
 * `data-gesturing` while it moves, and `data-flung` after a swipe. A swipe
 * needs a single-pointer twin (WCAG 2.5.1): give the same action buttons.
 */
export const gesture = panel({
  params: {
    axis: oneOf(['x', 'y', 'both'], 'both'),
    threshold: number(40),
    velocity: number(300),
    follow: boolean(),
  },
  connect: (el, params, { signal }) =>
    new Gesture(el as HTMLElement, params, signal),
  events: { pointerdown: (e, ctx) => ctx.down(e) },
})

interface Params {
  axis: 'x' | 'y' | 'both'
  threshold: number
  velocity: number
  follow: boolean
}

/** A press that hardly moves is a tap (Android's touch slop, 8 dp). */
const SLOP = 8

class Gesture {
  readonly #el: HTMLElement
  readonly #params: Params
  readonly #signal: AbortSignal
  readonly #marks = new Marks()
  #track: PointerTrack | null = null

  constructor(el: HTMLElement, params: Params, signal: AbortSignal) {
    this.#el = el
    this.#params = params
    this.#signal = signal
    const action = { x: 'pan-y', y: 'pan-x', both: 'none' }[params.axis]
    this.#marks.style(el, 'touch-action', action)
    signal.addEventListener('abort', () => this.#abort(), { once: true })
  }

  /** One pointer at a time, followed by the shared `PointerTrack` theater's drag uses too (one tracker, one velocity). */
  down(event: PointerEvent): void {
    if (event.button !== 0 || this.#track) return
    this.#marks.toggle(this.#el, 'data-flung', false)
    const events = {
      move: (track: PointerTrack) => {
        if (this.#params.follow) this.#follow(track)
      },
      end: (track: PointerTrack, released: boolean) =>
        this.#ended(track, released),
    }
    this.#track = new PointerTrack(event, events, this.#signal)
  }

  /** Released or cancelled: a tap, a swipe, or nothing (`pointercancel`). */
  #ended(track: PointerTrack, released: boolean): void {
    if (released) this.#recognize(track)
    this.#stopFollowing()
  }

  /** A press that hardly moved is a tap; one that went far or fast enough, a swipe. */
  #recognize(track: PointerTrack): void {
    const { x: dx, y: dy } = track.offset
    if (Math.hypot(dx, dy) < SLOP) emit(this.#el, 'gesture:tap', null)
    else this.#swipe(dx, dy, track)
  }

  /** The pointer is let go: free for the next one, and what `follow` wrote is cleared. */
  #stopFollowing(): void {
    this.#track = null
    if (!this.#params.follow) return
    this.#marks.style(this.#el, '--gesture-x', '')
    this.#marks.style(this.#el, '--gesture-y', '')
    this.#marks.toggle(this.#el, 'data-gesturing', false)
  }

  #abort(): void {
    this.#stopFollowing()
    this.#marks.restore()
  }

  #swipe(dx: number, dy: number, track: PointerTrack): void {
    const horizontal = this.#isHorizontal(dx, dy)
    const distance = Math.abs(horizontal ? dx : dy)
    const velocity = Math.abs(track.velocity[horizontal ? 'x' : 'y'])
    if (distance < this.#params.threshold && velocity < this.#params.velocity)
      return
    const direction = directionOf(horizontal, horizontal ? dx : dy)
    this.#marks.toggle(this.#el, 'data-flung', true)
    emit(this.#el, 'gesture:swipe', { direction, distance, velocity })
  }

  #isHorizontal(dx: number, dy: number): boolean {
    if (this.#params.axis !== 'both') return this.#params.axis === 'x'
    return Math.abs(dx) >= Math.abs(dy)
  }

  #follow(track: PointerTrack): void {
    const { x: dx, y: dy } = track.offset
    const x = this.#params.axis === 'y' ? 0 : dx
    const y = this.#params.axis === 'x' ? 0 : dy
    this.#marks.style(this.#el, '--gesture-x', `${x}px`)
    this.#marks.style(this.#el, '--gesture-y', `${y}px`)
    this.#marks.toggle(this.#el, 'data-gesturing', true)
  }
}

function directionOf(horizontal: boolean, delta: number): Direction {
  if (horizontal) return delta < 0 ? 'left' : 'right'
  return delta < 0 ? 'up' : 'down'
}
