/**
 * Every path Nexo answers itself (bridge's script, witness, terminal) starts
 * with this, in one place so the modules that serve there and those that
 * keep apps out of it (boat's routes, keep's scripts and static report) agree.
 */
export const NEXO_PREFIX = '/_nexo/'

/** Whether a path, as written, is Nexo's own: under the prefix, or the prefix itself without its slash. */
export function isNexoPath(path: string): boolean {
  return path.startsWith(NEXO_PREFIX) || path === NEXO_PREFIX.slice(0, -1)
}
