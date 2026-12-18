import type { ListenerKey, SceneEvent, SceneEventType } from './events'
import type { Common } from './nodes'

/**
 * Puts `handler` in `node.listeners` for `type` until `signal` aborts,
 * any module's node; with `capture`, under `<type>capture`, for the
 * capture phase (global moves have none). There is no `off`: the signal
 * takes it out, and the node's `listeners` show what is there.
 *
 *   on(coin, 'pointertap', (event) => collect(event.currentTarget), { signal })
 */
export function on<N extends Common = Common>(
  node: Pick<Common, 'listeners'>,
  type: SceneEventType,
  handler: (event: SceneEvent<N>) => void,
  options: { readonly signal: AbortSignal; readonly capture?: boolean },
): void {
  if (options.capture && type.startsWith('global'))
    throw new Error(
      `line: ${type} has no capture phase; every target gets it once, so leave capture out`,
    )
  if (options.signal.aborted) return
  const key = (options.capture ? `${type}capture` : type) as ListenerKey
  // The only cast: listeners keep handlers for any node, and this one only
  // ever gets events whose nodes are under this node's root, which the
  // caller declares as N.
  const stored = handler as (event: SceneEvent) => void
  ;(node.listeners[key] ??= []).push(stored)
  const remove = () => {
    const handlers = node.listeners[key]
    const at = handlers?.indexOf(stored) ?? -1
    if (at >= 0) handlers!.splice(at, 1)
    if (handlers?.length === 0) delete node.listeners[key]
  }
  options.signal.addEventListener('abort', remove, { once: true })
}
