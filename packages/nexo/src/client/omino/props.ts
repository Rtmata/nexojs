import {
  classNames,
  ensureCssName,
  ensureCssValue,
  ensureName,
  documentValue,
  ensureNoScriptUrl,
  styleText,
  type ClassValue,
} from '../../shared/omino/attributes'
import { isHole } from '../../shared/omino/hole'
import { Bindings, rememberGivenValue, type Where } from './bindings'
import type { Holes } from './holes'
import { isEventName, listen } from './listeners'
import type { Motions } from './motions'

/**
 * The properties whose attribute is only the initial value: the
 * standard's own list, written as properties so what shows is the live state.
 */
const LIVE = new Set([
  'value',
  'checked',
  'selected',
  'muted',
  'indeterminate',
  'defaultValue',
  'defaultChecked',
])

const SVG = 'http://www.w3.org/2000/svg'

/** Nexo's own: how the element comes and goes, never attributes. */
const MOTION_PROPS = new Set(['enter', 'exit', 'exit-timeout'])

/**
 * Writes an element's props: as attributes, as the server does, except the
 * live-state list and `prop:…`; `class` and `style` objects key by key;
 * `on…` as listeners. Any value may be a hole.
 */
export class ElementProps {
  private readonly bindings: Bindings

  constructor(
    private readonly holes: Holes,
    private readonly motions: Motions,
  ) {
    this.bindings = new Bindings(holes)
  }

  /**
   * The live state after the rest: a range's `value` would be clipped to
   * the default `max` (100) if written before its own `max`, and rounded to
   * a `step` not set yet. `bind:` last: it reads what the others set
   * (`type`, `contenteditable`).
   */
  apply(el: Element, props: Record<string, unknown>, at: Where) {
    const entries = Object.entries(props)
    const isLive = (name: string) => LIVE.has(name) && el.namespaceURI !== SVG
    for (const [name, value] of entries)
      if (!isBinding(name) && !isLive(name))
        this.applyProp(el, name, value, at.signal)
    for (const [name, value] of entries)
      if (isLive(name))
        this.holes.write(value, (v) => setLive(el, name, v), at.signal)
    const on = props['bind-on'] as string | undefined
    for (const [name, value] of entries)
      if (isBinding(name)) this.bindings.bind(el, name.slice(5), value, on, at)
  }

  private applyProp(
    el: Element,
    name: string,
    value: unknown,
    signal: AbortSignal,
  ) {
    if (isEventName(name)) return listen(el, name, value, signal)
    if (name.startsWith('prop:')) return this.property(el, name, value, signal)
    if (name === 'bind-on') return
    if (MOTION_PROPS.has(name)) return this.motions.set(el, name, value)
    ensureName(el.localName, name)
    if (name === 'class') return this.classes(el, value, signal)
    if (name === 'style') return this.styles(el, value, signal)
    this.holes.write(value, (v) => setAttribute(el, name, v), signal)
  }

  private property(
    el: Element,
    name: string,
    value: unknown,
    signal: AbortSignal,
  ) {
    const key = name.slice('prop:'.length)
    this.holes.write(
      value,
      (v) => ((el as any)[key] = guarded(el, key, v)),
      signal,
    )
  }

  /**
   * A string, function or readable: one hole for the whole attribute. An
   * object: a hole per key, written as a one-entry list, so a name two keys
   * share stays while either is on. An array: each entry its own way
   * (`['btn', { active: isActive }, () => size.get()]`), so nested holes
   * stay live.
   */
  private classes(el: Element, value: unknown, signal: AbortSignal) {
    if (Array.isArray(value)) return this.classList(el, value, signal)
    if (!isPlainObject(value))
      return this.holes.write(
        value,
        (v) => setClass(el, v as ClassValue),
        signal,
      )
    this.classList(el, [value], signal)
  }

  /**
   * Each entry is a hole (an object: one per key); whenever one changes,
   * the whole class list is written again from every entry's current
   * names, so a name two entries share is never lost when one lets go.
   */
  private classList(el: Element, entries: unknown[], signal: AbortSignal) {
    const parts: string[] = entries.map(() => '')
    const write = (i: number, names: string) => {
      parts[i] = names
      setClass(el, parts)
    }
    entries.forEach((entry, i) => this.part(entry, (n) => write(i, n), signal))
  }

  /** One entry's names as they change: an object's keys each on their own hole, anything else one hole. */
  private part(
    entry: unknown,
    changed: (names: string) => void,
    signal: AbortSignal,
  ) {
    if (isPlainObject(entry)) return this.objectPart(entry, changed, signal)
    this.holes.write(entry, (v) => changed(classNames(v as ClassValue)), signal)
  }

  private objectPart(
    entry: Record<string, unknown>,
    changed: (names: string) => void,
    signal: AbortSignal,
  ) {
    const on = new Map<string, boolean>()
    for (const [names, value] of Object.entries(entry))
      this.holes.write(
        value,
        (v) => {
          on.set(names, Boolean(v))
          changed(held(on))
        },
        signal,
      )
  }

  /** An object: CSS's own property names, each value maybe a hole. A hole that returns an object: its text, as the server writes it. */
  private styles(el: Element, value: unknown, signal: AbortSignal) {
    if (!isPlainObject(value))
      return this.holes.write(
        value,
        (v) =>
          setAttribute(
            el,
            'style',
            isPlainObject(v) ? styleText(el.localName, v) : v,
          ),
        signal,
      )
    for (const [property, given] of Object.entries(value))
      this.style(el, property, given, signal)
  }

  private style(
    el: Element,
    property: string,
    value: unknown,
    signal: AbortSignal,
  ) {
    ensureCssName(el.localName, property)
    this.holes.write(value, (v) => setStyle(el, property, v), signal)
  }
}

/** A property gets the same guards its attribute has: no script URL, srcdoc only from raw(). */
function guarded(el: Element, key: string, given: unknown): unknown {
  const value = documentValue(el.localName, key, given)
  if (typeof value === 'string' || value instanceof URL)
    ensureNoScriptUrl(el.localName, key, value) // a URL object becomes its text when assigned
  return value
}

function setAttribute(el: Element, name: string, given: unknown): void {
  const value = documentValue(el.localName, name, given)
  if (value === null || value === undefined || value === false)
    return el.removeAttribute(name)
  if (value === true) return el.setAttribute(name, '')
  ensureText(el, name, value)
  ensureNoScriptUrl(el.localName, name, value)
  el.setAttribute(name, String(value))
}

function setLive(el: Element, name: string, value: unknown): void {
  if (name === 'value') rememberGivenValue(el, value)
  const isText = name === 'value' || name === 'defaultValue'
  ;(el as any)[name] = isText ? String(value ?? '') : Boolean(value)
}

/** The names whose value holds now. */
function held(on: Map<string, boolean>): string {
  return [...on]
    .filter(([, v]) => v)
    .map(([names]) => names)
    .join(' ')
}

function setClass(el: Element, value: ClassValue): void {
  const names = classNames(value)
  if (names) el.setAttribute('class', names)
  else el.removeAttribute('class')
}

/** `!important` is the declaration's priority: `setProperty` takes it apart, and drops the whole value otherwise. */
function setStyle(el: Element, name: string, value: unknown) {
  const style = (el as HTMLElement).style
  if (value === null || value === undefined || value === false)
    return style.removeProperty(name)
  const text = String(value)
  ensureCssValue(el.localName, name, text)
  const important = IMPORTANT.exec(text)
  if (important)
    style.setProperty(name, text.slice(0, important.index), 'important')
  else style.setProperty(name, text)
}

const IMPORTANT = /\s*!\s*important\s*$/i

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    !isHole(value)
  )
}

function ensureText(el: Element, name: string, value: unknown): void {
  if (typeof value !== 'object' && typeof value !== 'function') return
  throw new Error(
    `omino: <${el.localName} ${name}> must be a string, number or boolean. For an object on a web component, write prop:${name}`,
  )
}

function isBinding(name: string): boolean {
  return name.startsWith('bind:')
}
