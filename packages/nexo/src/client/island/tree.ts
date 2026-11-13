import type { Group, Node } from './nodes'

/** Which group each node is in: a node is in one group at a time. */
const parents = new WeakMap<Node, Group>()

/**
 * Puts `child` in `parent` until `signal` aborts (or `remove`). A node
 * already in a group must leave it first: it would be drawn twice.
 *
 *   add(stage, ship, { signal })
 */
export function add(
  parent: Group,
  child: Node,
  options: { readonly signal: AbortSignal },
): void {
  if (options.signal.aborted) return
  if (parents.has(child))
    throw new Error(
      'island: this node is already in a group; remove it from there first',
    )
  parent.children.push(child)
  parents.set(child, parent)
  options.signal.addEventListener('abort', () => remove(parent, child), {
    once: true,
  })
}

/** Takes `child` out of `parent` now; nothing happens if it isn't there. */
export function remove(parent: Group, child: Node): void {
  const at = parent.children.indexOf(child)
  if (at < 0) return
  parent.children.splice(at, 1)
  parents.delete(child)
}
