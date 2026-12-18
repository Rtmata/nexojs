import { TOP } from '../../shared/bridge/vocabulary'
import { segmentIn } from './attributes'
import { announce } from './events'

/**
 * Requests in progress, one per target. A new request to a target aborts
 * the one still running there (`bridge:cancel` on its trigger); different
 * targets run side by side. A segment inside another is the same place:
 * asking for one aborts what runs on the other, outer or inner, so an
 * older answer never covers a newer one. A whole page covers every
 * target: asking for it aborts them all, and asking for any of them
 * aborts it. While
 * a request runs, its targets carry `aria-busy="true"` and its trigger
 * `data-active`, so the site's CSS can show it.
 */
export class Inflight {
  readonly #flights = new Map<string, Flight>()
  /** How many requests each target has seen start: a navigation can tell whether anything came after it. */
  readonly #started = new Map<string, number>()

  start(targets: string[], trigger: Element, busy: Element[]): Flight {
    if (targets.includes(TOP)) this.abortAll()
    for (const [name, flight] of [...this.#flights])
      if (name === TOP || overlaps(targets, name)) flight.cancel()
    const flight = new Flight(trigger, busy, () => this.#forget(flight))
    for (const name of targets) {
      this.#flights.set(name, flight)
      this.#started.set(name, (this.#started.get(name) ?? 0) + 1)
    }
    return flight
  }

  /** How many requests each target has seen start so far: what `startedSince` compares with later. */
  counts(): ReadonlyMap<string, number> {
    return new Map(this.#started)
  }

  /** Whether a request started since `before` (a `counts()`) on these targets, on a segment inside or around one (the same place, as for `start`), or on the whole page; a whole page among the targets counts any. Segments are looked up in the document as it is now: one no longer on the page overlaps nothing. */
  startedSince(
    before: ReadonlyMap<string, number>,
    targets: string[],
  ): boolean {
    for (const [name, started] of this.#started) {
      if (started === (before.get(name) ?? 0)) continue
      if (name === TOP || targets.includes(TOP) || overlaps(targets, name))
        return true
    }
    return false
  }

  /** Something is still running on one of these targets, inside or around one (a whole page covers them all). */
  running(targets: string[]): boolean {
    return [...this.#flights.keys()].some(
      (name) => name === TOP || overlaps(targets, name),
    )
  }

  /** Every request in flight: a whole page asked for, or bridge stopped. */
  abortAll(): void {
    for (const flight of new Set(this.#flights.values())) flight.cancel()
  }

  #forget(flight: Flight): void {
    for (const [name, f] of this.#flights)
      if (f === flight) this.#flights.delete(name)
  }
}

export class Flight {
  readonly #trigger: Element
  readonly #busy: Element[]
  readonly #onEnd: () => void

  readonly #controller = new AbortController()
  /** Aborted when the flight ends: what listens for it while it flies stops listening then. */
  readonly #over = new AbortController()
  #ended = false

  constructor(trigger: Element, busy: Element[], onEnd: () => void) {
    this.#trigger = trigger
    this.#busy = busy
    this.#onEnd = onEnd
    trigger.setAttribute(ACTIVE, '')
    for (const element of busy) element.setAttribute('aria-busy', 'true')
  }

  get signal(): AbortSignal {
    return this.#controller.signal
  }

  get aborted(): boolean {
    return this.#controller.signal.aborted
  }

  /** The `{ signal }` rule: the caller's abort cancels it, as a newer navigation would — while it flies; the listener goes when it ends. */
  cancelsWith(signal?: AbortSignal): void {
    if (signal?.aborted) return this.cancel() // aborted meanwhile (a bridge:fetch listener): no event comes again
    const options = { once: true, signal: this.#over.signal }
    signal?.addEventListener('abort', () => this.cancel(), options)
  }

  /** Clears the marks once; a cancelled flight that later settles changes nothing. */
  end(): void {
    if (this.#ended) return
    this.#ended = true
    this.#over.abort()
    this.#trigger.removeAttribute(ACTIVE)
    for (const element of this.#busy) element.removeAttribute('aria-busy')
    this.#onEnd()
  }

  /** `bridge:cancel` and the marks cleared; nothing once it ended: there is no request left to cancel. */
  cancel(): void {
    if (this.aborted || this.#ended) return
    this.#controller.abort()
    announce(this.#trigger, 'bridge:cancel', {})
    this.end()
  }
}

/** Whether the segment `name` is one of `targets`, or inside or around one of them on the page. */
function overlaps(targets: string[], name: string): boolean {
  if (targets.includes(name)) return true
  const other = segmentIn(document, name)
  if (!other) return false
  return targets.some((target) => {
    const own = segmentIn(document, target)
    return own !== null && (own.contains(other) || other.contains(own))
  })
}

/** Set on the link or form while its request runs: a state, so unprefixed (as HTML's own states). */
export const ACTIVE = 'data-active'
