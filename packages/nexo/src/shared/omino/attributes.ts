import { isReadable, readOnce } from './hole'
import { isOwnProp } from './own-props'
import { RawHtml } from './element'
import { escapeHtml } from './html'

/**
 * What the `class` attribute accepts: a string, a list, or an object whose
 * keys are kept when their value is truthy. Falsy values are dropped.
 *
 *   ['btn', `btn-${variant}`, size && `btn-${size}`, { 'btn-disabled': disabled }]
 */
export type ClassValue =
  | string
  | number
  | null
  | undefined
  | boolean
  | readonly ClassValue[]
  | { readonly [name: string]: unknown }
  | (() => ClassValue)
  | { readonly get: () => ClassValue }

// No spaces, quotes, '<', '>', '/', '=' or control characters.
const VALID_ATTRIBUTE = /^[^\s\x00-\x1f"'<>/=]+$/

/** Attributes whose value is a URL the browser loads or follows. */
const URL_ATTRIBUTES = new Set([
  'href',
  'src',
  'action',
  'formaction',
  'poster',
  'cite',
  'data',
  'background',
  'ping',
  'manifest',
  'xlink:href',
])

/** A URL that runs code instead of going somewhere (browsers ignore spaces and tabs in it). */
const SCRIPT_URL = /^(javascript|vbscript):/i

/**
 * The attributes of one element, as HTML. `true` writes a bare attribute
 * (`disabled`); `false`, `null` and `undefined` leave it out. Code is never
 * written into the page: event handlers (`on…`) and `javascript:` URLs are
 * refused with a clear error, and so are objects.
 *
 *   new Attributes().render('a', { href: '/nes', class: ['card', { big: true }] })
 *   // ' href="/nes" class="card big"'
 */
export class Attributes {
  render(tag: string, given: Record<string, unknown>): string {
    const props = { ...given, ...initialValues(tag, given) }
    return Object.entries(props)
      .filter(([name]) => !isOwnProp(name))
      .map(([name, value]) => this.one(tag, name, value))
      .join('')
  }

  private one(tag: string, name: string, given: unknown): string {
    ensureName(tag, name)
    if (/^on/i.test(name)) return handlerOnServer(tag, name, given)
    const raw = readOnce(given) // the server reads a hole once
    const value = documentValue(tag, name, valueOf(tag, name, raw))
    if (value === null || value === undefined || value === false) return ''
    ensureNoScriptUrl(tag, name, value) // handlers were dealt with above
    if (value === true) return ` ${name}`
    ensureText(tag, name, value)
    return ` ${name}="${escapeHtml(String(value))}"`
  }
}

/** Shared with the client renderer: the same names are refused on both sides. */
export function ensureName(tag: string, name: string): void {
  if (VALID_ATTRIBUTE.test(name)) return
  throw new Error(
    `omino: "${name}" on <${tag}> is not an attribute name. Leave out spaces, quotes, control characters, '<', '>', '/' and '='`,
  )
}

/**
 * `on…` on the server: a function (or `{ handleEvent }`) is the
 * browser's, so it's left out and the same JSX renders on both sides; text
 * would be inline JavaScript, refused on both sides.
 */
function handlerOnServer(tag: string, name: string, value: unknown): string {
  if (isAbsent(value)) return ''
  ensureEventName(tag, name)
  if (typeof value !== 'string') return ''
  throw new Error(
    `omino: <${tag} ${name}="…"> would be inline JavaScript: server-rendered HTML carries no event handlers. Pass a function; it runs in the browser`,
  )
}

/** Shared with the client: event names are lowercase, as in HTML. */
export function ensureEventName(tag: string, name: string): void {
  const type = name.slice(2)
  if (type === type.toLowerCase()) return
  throw new Error(
    `omino: <${tag} ${name}> never fires: event names are lowercase, as in HTML. Write on${type.toLowerCase()}`,
  )
}

/** `class` lists and objects, `style` objects; anything else as given. */
function valueOf(tag: string, name: string, raw: unknown): unknown {
  if (name === 'class') return classNames(raw as ClassValue) || null
  if (name === 'style' && isStyleObject(raw)) return styleText(tag, raw) || null
  return raw
}

function isStyleObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * A style object as the attribute's text: CSS's own names (kebab-case);
 * each value maybe a hole, read once; `null`/`false` left out. Shared with
 * the client, for a style hole that returns an object.
 */
export function styleText(tag: string, style: Record<string, unknown>): string {
  const parts: string[] = []
  for (const [property, given] of Object.entries(style)) {
    ensureCssName(tag, property)
    const value = readOnce(given)
    if (isAbsent(value)) continue
    ensureCssValue(tag, property, String(value))
    parts.push(`${property}: ${value}`)
  }
  return parts.join('; ')
}

/**
 * Shared with the client: a value is one declaration's. A `;`, `{` or `}`
 * outside quotes would end it and start another (from a visitor's data,
 * any style at all); inside quotes, or inside an unquoted `url(…)`, it is
 * text, as the `;` of a `url(data:image/png;base64,…)`. Read as CSS's
 * tokenizer reads it: a quote opens a text at any depth; an unquoted
 * `url(` runs to its first `)` not escaped, a `(` or a quote inside it
 * opening nothing; a comment (CSS drops it, and a quote inside it is no
 * quote) and a line break (it ends a quoted text) are refused anywhere,
 * and so is a `\` outside quotes (an escape can write `url` so this
 * reading misses it).
 */
export function ensureCssValue(
  tag: string,
  property: string,
  value: string,
): void {
  const refused = (what: string) =>
    new Error(`omino: <${tag} style={{ ${property} }}> holds ${what}`)
  if (value.includes('/*'))
    throw refused(
      "a comment ('/*'): CSS drops it, so what it hides can end the declaration. Take it out",
    )
  if (/[\n\r\f]/.test(value))
    throw refused(
      'a line break: it ends a quoted text in CSS, so what follows can end the declaration. Take it out, or write it escaped (\\a)',
    )
  let quote = ''
  for (let at = 0; at < value.length; at++) {
    const char = value[at]!
    if (quote) {
      if (char === '\\')
        at++ // an escaped character is just that character
      else if (char === quote) quote = ''
      continue
    }
    UNQUOTED_URL.lastIndex = at
    if (UNQUOTED_URL.test(value)) {
      at = urlEnd(value, UNQUOTED_URL.lastIndex)
      continue
    }
    if (char === '"' || char === "'") quote = char
    else if (char === '\\')
      throw refused(
        "a '\\' outside quotes: CSS reads it as an escape, which can write a url( this check doesn't see. Put that text in quotes",
      )
    else if (char === ';' || char === '{' || char === '}')
      throw refused(
        "a ';', '{' or '}' that would end the declaration and start another. Give each property its own key; inside quotes or url(…) they are fine",
      )
  }
}

/** Where an unquoted `url(` starts: the word `url` alone (not the end of a longer name), `(`, and no quote after the spaces. */
const UNQUOTED_URL = /(?<![\w\u0080-\uffff-])url\([\t ]*(?!["'])/iy

/** The `)` that ends an unquoted `url(` whose text starts at `from`, as CSS reads it: the first one not escaped, else the value's end. */
function urlEnd(value: string, from: number): number {
  for (let at = from; at < value.length; at++) {
    if (value[at] === '\\') at++
    else if (value[at] === ')') return at
  }
  return value.length
}

/** Shared with the client: `fontSize` would be ignored without a word, and a key that is no property's name (from data) could write declarations of its own. */
export function ensureCssName(tag: string, name: string): void {
  if (!name.startsWith('--') && /[A-Z]/.test(name)) {
    const kebab = name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)
    throw new Error(
      `omino: <${tag} style={{ ${name} }}> uses CSS's own names: write '${kebab}'`,
    )
  }
  if (!CSS_PROPERTY_NAME.test(name))
    throw new Error(
      `omino: <${tag} style={{ '${name}' }}> is not a CSS property name: lowercase letters, digits and '-' (a custom property starts with -- and may also hold '_')`,
    )
}

/** A property's name (`font-size`, `-webkit-line-clamp`) or a custom property's (`--brand`, `--Fondo-ñ`). */
const CSS_PROPERTY_NAME = /^(?:-?[a-z][a-z0-9-]*|--[\p{L}\p{N}_-]+)$/u

/**
 * `bind:` on the server: the signal's value now, as the attribute that
 * shows it at first. The browser binds it once it mounts.
 */
function initialValues(tag: string, props: Record<string, unknown>) {
  const read = (name: string) => readOnce(props[`bind:${name}`])
  const initial: Record<string, unknown> = {}
  if ('bind:value' in props && tag === 'input') initial.value = read('value')
  if ('bind:checked' in props) initial.checked = Boolean(read('checked'))
  if ('bind:open' in props) initial.open = Boolean(read('open'))
  if ('bind:group' in props)
    initial.checked = inGroup(read('group'), props.value)
  return initial
}

/** Compared as text, as the browser compares with the input's `value`: a "1" in the signal checks `value={1}`. */
function inGroup(group: unknown, value: unknown): boolean {
  const text = String(value)
  if (Array.isArray(group)) return group.map(String).includes(text)
  return group != null && String(group) === text
}

/** Names whose value the browser reads as HTML: srcdoc's page, and, through prop:, innerHTML and outerHTML. */
const HTML_SINKS = new Set(['srcdoc', 'innerhtml', 'outerhtml'])

/**
 * Shared with the client renderer: what the browser reads as HTML (a
 * `srcdoc` page, a `prop:innerHTML`) takes only HTML marked as trusted
 * with `raw()`, as content does; plain text there (a visitor's) is refused.
 */
export function documentValue(
  tag: string,
  name: string,
  value: unknown,
): unknown {
  if (!HTML_SINKS.has(name.toLowerCase())) return value
  if (value instanceof RawHtml) return value.html
  if (value === null || value === undefined || value === false) return value
  throw new Error(
    `omino: <${tag} ${name}> is read as HTML, so plain text isn't taken there; pass raw(html) for HTML you trust`,
  )
}

/** Shared with the client renderer: a URL that would run code is refused on both sides. */
export function ensureNoScriptUrl(
  tag: string,
  name: string,
  value: unknown,
): void {
  if (!URL_ATTRIBUTES.has(name.toLowerCase())) return
  if (!SCRIPT_URL.test(String(value).replace(/[\s\x00-\x1f]/g, ''))) return
  throw new Error(
    `omino: <${tag} ${name}> holds a script URL, which runs code. Link to a real URL; for markup you fully trust, use raw()`,
  )
}

function ensureText(tag: string, name: string, value: unknown): void {
  if (typeof value !== 'function' && typeof value !== 'object') return
  throw new Error(
    `omino: <${tag} ${name}> must be a string, number or boolean. Turn it into text first (JSON.stringify for data)`,
  )
}

export function classNames(value: ClassValue): string {
  if (!value || value === true) return ''
  if (typeof value === 'string' || typeof value === 'number')
    return String(value).trim()
  if (typeof value === 'function' || isReadable(value))
    return classNames(readOnce(value) as ClassValue) // a hole inside an array: read once here (the client keeps it live)
  if (Array.isArray(value))
    return value.map(classNames).filter(Boolean).join(' ')
  return onNames(value as { readonly [name: string]: unknown })
}

/** `{ active: isActive }`: the names whose value holds. */
function onNames(value: { readonly [name: string]: unknown }): string {
  return Object.entries(value)
    .filter(([, on]) => readOnce(on))
    .map(([name]) => name)
    .join(' ')
}

/** What leaves an attribute out: `null`, `undefined`, `false`. */
function isAbsent(value: unknown): boolean {
  return value === null || value === undefined || value === false
}
