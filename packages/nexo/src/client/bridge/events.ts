import type { ChangeDetail } from './change'
import type { Loaded } from './loader'

/**
 * What bridge tells the page, as DOM events that bubble, so
 * `document.addEventListener` hears them all. `bridge:fetch`, `bridge:swap`
 * and `bridge:fail` fire on the trigger that started the navigation (the
 * link, the form, the lazy element); `bridge:swapped` on each segment that
 * just arrived, with its lifetime in `detail.signal`; `bridge:leave` on
 * each one about to go, whose listeners may hand `detail.waitUntil(promise)`
 * their exits. Cancelling `bridge:fetch` or `bridge:swap` with
 * `preventDefault()` stops bridge there; the handler owns what happens next
 * (`detail.swap()` does the swap). `bridge:fail` carries the `error` and,
 * once a response arrived, its `page`, final `url` and `status`; cancelling
 * it leaves the page as it is. `bridge:cancel` fires on the trigger whose
 * request a newer one (or the caller's signal) aborted; `bridge:transition`
 * on the trigger as the change of view starts, with `ChangeDetail`. Each
 * event's `detail` is `BridgeEventDetails[name]`.
 */
export interface BridgeEventDetails {
  'bridge:fetch': { url: URL; method: string; targets: string[] }
  'bridge:swap': Loaded & { targets: string[]; swap: () => Element[] }
  'bridge:swapped': { url: URL; name: string | null; signal: AbortSignal }
  'bridge:leave': { waitUntil: (promise: Promise<unknown>) => void }
  /** An error answer (≥ 400) brings its response; a request that failed brings its `error` and `method`, and the response when one came. */
  'bridge:fail': Partial<Loaded> & {
    url: URL
    method?: string
    error?: unknown
    targets?: string[]
  }
  'bridge:cancel': Record<string, never>
  'bridge:transition': ChangeDetail
}

export type EventName = keyof BridgeEventDetails

/** One of bridge's events, as a listener gets it (`addEventListener('bridge:swapped', …)` types it already). */
export type BridgeEvent<N extends EventName> = CustomEvent<
  BridgeEventDetails[N]
>

/**
 * Bridge's events in the platform's map of events by name, so a listener
 * gets each typed: `addEventListener('bridge:swapped', …)`, a panel's
 * `events` map.
 */
declare global {
  interface GlobalEventHandlersEventMap {
    'bridge:fetch': BridgeEvent<'bridge:fetch'>
    'bridge:swap': BridgeEvent<'bridge:swap'>
    'bridge:swapped': BridgeEvent<'bridge:swapped'>
    'bridge:leave': BridgeEvent<'bridge:leave'>
    'bridge:fail': BridgeEvent<'bridge:fail'>
    'bridge:cancel': BridgeEvent<'bridge:cancel'>
    'bridge:transition': BridgeEvent<'bridge:transition'>
  }
}

/** Dispatches the event, its detail as the map declares it; false when a listener cancelled it. */
export function announce<N extends EventName>(
  from: Element,
  name: N,
  detail: GlobalEventHandlersEventMap[N]['detail'],
): boolean {
  return from.dispatchEvent(
    new CustomEvent(name, { detail, bubbles: true, cancelable: true }),
  )
}
