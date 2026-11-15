import {
  batchFor,
  checkedResolution,
  drawActive,
  drawingOf,
  stencilNow,
  type Drawing,
  type Renderer,
} from './renderer'
import { filtered, poolOf, type BasicBlend, type SoftMask } from './filtered'
import { boxOfRect } from './filter-area'
import { boundsThrough } from './bounds'
import { drawCached } from './cache'
import { framingOf } from './pixel-perfect'
import type { StencilStep } from './backend'
import { drawBitmapText, drawText } from './text-draw'
import { drawParticles } from './particles-draw'
import { local, moved, scaleOf, times, type Matrix } from './matrix'
import type { Graphics } from './graphics'
import type { BlendMode, Mask, Node } from './nodes'
import { meshesOf } from './vector/mesh'
import { cornersOf, piecesOf, type Leaf } from './shapes'
import { flat } from './strip'
import type { PathStrip, Triangles } from './triangles'

/**
 * Draws `node` and everything in it, in order: siblings by `zIndex`, a
 * transform and alpha passed down the tree. Clearing is yours (cable's
 * `clear`). As few draw calls as the textures allow. With `pixelPerfect`,
 * the scene is placed (and cut, or drawn apart and upscaled) as Unity's
 * Pixel Perfect Camera does.
 *
 *   draw(view, stage)
 */
export function draw(
  renderer: Renderer,
  node: Node,
  options: { readonly target?: unknown } = {},
): void {
  const view = drawingOf(renderer)
  const target = options.target
  const settings = view.pixelPerfect
  if (!settings) {
    const r = checkedResolution(renderer.resolution) // read now: it may have changed since the last draw
    return drawFramed(view, node, [r, 0, 0, r, 0, 0], target) // the scene in CSS pixels, drawn in real ones
  }
  const size = view.backend.targetSize(view.gpu, target)
  const {
    scale: k,
    origin: [x, y],
    apart,
  } = framingOf(settings, size)
  if (!apart) return drawFramed(view, node, [k, 0, 0, k, x, y], target)
  {
    // drawn apart into a lent target, at its bottom-left corner as filters' are, then upscaled onto the real one
    const [backend, pool, area] = [view.backend, poolOf(view), apart.size]
    const lent = backend.borrow(pool, area)
    backend.clear(view.gpu, [0, 0, 0, 0], { target: lent })
    const fromTop = lent.texture.height - area.height // in draw pixels, y down, that corner is this far from the top
    drawFramed(view, node, [k, 0, 0, k, x, y + fromTop], lent)
    const { rect, filterMode } = apart
    backend.upscale(view.gpu, {
      input: lent.texture,
      area,
      target,
      rect,
      filterMode,
    })
    backend.giveBack(pool, lent)
  }
}

/**
 * The scene drawn into `target` under `root`, the matrix that puts it
 * there: its scale is the draw's real pixels per scene pixel, and with
 * `roundPixels` or pixel snapping, every vertex snaps to a grid. `node`
 * is placed in its parent at `parent`: `root` itself, unless the node's
 * own place must be undone (a texture made of its own space).
 */
export function drawFramed(
  view: Drawing,
  node: Node,
  root: Matrix,
  target: unknown,
  parent: Matrix = root,
): void {
  for (const [cachedNode, cached] of view.caches)
    if (!cachedNode.cacheAsTexture) {
      // a node that turned its cache off: its texture is freed now
      cached.life.abort()
      view.caches.delete(cachedNode)
    }
  {
    // where it goes, how big a scene pixel is there, and the grid vertices snap to
    const [scale, , , , x, y] = root
    const snapping = view.pixelPerfect?.gridSnapping === 'pixelSnapping'
    const reference = { size: scale, origin: [x, y] as const } // whole reference pixels, from the scene's corner
    const whole = { size: 1, origin: [0, 0] as const } // whole target pixels
    const grid = snapping ? reference : view.roundPixels ? whole : undefined
    Object.assign(view, { target, resolution: scale, grid })
  }
  visit(view, node, parent, 1, 'normal')
  drawActive(view)
  Object.assign(view, {
    ...{ active: null, level: 0, inverted: 0, uncullable: 0 },
    grid: undefined,
  })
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
  if (node.cullable && view.uncullable === 0 && !view.measuring) {
    // skipped, with all it holds, when what it covers is wholly off the target; a filter measuring itself sees it all
    const [left, top, right, bottom] = node.cullArea
      ? boxOfRect(node.cullArea, world)
      : boundsThrough(node, world)
    const { width, height } = view.backend.targetSize(view.gpu, view.target)
    if (left >= width || top >= height || right <= 0 || bottom <= 0) return
  }
  const blend = node.blendMode === 'inherit' ? parentBlend : node.blendMode
  const alpha = parentAlpha * node.alpha
  const mask = node.mask
  const soft: SoftMask | null = mask?.soft
    ? {
        channel: mask.channel ?? 'alpha',
        inverse: mask.inverse ?? false,
        draw: (v, w) => visit(v, mask.node, w, 1, 'normal'),
      }
    : null
  // a cache is drawn as its quad; a mask's shape, or a measure, needs what is really in it
  const own = (v: Drawing, w: Matrix, b: BasicBlend) =>
    node.cacheAsTexture && !v.masking && !v.measuring
      ? drawCached(v, node, w, alpha, b, (into, at) =>
          drawNode(into, node, at, 1, 'normal'),
        )
      : drawNode(v, node, w, alpha, b)
  const inside = () => filtered(view, node, world, blend, own, soft)
  if (mask && !mask.soft && !view.masking) masked(view, mask, world, inside)
  else inside()
}

/** A leaf with its blend and the mask state now; a group's children in zIndex order. */
function drawNode(
  view: Drawing,
  node: Node,
  world: Matrix,
  alpha: number,
  blend: BasicBlend,
): void {
  if (node.kind === 'group') {
    if (!node.cullableChildren) view.uncullable++
    for (const child of byZ(node.children))
      visit(view, child, world, alpha, blend)
    if (!node.cullableChildren) view.uncullable--
    return
  }
  view.wanted = { blend, stencil: stencilNow(view) }
  DRAWERS[node.kind](view, node as never, world, alpha)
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
  particles: drawParticles,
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
