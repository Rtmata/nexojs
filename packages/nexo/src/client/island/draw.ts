import type { QuadBackend } from './backend'
import { apply, local, times, type Matrix } from './matrix'
import type { Graphics } from './graphics'
import type { Node } from './nodes'
import { meshesOf } from './vector/mesh'
import { cornersOf, piecesOf, type Leaf } from './shapes'
import { stripOf, type FlatTriangles } from './strip'
import type { PathStrip, Triangles } from './triangles'

/** What draws scenes: the backend's functions, and the batch it made once. */
export interface Renderer {
  readonly backend: QuadBackend<any, any, any>
  readonly batch: unknown
  /** Real pixels per scene pixel: the scene is written in CSS pixels. */
  readonly resolution: number
}

export interface RendererOptions<Gpu> {
  readonly signal: AbortSignal
  /** The GPU library's functions, as a value: `import * as cable from '@nexoamigos/nexo/cable'`. */
  readonly backend: QuadBackend<Gpu, any, any>
  /** Real pixels per scene pixel: `devicePixelRatio` on a HiDPI screen (with cable's `fitCanvas`); 1 by default. */
  readonly resolution?: number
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
  return {
    backend,
    batch,
    resolution: checkedResolution(options.resolution ?? 1),
  }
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
  const r = view.resolution
  visit(view, node, [r, 0, 0, r, 0, 0], 1) // the scene in CSS pixels, drawn in real ones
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
  if (node.kind === 'graphics') return drawGraphics(view, node, world, alpha)
  if (node.kind === 'triangles' || node.kind === 'pathStrip')
    return drawMesh(view, node, world, alpha)
  if (node.kind !== 'group') return drawLeaf(view, node, world, alpha)
  for (const child of byZ(node.children)) visit(view, child, world, alpha)
}

/** Higher z later (on top); a stable sort keeps the order they were added in. */
function byZ(children: readonly Node[]): readonly Node[] {
  return children.some((c) => c.z !== 0)
    ? [...children].sort((a, b) => a.z - b.z)
    : children
}

function drawLeaf(
  view: Renderer,
  node: Leaf,
  world: Matrix,
  alpha: number,
): void {
  if (alpha <= 0) return
  const tint = [alpha, alpha, alpha, alpha] as const
  for (const { rect, uv } of piecesOf(node)) {
    const corners = cornersOf(rect, world)
    view.backend.addQuad(view.batch, node.texture, { corners, uv, tint })
  }
}

/** Each fill and stroke as triangles in the node's colour, moved to the surface. */
function drawGraphics(
  view: Renderer,
  node: Graphics,
  world: Matrix,
  alpha: number,
): void {
  if (alpha <= 0) return
  for (const { positions, color } of meshesOf(node, scaleOf(world))) {
    const tint = color.map((c) => c * alpha) as [number, number, number, number]
    view.backend.addTriangles(view.batch, null, {
      positions: moved(positions, world),
      tint,
    })
  }
}

/** How much the transform grows a length on screen: the square root of its area factor. */
function scaleOf([a, b, c, d]: Matrix): number {
  return Math.sqrt(Math.abs(a * d - b * c))
}

function moved(positions: readonly number[], world: Matrix): number[] {
  const out = new Array<number>(positions.length)
  for (let i = 0; i < positions.length; i += 2)
    [out[i], out[i + 1]] = apply(world, positions[i]!, positions[i + 1]!)
  return out
}

/** Textured triangles (a mesh, a bendable, a path strip), moved to the surface. */
function drawMesh(
  view: Renderer,
  node: Triangles | PathStrip,
  world: Matrix,
  alpha: number,
): void {
  if (alpha <= 0) return
  const { positions, uvs } = flat(node)
  if (positions.length === 0) return
  const tint = [alpha, alpha, alpha, alpha] as const
  const triangles = { positions: moved(positions, world), uvs, tint }
  view.backend.addTriangles(view.batch, node.texture, triangles)
}

/** Every triangle's three points in a row: indices expanded, a path strip built. */
function flat(node: Triangles | PathStrip): FlatTriangles {
  if (node.kind === 'pathStrip') return stripOf(node)
  if (!node.indices) return { positions: node.positions, uvs: node.uvs }
  const [positions, uvs] = [[] as number[], [] as number[]]
  for (const i of node.indices) {
    positions.push(node.positions[i * 2]!, node.positions[i * 2 + 1]!)
    uvs.push(node.uvs[i * 2]!, node.uvs[i * 2 + 1]!)
  }
  return { positions, uvs }
}

function checkedResolution(resolution: number): number {
  if (Number.isFinite(resolution) && resolution > 0) return resolution
  throw new RangeError(
    `island: resolution is ${resolution}; it's a number above 0, such as devicePixelRatio`,
  )
}
