/**
 * The graph's own members, keyed by symbols that only connector's files
 * import (neither its index nor its pieces export them). A signal or a
 * computed shows its public API and nothing else: code outside can't unhook
 * an observer, fake a change by bumping a version, or mark a computed stale.
 */
export const OBSERVERS = Symbol('observers')
export const VERSION = Symbol('version')
export const LABEL = Symbol('label')
export const REFRESH = Symbol('refresh')
export const SUBSCRIBE = Symbol('subscribe')
export const UNSUBSCRIBE = Symbol('unsubscribe')
export const TRACK = Symbol('track')
export const MARK_OBSERVERS = Symbol('markObservers')
export const MARK = Symbol('mark')
export const DEPEND = Symbol('depend')
export const PURE = Symbol('pure')
export const SOURCES = Symbol('sources')

/** Something that depends on sources: a computed or an effect. */
export interface Observer {
  /** A source may have changed: note it, and pass it on. */
  [MARK](): void
  /** A source was read while this observer ran. */
  [DEPEND](source: Source): void
  /** Computeds are pure: writing a signal while one runs is an error. */
  readonly [PURE]: boolean
  /** How errors name it. */
  readonly [LABEL]: string
}

/** Every node can carry a name, for errors and for inspecting. */
export interface Named {
  /** Shown in errors and by `sources()`. */
  name?: string
}

const ARTICLES = {
  signal: 'a signal',
  computed: 'a computed',
  effect: 'an effect',
  event: 'an event',
}

/** How errors name a node: `computed "total"`, or `a computed` with no name. */
export function label(kind: keyof typeof ARTICLES, name?: string): string {
  return name === undefined ? ARTICLES[kind] : `${kind} "${name}"`
}

/**
 * The one piece of module-level state in connector: who is reading right now.
 * It's set around a synchronous call and restored right after, never held
 * across an `await`, so concurrent requests can't see each other. A read after
 * an `await` isn't tracked. `clock` counts every write to any signal, so a
 * computed nobody observes knows when nothing can have changed.
 */
export const current = {
  observer: null as Observer | null,
  clock: 0,
}

/**
 * A node others can depend on. Its version changes only when its result does,
 * which is what lets a change stop spreading (pattern: observer, push-pull:
 * writes only mark, values are worked out when read).
 */
export abstract class Source {
  [VERSION] = 0
  readonly [OBSERVERS] = new Set<Observer>()
  readonly [LABEL]: string

  constructor(
    kind: 'signal' | 'computed',
    readonly name?: string,
  ) {
    this[LABEL] = label(kind, name)
  }

  /** Bring the result up to date. A signal always is. */
  abstract [REFRESH](): void

  [SUBSCRIBE](observer: Observer): void {
    this[OBSERVERS].add(observer)
  }

  [UNSUBSCRIBE](observer: Observer): void {
    this[OBSERVERS].delete(observer)
  }

  protected [TRACK](): void {
    current.observer?.[DEPEND](this)
  }

  protected [MARK_OBSERVERS](): void {
    for (const observer of this[OBSERVERS]) observer[MARK]()
  }
}

/** Run `fn` with `observer` as the one reading, whatever it reads depends on. */
export function reading<T>(observer: Observer | null, fn: () => T): T {
  const previous = current.observer
  current.observer = observer
  try {
    return fn()
  } finally {
    current.observer = previous
  }
}

/**
 * Run `fn` without tracking what it reads:
 *
 *   computed(() => a.get() + untrack(() => b.get()))   // doesn't depend on b
 */
export function untrack<T>(fn: () => T): T {
  return reading(null, fn)
}

/**
 * The sources one observer read in its last run, each with the version it saw.
 * `live` means the observer is linked into them and hears about changes; a
 * computed nobody observes isn't, so sources never keep it alive.
 */
export class Dependencies {
  readonly #owner: Observer
  #seen = new Map<Source, number>()
  #previous = new Map<Source, number>()
  #live = false

  constructor(owner: Observer) {
    this.#owner = owner
  }

  /** A run starts: what it reads replaces what the last one read. */
  begin(): void {
    this.#previous = this.#seen
    this.#seen = new Map()
  }

  add(source: Source): void {
    this.#seen.set(source, source[VERSION])
    if (this.#live) source[SUBSCRIBE](this.#owner)
  }

  /** A run ended: stop hearing from what it no longer reads. */
  end(): void {
    if (this.#live) this.#dropUnread()
    this.#previous = new Map()
  }

  /** In read order, stopping early: a branch no longer taken isn't worked out. */
  changed(): boolean {
    for (const [source, version] of this.#seen) {
      source[REFRESH]()
      if (source[VERSION] !== version) return true
    }
    return false
  }

  connect(): void {
    this.#live = true
    for (const source of this.#seen.keys()) source[SUBSCRIBE](this.#owner)
  }

  /** Also from what the last run read: an observer may end in the middle of a run. */
  disconnect(): void {
    this.#live = false
    for (const source of this.#previous.keys()) source[UNSUBSCRIBE](this.#owner)
    for (const source of this.#seen.keys()) source[UNSUBSCRIBE](this.#owner)
  }

  list(): Source[] {
    return [...this.#seen.keys()]
  }

  #dropUnread(): void {
    for (const source of this.#previous.keys())
      if (!this.#seen.has(source)) source[UNSUBSCRIBE](this.#owner)
  }
}
