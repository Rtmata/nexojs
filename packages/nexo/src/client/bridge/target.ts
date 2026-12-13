import { splitNames } from '../../shared/bridge/segment-url'
import { NONE, TOP } from '../../shared/bridge/vocabulary'

/**
 * What a link should replace, read from `data-bridge-target`:
 * segment names (`"shelf"`, `"shelf, counter"`), `_top` for the whole page,
 * `_none` to leave the link to the browser. Without the attribute, the
 * segment the link sits in; outside every segment, the browser.
 */
export type Target =
  { kind: 'segments'; names: string[] } | { kind: 'top' } | { kind: 'none' }

export function targetOf(
  attribute: string | null,
  enclosing: string | null,
): Target {
  if (attribute === null)
    return enclosing ? segments([enclosing]) : BROWSER_KEEPS
  if (attribute.trim() === TOP) return { kind: 'top' }
  if (attribute.trim() === NONE) return BROWSER_KEEPS
  return segments(splitNames(attribute))
}

/** No target: the browser keeps the link. */
const BROWSER_KEEPS: Target = { kind: 'none' }

function segments(names: string[]): Target {
  return names.length ? { kind: 'segments', names } : BROWSER_KEEPS
}
