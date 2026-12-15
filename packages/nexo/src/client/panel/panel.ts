import { readParams, type Param, type ParamsOf } from './params'

/** An `events` key's event type: the word before the first space (`'click .next'` → `click`). */
type TypeOf<K extends string> = K extends `${infer T} ${string}` ? T : K

/**
 * The event a key's handler gets: by its type's name in `HTMLElementEventMap`,
 * the platform's events and those declared in `GlobalEventHandlersEventMap`
 * (every built-in panel's `<panel>:<verb>`, bridge's); any other name, `Event`.
 */
type EventOf<K extends string> =
  TypeOf<K> extends keyof HTMLElementEventMap
    ? HTMLElementEventMap[TypeOf<K>]
    : Event

/**
 * A handler in the `events` map: the event (typed by the name in its key
 * `K`), what `connect` returned, the element the selector matched.
 */
export type EventHandler<C, K extends string = string> = (
  event: EventOf<K>,
  ctx: C,
  matched: Element,
) => unknown

/** Each key's handler, typed by that key. */
type Events<C, E> = { [K in keyof E & string]: EventHandler<C, K> }

type Schema = Record<string, Param<unknown>>

/** Free code when the panel connects; what it returns is `ctx` for the handlers. */
type Connect<S extends Schema, C> = (
  el: Element,
  params: ParamsOf<S>,
  run: { signal: AbortSignal },
) => C

/**
 * A panel's options. Only `connect` makes a `ctx`, so a panel that declares
 * one (a `C` other than `void`) must have `connect`: no handler gets a `ctx`
 * nobody made.
 */
export type PanelOptions<S extends Schema, C, E = {}> = {
  /** Typed params, read from `data-<panel>-<key>`. */
  params?: S
  /** `'click .next': (e, ctx) => …` — declarative, so it can be inspected; each `e` is typed by its key's event name. */
  events?: E & Events<C, E>
} & ([C] extends [void]
  ? { connect?: Connect<S, C> }
  : { connect: Connect<S, C> })

/** What a panel is: the same shape as `ref`, plus its typed form. */
export interface Panel<S extends Schema> {
  /** Connect with the params' defaults. */
  (el: Element, run: { signal: AbortSignal }): void
  /** Already-typed params, no parsing: `ref={gallery.with({ start: 2 })}`. */
  with(
    params: Partial<ParamsOf<S>>,
  ): (el: Element, run: { signal: AbortSignal }) => void
}

/** What `attach` and `registry` need of a panel, kept out of its public shape. */
export interface PanelInside {
  /** Params from the markup's `data-<name>-<key>`. */
  fromMarkup(el: Element, name: string, run: { signal: AbortSignal }): void
  readonly params: Schema
}

const insides = new WeakMap<Function, PanelInside>()

/** A panel's inside; a function `panel()` didn't make has none. */
export function insideOf(found: unknown): PanelInside | undefined {
  return typeof found === 'function' ? insides.get(found) : undefined
}

/** Names declared with a `detail` (a `CustomEvent`) in `GlobalEventHandlersEventMap`: the ones `emit` sends. */
type CustomEventName = {
  [
    K in keyof GlobalEventHandlersEventMap
  ]: GlobalEventHandlersEventMap[K] extends CustomEvent ? K : never
}[keyof GlobalEventHandlersEventMap]

/** The `detail` an event of that name is declared with. */
type DetailOf<K extends CustomEventName> =
  GlobalEventHandlersEventMap[K] extends CustomEvent<infer D> ? D : never

/**
 * A panel's own event, `<panel>:<verb>`, as bridge's (`bridge:swap`):
 * it bubbles from `el` with its facts in `detail`. Its name and detail are
 * declared in `GlobalEventHandlersEventMap`, next to the panel, so
 * listeners get them typed (`addEventListener`, an `events` map) and
 * `emit` refuses a name nobody declared or a detail of another shape. An
 * event with nothing to say is declared `CustomEvent<null>` and sent with
 * `null`.
 *
 *   declare global {
 *     interface GlobalEventHandlersEventMap {
 *       'gallery:change': CustomEvent<{ index: number }>
 *     }
 *   }
 *   emit(el, 'gallery:change', { index: 2 })
 */
export function emit<K extends CustomEventName>(
  el: Element,
  name: K,
  detail: DetailOf<K>,
): void {
  el.dispatchEvent(new CustomEvent(name, { bubbles: true, detail }))
}

/**
 * A behavior for markup that's already there: params, an events map
 * and free code, as one plain function of `(el, { signal })`. Works without
 * signals; everything it adds ends with `signal`.
 *
 *   import * as param from '@nexoamigos/nexo/panel/params' // a namespace
 *
 *   const gallery = panel({
 *     params: { start: param.number(0) },
 *     connect: (el, { start }) => ({ index: start }),
 *     events: { 'click .next': (e, ctx) => show(++ctx.index) },
 *   })
 */
/* @__NO_SIDE_EFFECTS__ */
export function panel<S extends Schema = {}, C = void, E = {}>(
  options: PanelOptions<S, C, E>,
): Panel<S> {
  const schema = (options.params ?? {}) as S
  const connect: Connect<S, C> | undefined = options.connect
  // Read once, where the panel is written: a key that can't work throws here.
  // Each handler is typed by its key's event: only that event's listener calls it.
  const events = byType(
    (options.events ?? {}) as Record<string, EventHandler<C>>,
  )

  // Three ways its params come: the defaults, given in code, or read from markup
  const withDefaults = (el: Element, { signal }: { signal: AbortSignal }) =>
    connectPanel(connect, events, el, readDefaults(schema), signal)
  insides.set(withDefaults, {
    fromMarkup: (el, name, { signal }) =>
      connectPanel(connect, events, el, readParams(schema, name, el), signal),
    params: schema,
  })
  return Object.assign(withDefaults, {
    // an `undefined` value is "not given": the default stands
    with:
      (given: Partial<ParamsOf<S>>) =>
      (el: Element, { signal }: { signal: AbortSignal }) =>
        connectPanel(
          connect,
          events,
          el,
          { ...readDefaults(schema), ...defined(given) },
          signal,
        ),
  })
}

export function defined<T extends object>(values: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(values).filter(([, v]) => v !== undefined),
  ) as Partial<T>
}

/** Every param's fallback: a parser given no attribute. */
function readDefaults<S extends Schema>(schema: S): ParamsOf<S> {
  const params: Record<string, unknown> = {}
  for (const [key, parser] of Object.entries(schema))
    params[key] = parser.parse(null, key)
  return params as ParamsOf<S>
}

/**
 * Events that don't bubble. On the panel's element itself they are heard
 * as any other; with a selector they would never reach it from below, so
 * that key is a mistake. The list is only for saying so: nothing is
 * rewritten or listened to in another phase. It isn't every such event:
 * one missing here passes and its handler is never called, so add it.
 */
const NON_BUBBLING = new Set([
  'focus',
  'blur',
  'mouseenter',
  'mouseleave',
  'pointerenter',
  'pointerleave',
  'load',
  'error',
  'scroll',
  'invalid',
  'toggle',
  'beforetoggle',
  'command',
  'scrollend',
  'loadend',
  'progress',
  'abort',
  'cancel',
  'close',
  'resize',
  // media
  'play',
  'playing',
  'pause',
  'ended',
  'timeupdate',
  'durationchange',
  'volumechange',
  'ratechange',
  'seeking',
  'seeked',
  'waiting',
  'stalled',
  'suspend',
  'emptied',
  'loadstart',
  'loadedmetadata',
  'loadeddata',
  'canplay',
  'canplaythrough',
])

/** The bubbling event to suggest instead, when there is one. */
const BUBBLING_TWIN: Record<string, string> = {
  focus: 'focusin',
  blur: 'focusout',
}

/** One handler of an event type: its selector (`''` = the panel's element) and the handler. */
type Entry<C> = { selector: string; handler: EventHandler<C> }

/** One panel on one element: `connect` runs, then one listener per event type on `el`. */
function connectPanel<S extends Schema, C>(
  connect: Connect<S, C> | undefined,
  events: Map<string, Entry<C>[]>,
  el: Element,
  params: ParamsOf<S>,
  signal: AbortSignal,
): void {
  if (signal.aborted) return // over before it began: nothing to connect, nothing to end later
  const ctx = connect?.(el, params, { signal }) as C // no connect only when C is void: PanelOptions says so
  for (const [type, entries] of events) {
    const listener = (event: Event) => {
      for (const { selector, handler } of entries) {
        // One handler's error never silences the next entry for the same event
        try {
          // Delegation: the closest match from the target, never past `el`; no selector is `el` itself
          const matched = selector
            ? closestInside(event.target, selector, el)
            : el
          if (matched) handler(event, ctx, matched)
        } catch (error) {
          reportError(error)
        }
      }
    }
    el.addEventListener(type, listener, { signal })
  }
}

/** `'click .next'` → `click` and `.next`: only the first space ends the type, the selector stays as written. */
function byType<C>(
  events: Record<string, EventHandler<C>>,
): Map<string, Entry<C>[]> {
  const types = new Map<string, Entry<C>[]>()
  for (const [key, handler] of Object.entries(events)) {
    const written = key.trim()
    const space = written.search(/\s/)
    const type = space === -1 ? written : written.slice(0, space)
    const selector = space === -1 ? '' : written.slice(space).trim()
    if (selector && NON_BUBBLING.has(type)) throw unheard(written, type)
    if (selector && unreadable(selector))
      throw new Error(
        `panel: '${written}': "${selector}" isn't a CSS selector the browser can read; fix it`,
      )
    const entries = types.get(type) ?? []
    types.set(type, [...entries, { selector, handler }])
  }
  return types
}

/** In the browser, a selector its engine can't read. Without a document (the server) it isn't checked. */
function unreadable(selector: string): boolean {
  const document = globalThis.document
  if (!document) return false
  try {
    document.createDocumentFragment().querySelector(selector)
    return false
  } catch {
    return true
  }
}

/** A key whose event can't bubble up to the panel's element from its selector. */
function unheard(key: string, type: string): Error {
  const twin = BUBBLING_TWIN[type]
  const fix = twin
    ? `write '${key.replace(type, twin)}'`
    : 'listen to it in connect, on the element itself'
  return new Error(
    `panel: '${key}': ${type} doesn't bubble, so a selector can't catch it from below; ${fix}`,
  )
}

/** The closest match from the event's target up to `root`, never past it. */
function closestInside(
  target: EventTarget | null,
  selector: string,
  root: Element,
): Element | null {
  const start =
    target instanceof Element
      ? target
      : ((target as Node | null)?.parentElement ?? null)
  const matched = start?.closest(selector) ?? null
  return matched && root.contains(matched) ? matched : null
}
