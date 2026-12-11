import type { CacheOption } from '../../http/cache-control'

/** A mistake in the option throws at setup, with the forms it takes. */
export function ensureCacheOption(cache: unknown): CacheOption | undefined {
  if (cache === undefined || cache === false || cache === 'immutable')
    return cache
  if (typeof cache === 'number' && Number.isInteger(cache) && cache >= 0)
    return cache
  throw new Error(
    `keep: cache takes 'immutable', a number of milliseconds or false, not ${JSON.stringify(cache)}`,
  )
}
