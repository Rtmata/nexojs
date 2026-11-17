import type { Common } from './nodes'

/**
 * How a module hit-tests its own nodes, given to `events` as a value:
 * line walks the tree (event modes, children by `zIndex`, `hitArea`,
 * masks), the module says where a node is and what its shape covers.
 * The probe is whatever the module tests with: a point in 2D (island's
 * `hitTest`), a ray in 3D.
 */
export interface HitTest<Probe = any> {
  /** The pointer at (x, y), in scene pixels, as a probe in the space above the root. */
  fromPointer(x: number, y: number): Probe
  /** A probe in the space `node` sits in, carried into `node`'s own space. */
  toLocal(node: Common, probe: Probe): Probe
  /**
   * A probe in `node`'s own space, carried into the own space of
   * `node`'s mask's node, to test it as a mask: apart from `toLocal`
   * because a mask may be drawn otherwise than in its own place (island's
   * stencil masks skip `cacheAsTexture`), and the same node may be both.
   */
  toMask(node: Common, probe: Probe): Probe
  /** Whether the probe, in `node`'s own space, is on `node`'s own shape (not its children's). */
  contains(node: Common, probe: Probe): boolean
  /** The probe as a point in the space it is in: what `hitArea` and `getLocalPosition` read. */
  toPoint(probe: Probe): readonly [number, number]
}

/** What a pointer hit: the path from the root to the target, and whether a `dynamic` node was passed. */
export interface Hit<N> {
  /** Root first, the target last; empty when nothing interactive is under the pointer. */
  readonly path: N[]
  readonly dynamic: boolean
}

/**
 * What the pointer at (x, y) hits under `root`, as Pixi's
 * `EventBoundary.hitTestRecursive`: the topmost node whose event mode
 * makes it a target, its children first, then the node itself.
 *
 *   hitPath(stage, 120, 40, hitTest).path.at(-1) // the target, if any
 */
export function hitPath<N extends Common>(
  root: N,
  x: number,
  y: number,
  test: HitTest,
): Hit<N> {
  const seen = { dynamic: false }
  const walk = (
    node: N,
    mode: Common['eventMode'],
    probe: unknown,
  ): N[] | null => {
    if (prunedByMode(node) || prunedByShape(node, probe, test)) return null
    if (node.eventMode === 'dynamic' || mode === 'dynamic') seen.dynamic = true
    if (node.interactiveChildren)
      for (const child of topFirst<N>(node)) {
        const childMode = interactive(mode) ? mode : child.eventMode // a target's children are tested as it is
        const found = walk(child, childMode, test.toLocal(child, probe))
        if (!found) continue
        if (found.length > 0 || interactive(node.eventMode)) found.push(node)
        return found
      }
    if (!interactive(mode) || !touches(node, probe, test)) return null
    return interactive(node.eventMode) ? [node] : [] // hit, but not a target: its parent may be
  }
  const found = walk(
    root,
    root.eventMode,
    test.toLocal(root, test.fromPointer(x, y)),
  )
  return { path: (found ?? []).reverse(), dynamic: seen.dynamic }
}

/**
 * Every node a global move reaches, in the order it reaches them, as
 * Pixi's `hitTestMoveRecursive` collects them: each target the event
 * modes allow, wherever the pointer is; and whether one is `dynamic`.
 */
export function moveTargets<N extends Common>(
  root: N,
): { readonly nodes: N[]; readonly dynamic: boolean } {
  const [found, seen] = [[] as N[], { dynamic: false }]
  const walk = (node: N, mode: Common['eventMode']) => {
    if (prunedByMode(node)) return
    if (node.eventMode === 'dynamic' || mode === 'dynamic') seen.dynamic = true
    if (node.interactiveChildren)
      for (const child of topFirst<N>(node))
        walk(child, interactive(mode) ? mode : child.eventMode)
    if (interactive(node.eventMode)) found.push(node)
  }
  walk(root, root.eventMode)
  return { nodes: found.reverse(), dynamic: seen.dynamic }
}

/**
 * Where the scene point (x, y) is in `node`'s own space, carried down
 * from `root` by the module's hit test. `node` must be under `root`.
 */
export function localPoint(
  root: Common,
  node: Common,
  [x, y]: readonly [number, number],
  test: HitTest,
): readonly [number, number] {
  const path = pathTo(root, node)
  if (!path)
    throw new Error(
      "line: getLocalPosition takes a node under the root events reads; this one isn't there",
    )
  let probe = test.fromPointer(x, y)
  for (const step of path) probe = test.toLocal(step, probe)
  return test.toPoint(probe)
}

/** The nodes from `root` down to `node`, both included, or null if it isn't under it. */
function pathTo(root: Common, node: Common): Common[] | null {
  if (root === node) return [root]
  for (const child of childrenOf(root)) {
    const below = pathTo(child, node)
    if (below) return [root, ...below]
  }
  return null
}

/** Pixi's `_interactivePrune`: hidden, `none`, or `passive` with its children closed. */
function prunedByMode(node: Common): boolean {
  if (!node.visible || node.eventMode === 'none') return true
  return node.eventMode === 'passive' && !node.interactiveChildren
}

/** Pixi's `hitPruneFn`: outside its `hitArea`, or where its mask hides it. */
function prunedByShape(node: Common, probe: unknown, test: HitTest): boolean {
  if (node.hitArea && !node.hitArea.contains(...test.toPoint(probe)))
    return true
  const mask = node.mask
  if (!mask) return false
  const covered = covers(mask.node, test.toMask(node, probe), test)
  return covered === !!mask.inverse
}

/** Whether a mask node, or any visible node in it, has the probe on its shape. */
function covers(node: Common, probe: unknown, test: HitTest): boolean {
  if (!node.visible) return false
  if (touches(node, probe, test)) return true
  return childrenOf(node).some((child) =>
    covers(child, test.toLocal(child, probe), test),
  )
}

/** On its `hitArea` when it has one (Pixi's `hitTestFn`), else on its own shape. */
function touches(node: Common, probe: unknown, test: HitTest): boolean {
  if (node.hitArea) return node.hitArea.contains(...test.toPoint(probe))
  return test.contains(node, probe)
}

function interactive(mode: Common['eventMode']): boolean {
  return mode === 'static' || mode === 'dynamic'
}

/** What a node holds, if it holds any: line's `Parent` shape. */
export function childrenOf(node: Common): readonly Common[] {
  const children = (node as { children?: unknown }).children
  return Array.isArray(children) ? children : []
}

/** Children the way the pointer meets them: the one drawn on top first (higher `zIndex`, then added later). */
function topFirst<N extends Common>(node: Common): N[] {
  const children = childrenOf(node) as N[]
  const drawn = children.some((c) => c.zIndex !== 0)
    ? [...children].sort((a, b) => a.zIndex - b.zIndex)
    : children
  return [...drawn].reverse()
}
