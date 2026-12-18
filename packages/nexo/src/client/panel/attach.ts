import { insideOf, type Panel, type PanelInside } from './panel'
import { PanelRegistry } from './registry'
import { PANEL_ATTRIBUTE } from './vocabulary'

export { PANEL_ATTRIBUTE }

/** Panels by the name markup uses (`data-panel="gallery tabs"`): what a `registry()` holds. */
type PanelsByName = Record<string, Panel<any>>

/** Who is connected, so `attach` is idempotent per element and `observe` can end them. */
const connected = new WeakMap<Element, Map<string, AbortController>>()

/**
 * Connect every `data-panel` in `root` (itself included), each with a child
 * of `signal`. Explicit, no observer: call it on load and for
 * each arrival (`arrivals` from bridge). An element already connected
 * to a panel isn't connected again while that connection lives. A panel
 * that throws is reported (`reportError`) and skipped: the rest connect.
 */
export function attach(
  root: Element,
  registry: PanelRegistry<any>,
  { signal }: { signal: AbortSignal },
): void {
  if (!(registry instanceof PanelRegistry))
    throw new Error(
      'panel: attach takes the registry the markup names: attach(root, registry({ gallery, tabs }), { signal })',
    )
  const panels = registry.panels
  for (const el of withPanels(root))
    for (const name of namesOf(el)) connectOnce(el, name, panels, signal)
}

function withPanels(root: Element): Element[] {
  const inside = [...root.querySelectorAll(`[${PANEL_ATTRIBUTE}]`)]
  return root.hasAttribute(PANEL_ATTRIBUTE) ? [root, ...inside] : inside
}

function namesOf(el: Element): string[] {
  return (el.getAttribute(PANEL_ATTRIBUTE) ?? '').split(/\s+/).filter(Boolean)
}

function connectOnce(
  el: Element,
  name: string,
  panels: PanelsByName,
  signal: AbortSignal,
): void {
  const live = connected.get(el) ?? new Map<string, AbortController>()
  if (live.get(name)?.signal.aborted === false) return
  const controller = childOf(signal)
  if (controller.signal.aborted) return // the owner is gone already: connecting would never end
  // Registered before it runs, so an attach from inside its own connect finds it connected
  live.set(name, controller)
  connected.set(el, live)
  const ok = tryConnect(el, name, panels, controller)
  // Only its own entry: a reconnect during this failed connect may have taken the name
  if (!ok && live.get(name) === controller) live.delete(name)
}

/**
 * A panel that throws (a bad param, the wrong element) is reported as an
 * uncaught error naming it, what it had already added ends with its
 * controller, and the other panels of the page still connect.
 */
function tryConnect(
  el: Element,
  name: string,
  panels: PanelsByName,
  controller: AbortController,
): boolean {
  try {
    const run = { signal: controller.signal }
    panelNamed(panels, name, el).fromMarkup(el, name, run)
    return true
  } catch (error) {
    controller.abort(error)
    reportError(error)
    return false
  }
}

function panelNamed(
  panels: PanelsByName,
  name: string,
  el: Element,
): PanelInside {
  const inside = insideOf(panels[name])
  if (inside) return inside
  throw new Error(
    `panel: <${el.localName} data-panel="${name}"> names no panel in the registry`,
  )
}

function childOf(signal: AbortSignal): AbortController {
  const controller = new AbortController()
  if (signal.aborted) controller.abort(signal.reason)
  signal.addEventListener('abort', () => controller.abort(signal.reason), {
    once: true,
    signal: controller.signal,
  })
  return controller
}

/**
 * For `observe`: the panels of a removed element (and inside it) end. Every
 * element is looked at, not only those still named in `data-panel`: one
 * whose attribute was taken off after it connected is still connected.
 */
export function detach(root: Element): void {
  for (const el of [root, ...root.querySelectorAll('*')])
    for (const controller of connected.get(el)?.values() ?? [])
      controller.abort()
}
