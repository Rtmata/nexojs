import { callOnError, isThenable, report } from './effect'
import { signal, type ReadonlyView, type Signal } from './signal'

export interface DebounceOptions {
  /** Also run on the first call of a burst, not only after it. */
  leading?: boolean
  /** Run at the latest after this long, even while calls keep coming. */
  maxWait?: number
  /** Aborting it drops what's waiting and ignores every later call. */
  signal?: AbortSignal
  /** Where its errors go, thrown or rejected. By default they're reported. */
  onError?: (error: unknown) => void
}

/** The wrapped function, plus how to drop or force what's waiting. */
export interface Debounced<A extends unknown[]> {
  (...args: A): void
  /** Drop the call that's waiting. */
  cancel(): void
  /** Run the call that's waiting now, if there is one. */
  flush(): void
  /** True while a call is waiting: "saving…" in the UI. */
  readonly pending: ReadonlyView<boolean>
}

/**
 * The timers of one debounced function. Each call restarts the wait;
 * the last call's arguments run when it ends, or at `maxWait`.
 */
class Debouncer<A extends unknown[]> {
  readonly #fn: (...args: A) => unknown
  readonly #ms: number
  readonly #options: DebounceOptions
  readonly pending: Signal<boolean> = signal(false)
  #args?: A
  #timer?: ReturnType<typeof setTimeout>
  #maxTimer?: ReturnType<typeof setTimeout>

  constructor(
    fn: (...args: A) => unknown,
    ms: number,
    options: DebounceOptions,
  ) {
    this.#fn = fn
    this.#ms = ms
    this.#options = options
    options.signal?.addEventListener('abort', () => this.cancel(), {
      once: true,
    })
  }

  call(args: A): void {
    if (this.#options.signal?.aborted) return
    const burstStarts = this.#timer === undefined
    this.#restart()
    if (burstStarts && this.#options.leading) return this.#run(args)
    this.#hold(args)
  }

  flush(): void {
    const args = this.#args
    this.cancel()
    if (args) this.#run(args)
  }

  cancel(): void {
    clearTimeout(this.#timer)
    clearTimeout(this.#maxTimer)
    this.#timer = this.#maxTimer = this.#args = undefined
    this.pending.set(false)
  }

  #hold(args: A): void {
    this.#args = args
    this.pending.set(true)
    this.#startMaxWait()
  }

  #restart(): void {
    clearTimeout(this.#timer)
    this.#timer = setTimeout(() => this.flush(), this.#ms)
  }

  #startMaxWait(): void {
    const { maxWait } = this.#options
    if (maxWait === undefined || this.#maxTimer !== undefined) return
    this.#maxTimer = setTimeout(() => this.flush(), maxWait)
  }

  /** It runs from a timer: an error, thrown or rejected, goes to `onError`, as an effect's. */
  #run(args: A): void {
    const onError = this.#options.onError ?? report
    try {
      const result = this.#fn(...args)
      if (isThenable(result))
        result.then(undefined, (error) => callOnError(onError, error))
    } catch (error) {
      callOnError(onError, error)
    }
  }
}

/**
 * Wait until calls stop for `ms`, then run the last one. Works for any
 * function: a `watch` callback, a DOM handler, an event listener.
 *
 *   watch(search, debounce(load, 300, { maxWait: 1000 }))
 *   input.oninput = debounce(save, 500)
 */
export function debounce<A extends unknown[]>(
  fn: (...args: A) => unknown,
  ms: number,
  options: DebounceOptions = {},
): Debounced<A> {
  const debouncer = new Debouncer(fn, ms, options)
  const debounced = (...args: A) => debouncer.call(args)
  return Object.assign(debounced, {
    cancel: () => debouncer.cancel(),
    flush: () => debouncer.flush(),
    pending: debouncer.pending.asReadonly(),
  })
}
