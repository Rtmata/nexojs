import type { Parent } from './nodes'

/**
 * Which parent each node is in (one at a time), and the abort listener
 * that will take it out: `remove` takes that listener off, so the signal
 * of a placement already ended never removes a later one, and a long
 * signal (a level's) doesn't keep one listener per node that came and went.
 */
const placements = new WeakMap<
  object,
  { parent: Parent; signal: AbortSignal; onAbort: () => void }
>()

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
  const { signal } = options
  if (signal.aborted) return
  if (placements.has(child))
    throw new Error(
      'line: this node is already in a group; remove it from there first',
    )
  // A node inside itself is a cycle: drawing and hit tests would never end.
  let above: object | undefined = parent
  while (above) {
    if (above === child)
      throw new Error(
        "line: a node can't go inside itself or inside one of its own children",
      )
    above = placements.get(above)?.parent
  }
  parent.children.push(child)
  const onAbort = () => remove(parent, child)
  signal.addEventListener('abort', onAbort, { once: true })
  placements.set(child, { parent, signal, onAbort })
}

/** Takes `child` out of `parent` now; nothing happens if it isn't there. */
export function remove<N extends object>(parent: Parent<N>, child: N): void {
  const at = parent.children.indexOf(child)
  if (at < 0) return
  parent.children.splice(at, 1)
  const placement = placements.get(child) // none for a node pushed by hand
  placement?.signal.removeEventListener('abort', placement.onAbort)
  placements.delete(child)
}
