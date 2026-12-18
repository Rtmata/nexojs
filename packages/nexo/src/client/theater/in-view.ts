import { listOf, type Targets } from './targets'

/** What `inView` hears: the entry, and the visit's own signal. */
export type Visit = (
  entry: IntersectionObserverEntry,
  visit: { signal: AbortSignal },
) => void

export interface InViewOptions {
  /** What counts as the viewport. The page's by default. */
  root?: Element | Document
  /** Grows or shrinks the root, as CSS margins: `'0px 0px -20% 0px'`. */
  margin?: string
  /** How much must show: `'some'` (any pixel), `'all'`, or 0 to 1. `'some'` by default. */
  amount?: 'some' | 'all' | number
  /** Only the first visit; it still ends when the element leaves. */
  once?: boolean
  /** Required: aborting stops watching, and ends a visit in progress. */
  signal: AbortSignal
}

function thresholdOf(amount: InViewOptions['amount'] = 'some'): number {
  if (amount === 'some') return 0
  if (amount === 'all') return 1
  return amount
}

/**
 * One element's visits: each time it comes in, a new signal; when it
 * leaves (or everything stops), that signal aborts. Exported for its test
 * only: no piece lists it.
 */
export class Visits {
  readonly #enter: Visit
  readonly #threshold: number
  /** Called when a visit ends: with `once`, stop watching the element. */
  readonly #ended: () => void
  readonly #once: boolean

  #visit: AbortController | null = null
  /** With `once`, the one visit already began: a later entry in the same batch starts none. */
  #spent = false

  constructor(
    enter: Visit,
    threshold: number,
    ended: () => void = () => {},
    once = false,
  ) {
    this.#enter = enter
    this.#threshold = threshold
    this.#ended = ended
    this.#once = once
  }

  /** Starts a visit when the entry is inside, ends it when outside. */
  seen(entry: IntersectionObserverEntry): void {
    const inside =
      entry.isIntersecting && entry.intersectionRatio >= this.#threshold
    if (inside && !this.#visit && !this.#spent) this.#start(entry)
    if (!inside) this.end()
  }

  end(): void {
    if (!this.#visit) return
    this.#visit.abort()
    this.#visit = null
    this.#ended()
  }

  /**
   * `enter` is the page's code, called by the browser: a throw is reported
   * (as the frame loop does) and the rest of the batch still runs. The
   * visit stays started, so whatever `enter` hooked to its signal before
   * throwing still ends when the element leaves.
   */
  #start(entry: IntersectionObserverEntry): void {
    this.#visit = new AbortController()
    this.#spent = this.#once
    try {
      this.#enter(entry, { signal: this.#visit.signal })
    } catch (error) {
      reportError(error)
    }
  }
}

/**
 * Runs `enter` each time an element comes into view, over an
 * IntersectionObserver. Each visit gets a signal that aborts when the
 * element leaves: whatever was started with it (an animation, a scroll
 * link, a fetch) stops by itself.
 *
 *   inView(shelf, (entry, { signal }) => {
 *     animate(covers, { translate: ['0 0', '0 -6px'] }, { iterations: Infinity, direction: 'alternate', signal })
 *   }, { amount: 0.3, signal })
 */
export function inView(
  targets: Targets,
  enter: Visit,
  options: InViewOptions,
): void {
  if (options.signal.aborted) return // stopped before it started: nothing to watch
  new Watch(listOf(targets), enter, options)
}

/** One IntersectionObserver over the elements, and each element's visits. */
class Watch {
  readonly #options: InViewOptions

  readonly #visits: Map<Element, Visits>
  readonly #observer: IntersectionObserver

  constructor(elements: Element[], enter: Visit, options: InViewOptions) {
    this.#options = options
    const threshold = thresholdOf(options.amount)
    const visits = (el: Element) =>
      new Visits(enter, threshold, this.#endedOf(el), this.#options.once)
    this.#visits = new Map(elements.map((el) => [el, visits(el)]))
    this.#observer = this.#observerOf(threshold)
    for (const el of elements) this.#observer.observe(el)
    options.signal.addEventListener('abort', () => this.#stop(), { once: true })
  }

  /** With `once`, the end of the first visit (the element leaving) stops watching it. */
  #endedOf(el: Element): (() => void) | undefined {
    if (!this.#options.once) return undefined
    return () => this.#observer.unobserve(el)
  }

  #observerOf(threshold: number): IntersectionObserver {
    const { root, margin: rootMargin } = this.#options
    const seen = (entries: IntersectionObserverEntry[]) =>
      entries.forEach((e) => this.#seen(e))
    return new IntersectionObserver(seen, { root, rootMargin, threshold })
  }

  /** A batch already handed over when a visit stopped everything opens nothing more. */
  #seen(entry: IntersectionObserverEntry): void {
    if (this.#options.signal.aborted) return
    this.#visits.get(entry.target)!.seen(entry)
  }

  #stop(): void {
    this.#observer.disconnect()
    for (const visit of this.#visits.values()) visit.end()
  }
}
