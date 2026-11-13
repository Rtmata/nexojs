import type { QuadBackend } from './backend'
import { apply, IDENTITY, local, times, type Matrix } from './matrix'
import type { Node, Sprite } from './nodes'

/** What draws scenes: the backend's functions, and the batch it made once. */
export interface Renderer {
  readonly backend: QuadBackend<any, any, any>
  readonly batch: unknown
}

export interface RendererOptions<Gpu> {
  readonly signal: AbortSignal
  /** The GPU library's functions, as a value: `import * as cable from '@nexoamigos/nexo/cable'`. */
  readonly backend: QuadBackend<Gpu, any, any>
  /** Quads drawn per call at most: 10 000 by default. */
  readonly capacity?: number
}

/**
 * What draws scenes on `gpu`, until `signal` aborts. island imports no GPU
 * library: the one it draws with arrives here, as a value.
 *
 *   import * as cable from '@nexoamigos/nexo/cable'
 *   const view = renderer(gpu, { signal, backend: cable })
 */
export function renderer<Gpu>(
  gpu: Gpu,
  options: RendererOptions<Gpu>,
): Renderer {
  const { backend, signal } = options
  const batch = backend.batch(gpu, {
    capacity: options.capacity ?? 10_000,
    signal,
  })
  return { backend, batch }
}

/**
 * Draws `node` and everything in it, in order: siblings by `z`, a
 * transform and alpha passed down the tree. Clearing is yours (cable's
 * `clear`). As few draw calls as the textures allow.
 *
 *   draw(view, stage)
 */
export function draw(
  view: Renderer,
  node: Node,
  options: { readonly target?: unknown } = {},
): void {
  visit(view, node, IDENTITY, 1)
  view.backend.flush(view.batch, options)
}

function visit(
  view: Renderer,
  node: Node,
  parent: Matrix,
  parentAlpha: number,
): void {
  if (!node.visible) return
  const world = times(parent, local(node))
  const alpha = parentAlpha * node.alpha
  if (node.kind === 'sprite') return drawSprite(view, node, world, alpha)
  for (const child of byZ(node.children)) visit(view, child, world, alpha)
}

/** Higher z later (on top); a stable sort keeps the order they were added in. */
function byZ(children: readonly Node[]): readonly Node[] {
  return children.some((c) => c.z !== 0)
    ? [...children].sort((a, b) => a.z - b.z)
    : children
}

function drawSprite(
  view: Renderer,
  node: Sprite,
  world: Matrix,
  alpha: number,
): void {
  if (alpha <= 0) return
  const tint = [alpha, alpha, alpha, alpha] as const
  view.backend.addQuad(view.batch, node.texture, {
    corners: cornersOf(node, world),
    tint,
  })
}

/** The four corners, top-left first, around the pivot, in surface pixels. */
export function cornersOf(node: Sprite, world: Matrix): number[] {
  const [left, top] = [
    -node.pivot[0] * node.width,
    -node.pivot[1] * node.height,
  ]
  const [right, bottom] = [left + node.width, top + node.height]
  const local = [left, top, right, top, right, bottom, left, bottom]
  return [0, 1, 2, 3].flatMap((i) =>
    apply(world, local[i * 2]!, local[i * 2 + 1]!),
  )
}
