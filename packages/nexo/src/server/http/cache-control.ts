/**
 * The `Cache-Control` a file is sent with, from the cache rule Nexo's
 * options take: keep serves static folders and builds with it, and
 * windmill's build writes it into a static host's headers.
 */

/**
 * How long a browser may keep a file without asking again. Unset, it
 * asks every time (`no-cache`: a cheap 304 keeps it fresh after a
 * deploy). `'immutable'` is for files whose name changes with their
 * content (a hash): a year, and the browser never asks. A number is
 * milliseconds, as every Nexo time (`24 * 60 * 60 * 1000`: a day), sent
 * as `max-age` in whole seconds, rounded up. `false` sends no
 * `Cache-Control` at all, and the browser guesses from the date.
 */
export type CacheOption = 'immutable' | number | false

const A_YEAR_SECONDS = 31536000

/** The `Cache-Control` value for a mount or a `files()` folder; null for none. */
export function cacheControlOf(cache: CacheOption | undefined): string | null {
  if (cache === undefined) return 'no-cache'
  if (cache === false) return null
  if (cache === 'immutable')
    return `public, max-age=${A_YEAR_SECONDS}, immutable`
  return `public, max-age=${Math.ceil(cache / 1000)}` // up, as idleTimeout: 1–999 ms keeps it a second, not 0
}
