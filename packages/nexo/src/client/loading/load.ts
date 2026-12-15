/**
 * Loading a file through a cache of what was loaded. Internal: line's
 * assets and jungle's `loadSound` share it; it is not a public path.
 */

/**
 * The cache's shape these use: line's `assets({ signal })` is one, and
 * any value with its `signal` and `entries`.
 */
export interface LoadCache {
  readonly signal: AbortSignal
  readonly entries: Map<string, Promise<unknown>>
}

/** What every fetch of one loading is given: the signal it lives by, and its priority. */
export interface Fetching {
  readonly signal: AbortSignal
  readonly priority?: RequestPriority
}

/**
 * Through the cache when there is one: then the loading lives by the
 * cache's signal, and the same key is the same loading. One that fails
 * is forgotten, so the next asks again. Without a cache, the loading
 * lives by the caller's signal.
 */
export function throughCache<T>(
  key: string,
  options: Fetching & { readonly cache?: LoadCache },
  make: (fetching: Fetching) => Promise<T>,
): Promise<T> {
  const { cache, signal, priority } = options
  if (!cache) return make({ signal, priority })
  if (!cache.entries.has(key)) {
    const made = make({ signal: cache.signal, priority })
    made.catch(() => cache.entries.delete(key)) // a network hiccup isn't kept: as Pixi, the next loading fetches again
    cache.entries.set(key, made)
  }
  return rejectOnAbort(cache.entries.get(key) as Promise<T>, signal)
}

/**
 * The shared result, or this caller's abort first, as a rejection with
 * the signal's reason: the loading goes on for the others. The listener
 * leaves once either comes: a scene that asks for its assets again and
 * again under one long signal doesn't pile them up.
 */
export function rejectOnAbort<T>(
  shared: Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason)
  const aborted = Promise.withResolvers<never>()
  const onAbort = () => aborted.reject(signal.reason)
  signal.addEventListener('abort', onAbort, { once: true })
  return Promise.race([shared, aborted.promise]).finally(() =>
    signal.removeEventListener('abort', onAbort),
  )
}

/**
 * `url`'s response when it is ok. A failure says so after `module`'s
 * name (`jungle: /a.ogg answered 404`); an abort rejects with the
 * signal's reason.
 */
export async function fetched(
  module: string,
  url: string,
  fetching: Fetching,
): Promise<Response> {
  const { signal, priority } = fetching
  const init = priority ? { signal, priority } : { signal }
  const response = await fetch(url, init).catch((error: Error) => {
    if (signal.aborted) throw signal.reason
    throw new Error(`${module}: ${url} couldn't load: ${error.message}`, {
      cause: error,
    })
  })
  if (!response.ok)
    throw new Error(`${module}: ${url} answered ${response.status}`)
  return response
}
