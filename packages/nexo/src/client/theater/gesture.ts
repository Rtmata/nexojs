/** What drag and pinch share: how far past a limit they follow, their one motion at a time, and the touch-action they borrow. */

/** Past a limit it follows at this share of the pointer (Motion's). */
const ELASTIC = 0.35

/** `elastic`, checked: from 0 (stops at the limit) to 1 (free). `owner` names the piece. */
export function elasticOf(elastic: number | undefined, owner: string): number {
  const share = elastic ?? ELASTIC
  if (share >= 0 && share <= 1) return share
  throw new RangeError(
    `theater: ${owner}'s elastic goes from 0 (stops) to 1 (free), got ${share}`,
  )
}

/**
 * The motion a gesture runs after it (a release, a `set`): one at a time,
 * so a new press or a new `set` stops the one running.
 */
export class GestureMotion {
  private motion = new AbortController()

  constructor(private readonly gesture: AbortSignal) {}

  /** Stops the running motion; the next one listens to a fresh `signal`. */
  restart(): void {
    this.motion.abort()
    this.motion = new AbortController()
  }

  /** The running motion's signal, which the gesture's own signal ends too, and `own` (a `set`'s caller's) when given. */
  signal(own?: AbortSignal): AbortSignal {
    const signals = [this.gesture, this.motion.signal]
    return AbortSignal.any(own ? [...signals, own] : signals)
  }
}

/**
 * Sets the element's inline `touch-action` for as long as the gesture
 * lives, and gives back the one it had when its signal aborts. An aborted
 * signal takes nothing.
 */
export function borrowTouchAction(
  el: HTMLElement,
  touchAction: string,
  signal: AbortSignal,
): void {
  if (signal.aborted) return
  const own = el.style.touchAction
  el.style.touchAction = touchAction
  signal.addEventListener(
    'abort',
    () => {
      el.style.touchAction = own
    },
    { once: true },
  )
}
