import { batch } from './batch'
import {
  current,
  LABEL,
  MARK_OBSERVERS,
  PURE,
  REFRESH,
  Source,
  TRACK,
  untrack,
  VERSION,
  type Named,
} from './source'

/** Anything with a `.get()`: a signal, a computed, your own object. */
export interface Readable<T> {
  get(): T
}

/** Anything with `.get()` and `.set()`: what `bind:` accepts. */
export interface Writable<T> extends Readable<T> {
  set(value: T): void
}

export interface SignalOptions<T> extends Named {
  /** When the new value counts as the same one. `Object.is` by default. */
  equals?: (previous: T, next: T) => boolean
}

/** The read half of a node, seen from outside. It's the same node, not a copy. */
export interface ReadonlyView<T> extends Readable<T> {
  peek(): T
  toJSON(): T
}

/**
 * A value that tells who read it when it changes. It notifies if and only if
 * `!equals(old, new)`, so to change an object, replace it.
 */
export class Signal<T> extends Source implements Writable<T> {
  #value: T
  readonly #equals: (previous: T, next: T) => boolean
  #view?: ReadonlyView<T>

  constructor(value: T, options: SignalOptions<T> = {}) {
    super('signal', options.name)
    this.#value = value
    this.#equals = options.equals ?? Object.is
  }

  [REFRESH](): void {}

  get(): T {
    this[TRACK]()
    return this.#value
  }

  /** Exactly `untrack(() => s.get())`. */
  peek(): T {
    return untrack(() => this.get())
  }

  set(next: T): void {
    ensureOutsideComputed(this[LABEL])
    if (this.#equals(this.#value, next)) return
    this.#value = next
    this[VERSION]++
    current.clock++
    batch(() => this[MARK_OBSERVERS]())
  }

  /** Exactly `set(fn(peek()))`: the read doesn't make an effect depend on it. */
  update(fn: (value: T) => T): void {
    this.set(fn(this.peek()))
  }

  /** Lets `JSON.stringify` and `snapshot` see through it. */
  toJSON(): T {
    return this.peek()
  }

  /** The same node without `set`, for a class to expose. Made once. */
  asReadonly(): ReadonlyView<T> {
    this.#view ??= readonlyView(this)
    return this.#view
  }
}

/**
 * A value that holds its state:
 *
 *   const count = signal(0)
 *   count.set(1)
 *   count.get()   // 1
 */
export function signal<T>(value: T, options?: SignalOptions<T>): Signal<T> {
  return new Signal(value, options)
}

export function readonlyView<T>(node: ReadonlyView<T>): ReadonlyView<T> {
  return {
    get: () => node.get(),
    peek: () => node.peek(),
    toJSON: () => node.toJSON(),
  }
}

/**
 * A computed only works out a value: writing while one runs throws. The
 * collections call it before they change anything, so a refused write
 * leaves nothing half done.
 */
export function ensureOutsideComputed(written: string): void {
  const running = current.observer
  if (!running?.[PURE]) return
  throw new Error(
    `connector: ${written} was written while ${running[LABEL]} ran. A computed only works out a value: use an effect, or untrack() if the write is on purpose`,
  )
}
