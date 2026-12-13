import { readonlyView, type Readable, type ReadonlyView } from './signal'
import {
  current,
  DEPEND,
  Dependencies,
  LABEL,
  MARK,
  MARK_OBSERVERS,
  OBSERVERS,
  PURE,
  reading,
  REFRESH,
  Source,
  SOURCES,
  SUBSCRIBE,
  TRACK,
  UNSUBSCRIBE,
  untrack,
  VERSION,
  type Named,
  type Observer,
} from './source'

export interface ComputedOptions<T> extends Named {
  /** When a new result counts as the same one. `Object.is` by default. */
  equals?: (previous: T, next: T) => boolean
}

/** A node's result is a value or an error; reading delivers whichever it holds. */
type Result<T> = { value: T } | { error: unknown }

/**
 * A value worked out from others, only when read and only if they changed. An
 * error is its result too: it's kept and thrown to whoever reads, until a
 * source changes. Nobody observing it means it isn't linked into its sources,
 * so they don't keep it alive.
 */
export class Computed<T>
  extends Source
  implements Observer, Readable<T>, ReadonlyView<T>
{
  readonly [PURE] = true
  readonly #fn: () => T
  readonly #dependencies = new Dependencies(this)
  readonly #equals: (previous: T, next: T) => boolean
  #result?: Result<T>
  #view?: ReadonlyView<T>
  #stale = false
  #computing = false
  #checkedAt = -1

  constructor(fn: () => T, options: ComputedOptions<T> = {}) {
    super('computed', options.name)
    this.#fn = fn
    this.#equals = options.equals ?? Object.is
  }

  /** A refresh that throws (a cycle) still counts as a read, so a change can end the error. */
  get(): T {
    try {
      this[REFRESH]()
    } finally {
      this[TRACK]()
    }
    return deliver(this.#result!)
  }

  /** Exactly `untrack(() => c.get())`. */
  peek(): T {
    return untrack(() => this.get())
  }

  toJSON(): T {
    return this.peek()
  }

  /** The same node, typed for reading. Made once. */
  asReadonly(): ReadonlyView<T> {
    this.#view ??= readonlyView(this)
    return this.#view
  }

  [REFRESH](): void {
    if (this.#computing) throw this.#cycle()
    if (this.#isFresh()) return
    if (!this.#result || this.#dependencies.changed()) this.#recompute()
    this.#stale = false
    this.#checkedAt = current.clock
  }

  [MARK](): void {
    if (this.#stale) return
    this.#stale = true
    this[MARK_OBSERVERS]()
  }

  [DEPEND](source: Source): void {
    this.#dependencies.add(source)
  }

  override [SUBSCRIBE](observer: Observer): void {
    if (this[OBSERVERS].size === 0) this.#goLive()
    super[SUBSCRIBE](observer)
  }

  override [UNSUBSCRIBE](observer: Observer): void {
    super[UNSUBSCRIBE](observer)
    if (this[OBSERVERS].size === 0) this.#dependencies.disconnect()
  }

  /** What it read in its last run. */
  [SOURCES](): Source[] {
    return this.#dependencies.list()
  }

  #isFresh(): boolean {
    if (!this.#result) return false
    return this[OBSERVERS].size > 0
      ? !this.#stale
      : this.#checkedAt === current.clock
  }

  #goLive(): void {
    this.#dependencies.connect()
    // While nobody observed it, writes didn't mark it: if any happened since its last check, it must check again.
    this.#stale = this.#checkedAt !== current.clock
  }

  #recompute(): void {
    const next = this.#run()
    if (this.#isSameResult(next)) return
    this.#result = next
    this[VERSION]++
  }

  #run(): Result<T> {
    this.#computing = true
    this.#dependencies.begin()
    try {
      return { value: reading(this, this.#fn) }
    } catch (error) {
      // What it read before throwing stays, so it can recover.
      return { error }
    } finally {
      this.#dependencies.end()
      this.#computing = false
    }
  }

  /** `equals` is about values: to or from an error always counts as a change. */
  #isSameResult(next: Result<T>): boolean {
    const previous = this.#result
    if (!previous || 'error' in previous || 'error' in next) return false
    return this.#equals(previous.value, next.value)
  }

  #cycle(): Error {
    return new Error(
      `connector: ${this[LABEL]} reads itself while it runs. Break the cycle between its sources`,
    )
  }
}

/**
 * A value worked out from others:
 *
 *   const total = computed(() => price.get() * quantity.get())
 */
export function computed<T>(
  fn: () => T,
  options?: ComputedOptions<T>,
): Computed<T> {
  return new Computed(fn, options)
}

function deliver<T>(result: Result<T>): T {
  if ('error' in result) throw result.error
  return result.value
}
