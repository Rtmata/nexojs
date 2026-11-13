import type { AnimateOptions } from '../../shared/theater/options'
import { tween } from './tween'

/** A value with `.get()`: what `follow` follows, and what it gives back. */
export interface Readable<T> {
  get(): T
}

/**
 * What `follow` needs from a signals library, as a value: connector meets
 * it as it is (`import * as connector from '@nexoamigos/nexo/connector'`).
 * theater imports none.
 */
export interface FollowReactivity {
  signal<T>(
    value: T,
  ): Readable<T> & { set(value: T): void; asReadonly(): Readable<T> }
  watch<T>(
    source: Readable<T>,
    fn: (value: T) => void,
    options: { signal: AbortSignal },
  ): unknown
}

/**
 * A signal that follows another with a spring or an easing (Svelte's
 * `Tween.of`): it is exactly a signal, a `tween` over it, and a `watch`
 * that calls `.set` — no rule of its own. The signals library arrives as
 * `reactivity`; `animate` and `tween` need none.
 *
 *   import * as connector from '@nexoamigos/nexo/connector'
 *   const smooth = follow(price, { reactivity: connector, spring: { duration: 300 }, signal })
 *
 * `signal` is required: the watch on `source` lives until it aborts.
 *   <span>{smooth}</span>
 */
export function follow(
  source: Readable<number>,
  options: AnimateOptions & {
    readonly reactivity: FollowReactivity
    readonly signal: AbortSignal
  },
): Readable<number> {
  const { reactivity, signal } = options
  const out = reactivity.signal(source.get())
  const moving = tween(out, source.get(), options)
  reactivity.watch(source, (next) => void moving.set(next), { signal })
  return out.asReadonly()
}
