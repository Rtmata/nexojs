import type { Parent } from './nodes'

/** Which parent each node is in: a node is in one at a time. */
const parents = new WeakMap<object, Parent>()

/**
 * Puts `child` in `parent` until `signal` aborts (or `remove`). Any
 * module's nodes: a 2D group, a 3D one. A node already in a parent must
 * leave it first: it would be drawn twice.
 *
 *   add(stage, ship, { signal })
 */
export function add<N extends object>(
  parent: Parent<N>,
  child: N,
  options: { readonly signal: AbortSignal },
): void {
  if (options.signal.aborted) return
  if (parents.has(child))
    throw new Error(
      'line: this node is already in a group; remove it from there first',
    )
  parent.children.push(child)
  parents.set(child, parent)
  options.signal.addEventListener('abort', () => remove(parent, child), {
    once: true,
  })
}

/** Takes `child` out of `parent` now; nothing happens if it isn't there. */
export function remove<N extends object>(parent: Parent<N>, child: N): void {
  const at = parent.children.indexOf(child)
  if (at < 0) return
  parent.children.splice(at, 1)
  parents.delete(child)
}
