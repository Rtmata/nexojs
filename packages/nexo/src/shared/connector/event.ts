import { callOnError, isThenable, report, type Dispose } from './effect'
import { label, type Named } from './source'
import { watch, type WatchOptions, type WatchSource } from './watch'

export interface EventOptions extends Named {
  /** Where a listener's error goes. By default it's reported, and the rest run. */
  onError?: (error: unknown) => void
}

/** `addEventListener`'s own options. */
export interface ListenOptions {
  /** Aborting it removes the listener. */
  signal?: AbortSignal
  /** Removed after its first call. */
  once?: boolean
}

type Listener<T> = (value: T) => unknown

/**
 * One call to `on`: the same function listening twice is two of these, so
 * each stop ends only its own.
 */
interface Subscription<T> {
  readonly fn: Listener<T>
  readonly once: boolean
  /** Removes it, and its abort listener with it. */
  readonly off: () => void
}

/** `emit()` with nothing for an `event<void>()`, `emit(value)` otherwise. */
type Payload<T> = [T] extends [void] ? [value?: T] : [value: T]

/**
 * Something that happens, as a signal is something that is. One
 * object per event; a group of them is a plain object.
 */
export class TypedEvent<T> {
  readonly name?: string
  readonly label: string
  private readonly subscriptions = new Set<Subscription<T>>()
  private readonly onError: (error: unknown) => void

  constructor(options: EventOptions = {}) {
    this.name = options.name
    this.label = label('event', options.name)
    this.onError = options.onError ?? report
  }

  /** How many listen. */
  get size(): number {
    return this.subscriptions.size
  }

  /** Listen; the returned function stops it. */
  on(fn: Listener<T>, options: ListenOptions = {}): Dispose {
    const { signal } = options
    if (signal?.aborted) return () => {}
    const off = () => {
      this.subscriptions.delete(subscription)
      unlisten(signal, off)
    }
    const subscription = { fn, once: options.once ?? false, off }
    this.subscriptions.add(subscription)
    signal?.addEventListener('abort', off, { once: true })
    return off
  }

  /**
   * A plain function, so it can be passed as is: `onsave={saved.emit}`. As
   * `dispatchEvent`, a listener removed during the emit isn't called by it,
   * and a `once` one is removed before it runs, so an emit inside it can't
   * call it again.
   */
  readonly emit = (...[value]: Payload<T>): void => {
    for (const subscription of [...this.subscriptions]) {
      if (!this.subscriptions.has(subscription)) continue
      if (subscription.once) subscription.off()
      this.call(subscription.fn, value as T)
    }
  }

  /** The next value, as a promise; aborting the signal rejects it. */
  next(options: { signal?: AbortSignal } = {}): Promise<T> {
    const { signal } = options
    if (signal?.aborted) return Promise.reject(signal.reason)
    return new Promise((resolve, reject) => {
      const abort = () => reject(signal!.reason)
      signal?.addEventListener('abort', abort, { once: true })
      const resolveNext = (v: T) => {
        unlisten(signal, abort)
        resolve(v)
      }
      this.on(resolveNext, { once: true, signal })
    })
  }

  /** Stop every listener, and let go of their abort listeners. */
  clear(): void {
    for (const subscription of [...this.subscriptions]) subscription.off()
  }

  /** A listener's error, thrown or rejected, goes to `onError`. */
  private call(fn: Listener<T>, value: T): void {
    try {
      const result = fn(value)
      if (isThenable(result))
        result.then(undefined, (error) => callOnError(this.onError, error))
    } catch (error) {
      callOnError(this.onError, error)
    }
  }
}

/**
 * Something that happens:
 *
 *   const saved = event<Book>()
 *   saved.on((book) => toast(book.title), { signal })
 *   saved.emit(book)
 */
export function event<T = void>(options?: EventOptions): TypedEvent<T> {
  return new TypedEvent<T>(options)
}

/**
 * The bridge from state to events: `target` emits the source's new value
 * each time it changes. Exactly `watch(source, now => target.emit(now))`.
 *
 *   changed(settings.theme, themeChanged)
 */
export function changed<T>(
  source: WatchSource<T>,
  target: TypedEvent<T>,
  options?: WatchOptions,
): Dispose {
  return watch(source, (now) => target.emit(...([now] as Payload<T>)), options)
}

function unlisten(signal: AbortSignal | undefined, fn: () => void): void {
  signal?.removeEventListener('abort', fn)
}
