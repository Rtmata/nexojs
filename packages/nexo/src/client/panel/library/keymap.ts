import { emit, panel } from '../panel'
import { json } from '../params'
import { takesText } from './typing'

declare global {
  interface GlobalEventHandlersEventMap {
    /** The action bound to the key, and the key as the map names it (`ctrl+k`). */
    'keymap:action': CustomEvent<{ action: string; key: string }>
  }
}

/**
 * A key map: keys → action names, declared, emitted as
 * `keymap:action` with `{ action, key }`. Keys are written as
 * `ctrl+k`, `shift+arrowdown`, `?`, `space` (modifiers `ctrl`, `alt`,
 * `shift`, `meta`; a single printed character carries its own shift, so
 * `?` matches Shift+/ and `ctrl+shift+k` still beats `ctrl+k`). Another
 * modifier (`control`, `cmd`), or two keys that are the same key
 * (`Ctrl+Shift+K` and `shift+ctrl+k`), is an error.
 * While typing in a field, only combinations with Ctrl, Alt or Meta count.
 * On `<html>` it hears the whole page.
 *
 *   <html data-panel="keymap" data-keymap-keys='{"ctrl+k":"search","j":"next"}'>
 */
export const keymap = panel({
  params: { keys: json({}, isKeyMap) },
  connect: (_el, { keys }) => normalize(keys),
  events: { keydown: (e, keys, el) => press(e, keys, el) },
})

/** A JSON object of keys to action names. */
function isKeyMap(value: unknown): value is Record<string, string> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((action) => typeof action === 'string')
  )
}

function press(
  event: KeyboardEvent,
  keys: Map<string, string>,
  el: Element,
): void {
  if (typeof event.key !== 'string') return // autofill keydowns have none
  const key = keysOf(event).find((k) => keys.has(k))
  const action = key && keys.get(key)
  if (!action || (takesText(event.target) && !hasCommandModifier(event))) return
  event.preventDefault()
  emit(el, 'keymap:action', { action, key })
}

const MODIFIERS = ['alt', 'ctrl', 'meta', 'shift'] as const

/** Each key by its one name; a modifier `keysOf` never gives, or a key named twice, can't work and is an error. */
function normalize(keys: Record<string, string>): Map<string, string> {
  const map = new Map<string, string>()
  for (const [written, action] of Object.entries(keys)) {
    const key = canonical(written)
    if (map.has(key))
      throw new Error(
        `panel: keymap: "${written}" is the same key as another one in the map (${key})`,
      )
    map.set(key, action)
  }
  return map
}

/** `Shift+Ctrl+K` and `ctrl+shift+k` are the same key: modifiers sorted, all lower case. */
function canonical(key: string): string {
  const parts = key.toLowerCase().split(/\+(?!$)/) // a last '+' is the key itself: 'ctrl++'
  const main = parts.pop()!
  const unknown = parts.find(
    (m) => !(MODIFIERS as readonly string[]).includes(m),
  )
  if (unknown !== undefined)
    throw new Error(
      `panel: keymap: "${key}" has the modifier "${unknown}"; write ${MODIFIERS.join(', ')}`,
    )
  return [...parts.sort(), main].join('+')
}

/**
 * The names this press may go by, most specific first: with every
 * modifier (`ctrl+shift+k`), then, for a printed character, without
 * `shift`, which the character already carries (`?`).
 */
function keysOf(event: KeyboardEvent): string[] {
  const main = event.key === ' ' ? 'space' : event.key.toLowerCase()
  const mods = MODIFIERS.filter((m) => event[`${m}Key`])
  const full = [...mods, main].join('+')
  if (main.length !== 1 || !event.shiftKey) return [full]
  return [full, [...mods.filter((m) => m !== 'shift'), main].join('+')]
}

function hasCommandModifier(event: KeyboardEvent): boolean {
  return event.ctrlKey || event.altKey || event.metaKey
}
