import type { Common } from './nodes'

/**
 * How a module hit-tests its own nodes, given to `events` as a value:
 * line walks the tree (event modes, children by `zIndex`, `hitArea`,
 * masks), the module says where a node is and what its shape covers.
 * The probe is whatever the module tests with: a point in 2D (island's
 * `hitTest`), a ray in 3D.
 */
export interface HitTest<Probe = unknown> {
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
    if (node.interactiveChildren) {
      const children = drawnOrder<N>(node)
      for (let i = children.length - 1; i >= 0; i--) {
        const child = children[i]! // the one drawn on top first
        const childMode = interactive(mode) ? mode : child.eventMode // a target's children are tested as it is
        const found = walk(child, childMode, test.toLocal(child, probe))
        if (!found) continue
        if (found.length > 0 || interactive(node.eventMode)) found.push(node)
        return found
      }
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
 * A move's hit, as `hitPath`, and in the same walk every node a global
 * move reaches, as Pixi's `hitTestMoveRecursive`: each target the event
 * modes allow, wherever the pointer is, in the order it reaches them.
 * `dynamic` counts every node walked, hit or not. Once the hit is found,
 * or a shape prunes a node, what is left is only collected (`collect`):
 * no probe is carried into it.
 *
 *   const { path, everyone } = moveHit(stage, 120, 40, hitTest)
 */
export function moveHit<N extends Common>(
  root: N,
  x: number,
  y: number,
  test: HitTest,
): Hit<N> & { readonly everyone: N[] } {
  const everyone: N[] = []
  let dynamic = false
  const walk = (
    node: N,
    mode: Common['eventMode'],
    probe: unknown,
  ): N[] | null => {
    if (prunedByMode(node)) return null
    if (node.eventMode === 'dynamic' || mode === 'dynamic') dynamic = true
    const pruned = prunedByShape(node, probe, test) // nothing under it can be hit, but its targets still move
    let found: N[] | null = null
    if (node.interactiveChildren) {
      const children = drawnOrder<N>(node)
      for (let i = children.length - 1; i >= 0; i--) {
        const child = children[i]! // the one drawn on top first
        const childMode = interactive(mode) ? mode : child.eventMode // a target's children are tested as it is
        if (pruned || found) {
          if (collect(child, childMode, everyone)) dynamic = true // nothing in it can be hit now: only its targets
          continue
        }
        const hit = walk(child, childMode, test.toLocal(child, probe))
        if (hit) found = hit
      }
    }
    if (interactive(node.eventMode)) everyone.push(node)
    if (pruned) return null
    if (found) {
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
  return {
    path: (found ?? []).reverse(),
    dynamic,
    everyone: everyone.reverse(),
  }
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

/**
 * The rest of a move's walk under `node`, once nothing in it can be hit:
 * its targets pushed onto `everyone` as `moveHit` orders them, and whether
 * a `dynamic` node was walked. A walk of its own, without a probe: half
 * the time of one that carries "not tested" through every node.
 */
function collect<N extends Common>(
  node: N,
  mode: Common['eventMode'],
  everyone: N[],
): boolean {
  if (prunedByMode(node)) return false
  let dynamic = node.eventMode === 'dynamic' || mode === 'dynamic'
  if (node.interactiveChildren) {
    const children = drawnOrder<N>(node)
    for (let i = children.length - 1; i >= 0; i--) {
      const child = children[i]!
      const childMode = interactive(mode) ? mode : child.eventMode
      if (collect(child, childMode, everyone)) dynamic = true
    }
  }
  if (interactive(node.eventMode)) everyone.push(node)
  return dynamic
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
  return mask.inverse ? covered : !covered // pruned outside a mask, or inside an inverse one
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

/** A leaf's children: one shared empty list, so walking 100k leaves makes nothing. */
const NONE: readonly Common[] = Object.freeze([])

/** What a node holds, if it holds any: line's `Parent` shape. */
export function childrenOf(node: Common): readonly Common[] {
  const children = (node as { children?: unknown }).children
  return Array.isArray(children) ? children : NONE
}

/**
 * Children in drawing order, bottom first (lower `zIndex`, then added
 * earlier); the pointer meets them from the end. Copied only when a
 * `zIndex` reorders them.
 */
function drawnOrder<N extends Common>(node: Common): readonly N[] {
  const children = childrenOf(node) as readonly N[]
  for (const child of children)
    if (child.zIndex !== 0)
      return [...children].sort((a, b) => a.zIndex - b.zIndex)
  return children
}
