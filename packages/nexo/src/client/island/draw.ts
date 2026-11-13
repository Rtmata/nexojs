import {
  batchFor,
  drawActive,
  drawingOf,
  type Drawing,
  type Renderer,
} from './renderer'
import type { StencilStep } from './backend'
import { drawBitmapText, drawText } from './text-draw'
import { apply, local, times, type Matrix } from './matrix'
import type { Graphics } from './graphics'
import type { BlendMode, Mask, Node } from './nodes'
import { meshesOf } from './vector/mesh'
import { cornersOf, piecesOf, type Leaf } from './shapes'
import { stripOf, type FlatTriangles } from './strip'
import type { PathStrip, Triangles } from './triangles'

/**
 * Draws `node` and everything in it, in order: siblings by `zIndex`, a
 * transform and alpha passed down the tree. Clearing is yours (cable's
 * `clear`). As few draw calls as the textures allow.
 *
 *   draw(view, stage)
 */
export function draw(
  renderer: Renderer,
  node: Node,
  options: { readonly target?: unknown } = {},
): void {
  const view = drawingOf(renderer)
  const r = view.resolution
  view.target = options.target
  visit(view, node, [r, 0, 0, r, 0, 0], 1, 'normal') // the scene in CSS pixels, drawn in real ones
  drawActive(view)
  Object.assign(view, { active: null, level: 0, inverted: 0 })
}

function visit(
  view: Drawing,
  node: Node,
  parent: Matrix,
  parentAlpha: number,
  parentBlend: Exclude<BlendMode, 'inherit'>,
): void {
  if (!node.visible) return
  const world = times(parent, local(node))
  const blend = node.blendMode === 'inherit' ? parentBlend : node.blendMode
  const inside = () =>
    drawNode(view, node, world, parentAlpha * node.alpha, blend)
  if (node.mask && !view.masking) masked(view, node.mask, world, inside)
  else inside()
}

/** A leaf with its blend and the mask state now; a group's children in zIndex order. */
function drawNode(
  view: Drawing,
  node: Node,
  world: Matrix,
  alpha: number,
  blend: Exclude<BlendMode, 'inherit'>,
): void {
  if (node.kind === 'group') {
    for (const child of byZ(node.children))
      visit(view, child, world, alpha, blend)
    return
  }
  view.wanted = {
    blend: view.masking ? 'normal' : blend,
    stencil: stencilNow(view),
  }
  DRAWERS[node.kind](view, node as never, world, alpha)
}

/** Writing a mask, how; inside masks, test the level shown; else no stencil at all. */
function stencilNow(view: Drawing) {
  if (view.masking) return view.masking
  const open = view.level > 0 || view.inverted > 0
  return open ? ({ mode: 'test', level: view.level } as const) : undefined
}

/**
 * Draws `inside` through a mask: its shape raises the stencil a level
 * where it covers, `inside` is drawn where the level is the one shown
 * (the next one; the same one, outside the shape, for an inverse mask),
 * and the shape lowers the level again after.
 */
function masked(
  view: Drawing,
  mask: Mask,
  world: Matrix,
  inside: () => void,
): void {
  if (view.inverted > 0) throw new Error(INSIDE_INVERSE)
  const shown = view.level
  writeMask(view, mask.node, world, { mode: 'increment', level: shown })
  mask.inverse ? view.inverted++ : view.level++
  inside()
  mask.inverse ? view.inverted-- : view.level--
  writeMask(view, mask.node, world, { mode: 'decrement', level: shown + 1 })
}

const INSIDE_INVERSE =
  "island: a mask inside an inverse mask isn't supported; put the inverse mask innermost"

/** The mask node's leaves, drawn into the stencil only, in the masked node's space. */
function writeMask(
  view: Drawing,
  node: Node,
  world: Matrix,
  step: StencilStep,
): void {
  view.masking = step
  visit(view, node, world, 1, 'normal')
  view.masking = undefined
}

type Drawer = (view: Drawing, node: never, world: Matrix, alpha: number) => void

/** How each kind of leaf is drawn. */
const DRAWERS: Record<Exclude<Node['kind'], 'group'>, Drawer> = {
  sprite: drawLeaf,
  tiling: drawLeaf,
  nineSlice: drawLeaf,
  graphics: drawGraphics,
  triangles: drawMesh,
  pathStrip: drawMesh,
  text: drawText,
  bitmapText: drawBitmapText,
}

/** Higher zIndex later (on top); a stable sort keeps the order they were added in. */
function byZ(children: readonly Node[]): readonly Node[] {
  return children.some((c) => c.zIndex !== 0)
    ? [...children].sort((a, b) => a.zIndex - b.zIndex)
    : children
}

function drawLeaf(
  view: Drawing,
  node: Leaf,
  world: Matrix,
  alpha: number,
): void {
  if (alpha <= 0) return
  const tint = [alpha, alpha, alpha, alpha] as const
  for (const { rect, uv } of piecesOf(node)) {
    const corners = cornersOf(rect, world)
    view.backend.addQuad(batchFor(view, 'plain'), node.texture, {
      corners,
      uv,
      tint,
    })
  }
}

/** Each fill and stroke as triangles in the node's colour, moved to the surface. */
function drawGraphics(
  view: Drawing,
  node: Graphics,
  world: Matrix,
  alpha: number,
): void {
  if (alpha <= 0) return
  for (const { positions, color } of meshesOf(node, scaleOf(world))) {
    const tint = color.map((c) => c * alpha) as [number, number, number, number]
    view.backend.addTriangles(batchFor(view, 'plain'), null, {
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
  view: Drawing,
  node: Triangles | PathStrip,
  world: Matrix,
  alpha: number,
): void {
  if (alpha <= 0) return
  const { positions, uvs } = flat(node)
  if (positions.length === 0) return
  const tint = [alpha, alpha, alpha, alpha] as const
  const triangles = { positions: moved(positions, world), uvs, tint }
  view.backend.addTriangles(batchFor(view, 'plain'), node.texture, triangles)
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
