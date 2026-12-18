import { isHole, readerOf, type Reactivity, type Scheduler } from './reactivity'

/** Before the first run: nothing was written yet. */
const UNWRITTEN = Symbol('unwritten')

/**
 * Binds holes to their places. A fixed value is written once. A hole
 * is an effect whose first run is now, while its node is made, and whose
 * later runs go on the reactivity's `microtask` scheduler. It lives on the
 * place's signal.
 */
export class Holes {
  readonly #reactivity: Reactivity

  constructor(reactivity: Reactivity) {
    this.#reactivity = reactivity
  }

  write(
    value: unknown,
    write: (value: unknown) => void,
    signal: AbortSignal,
  ): void {
    if (isHole(value)) this.#bind(readerOf(value), write, signal)
    else write(value)
  }

  #bind(
    read: () => unknown,
    write: (value: unknown) => void,
    signal: AbortSignal,
  ): void {
    const { effect, untrack, microtask } = this.#reactivity
    let last: unknown = UNWRITTEN
    const body = () => {
      const now = read()
      if (Object.is(now, last)) return
      last = now
      untrack(() => write(now))
    }
    effect(body, { signal, scheduler: new FirstNow(microtask) })
  }
}

/**
 * Runs the first time it's asked, right away; every later time, as `later`
 * does. Its loop limit is `later`'s.
 */
class FirstNow implements Scheduler {
  readonly #later: Scheduler

  #first = true

  constructor(later: Scheduler) {
    this.#later = later
  }

  get limit(): number | undefined {
    return this.#later.limit
  }

  schedule(run: () => void): () => unknown {
    if (!this.#first) return this.#later.schedule(run)
    this.#first = false
    run()
    return () => {}
  }

  exhausted(): boolean {
    return this.#later.exhausted?.() ?? false
  }
}
