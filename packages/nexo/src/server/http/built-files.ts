/**
 * Two kinds of file in a build's `public/` that windmill's build writes
 * and keep treats apart when it serves the build.
 */

/**
 * The folder every file the build names by a hash of its bytes goes in:
 * scripts and their chunks, stylesheets and what their `url()`s name,
 * the copies of `assets`, image variants. One rule keeps them all a year,
 * in keep and in a static host's files alike.
 */
export const HASHED_FOLDER = '/_built/'

/** A static host's own files (`host`): read by that host, never served as pages of the site. */
export const HOST_FILES: ReadonlySet<string> = new Set([
  '_headers',
  '_redirects',
  'vercel.json',
])
