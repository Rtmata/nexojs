import { attach, detach } from './attach'
import type { PanelRegistry } from './registry'

/**
 * Opt-in: `attach` for DOM changed outside bridge. Started
 * explicitly, never at import; connects what's added, and ends what's
 * removed only after it's gone, so a panel gets no exit step (no leave
 * animation); bridge's lifetimes stay the main path.
 */
export function observe(
  root: Element,
  registry: PanelRegistry<any>,
  { signal }: { signal: AbortSignal },
): void {
  if (signal.aborted) return // its abort already happened: nothing would ever disconnect the observer
  attach(root, registry, { signal })
  if (signal.aborted) return // a panel's connect ended it while attaching: no observer to leave behind
  const observer = new MutationObserver((records) =>
    changed(records, registry, signal),
  )
  observer.observe(root, { childList: true, subtree: true })
  signal.addEventListener('abort', () => observer.disconnect(), { once: true })
}

function changed(
  records: MutationRecord[],
  registry: PanelRegistry<any>,
  signal: AbortSignal,
): void {
  for (const record of records) {
    for (const node of record.removedNodes)
      if (node instanceof Element && !node.isConnected) detach(node)
    for (const node of record.addedNodes)
      if (node instanceof Element && node.isConnected)
        attach(node, registry, { signal })
  }
}
