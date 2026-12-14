import { recentOf, velocityOf, type Sample } from './velocity'

/** What a track tells: each move, and its end (released, or cancelled by the browser). */
export interface TrackEvents {
  move(track: PointerTrack): void
  end(track: PointerTrack, released: boolean): void
}

function sample(event: PointerEvent): Sample {
  return { t: event.timeStamp, x: event.clientX, y: event.clientY }
}

/**
 * One pointer followed from its press: where it was pressed, so its
 * offset, and its last 100 ms of samples, so its real speed (least
 * squares, `velocityOf`). It is followed on the document, not captured: a
 * capture would take the click from the links and buttons inside.
 * `pointercancel` (the browser took the pointer to scroll) ends it
 * unreleased.
 */
export class PointerTrack {
  private readonly pressed: Sample
  private samples: Sample[]
  private readonly done = new AbortController()

  constructor(
    start: PointerEvent,
    private readonly events: TrackEvents,
    signal: AbortSignal,
  ) {
    this.pressed = sample(start)
    this.samples = [this.pressed]
    this.listen(start.pointerId, AbortSignal.any([signal, this.done.signal]))
  }

  private listen(pointer: number, signal: AbortSignal): void {
    const on = (
      name: 'pointermove' | 'pointerup' | 'pointercancel',
      run: (e: PointerEvent) => void,
    ) =>
      document.addEventListener(
        name,
        (e) => e.pointerId === pointer && run(e),
        { signal },
      )
    on('pointermove', (e) => this.moved(e))
    on('pointerup', (e) => this.ended(e, true))
    on('pointercancel', (e) => this.ended(e, false))
  }

  /** From the press to now, in px. */
  get offset(): { x: number; y: number } {
    const last = this.samples.at(-1)!
    return { x: last.x - this.pressed.x, y: last.y - this.pressed.y }
  }

  /** Now, in px/s. */
  get velocity(): { x: number; y: number } {
    return {
      x: velocityOf(this.samples, 'x'),
      y: velocityOf(this.samples, 'y'),
    }
  }

  private moved(event: PointerEvent): void {
    // Where the browser has no coalesced events (an insecure page), or
    // gives none (a page's own `new PointerEvent`), each move is one
    // sample — fewer points for `velocityOf`, not a wrong one.
    const coalesced = event.getCoalescedEvents?.()
    this.add(coalesced?.length ? coalesced : [event])
    this.events.move(this)
  }

  private ended(event: PointerEvent, released: boolean): void {
    if (released) this.add([event])
    this.done.abort()
    this.events.end(this, released)
  }

  private add(events: PointerEvent[]): void {
    this.samples = recentOf([...this.samples, ...events.map(sample)])
  }
}
