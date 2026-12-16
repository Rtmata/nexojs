import type { Rect } from '../line/nodes'
import { pathTo } from './coordinates'
import { layoutBitmap } from './font/bitmap-text'
import { IDENTITY, local, moved, scaleOf, times, type Matrix } from './matrix'
import { smoothTrianglesOf } from './vector/smooth'
import type { Node } from './nodes'
import { drawScaleOf, type Renderer } from './renderer'
import { boxOfRect, grown, outToWhole } from './filter-area'
import { paddingOf, plansOf } from './filter-plan'
import { particleCorners } from './particles-draw'
import { boxOf, cornersOf, sizeOf } from './shapes'
import { flat } from './strip'
import { textSize } from './text'
import {
  checkedCurveTolerance,
  DEFAULT_CURVE_TOLERANCE,
  meshesOf,
  placed,
} from './vector/mesh'

/**
 * The rectangle `node` and everything in it cover in the scene (the space
 * `root` sits in: scene pixels), its sides along the scene's axes.
 * `node` is found under `root`, as `toGlobal` finds it. It is measured
 * even when hidden itself, but hidden nodes inside it cover nothing; a
 * mask cuts what it covers to the mask's own; filters don't grow it.
 * Nothing covered is `{ x: 0, y: 0, width: 0, height: 0 }`.
 * No renderer needed: it reads the nodes, so it works in tests and game
 * logic as well as before a draw. Curves are cut at each node's own
 * `curveTolerance`, or else 0.25 at scene size; with `view`, as that
 * renderer's draw cuts them (its `curveTolerance`, at its resolution),
 * so the box is the drawn outline's to the last fraction of a pixel.
 *
 *   const box = boundsOf(enemies, { root: stage })
 *   camera.x = -(box.x + box.width / 2)
 *   const exact = boundsOf(enemies, { root: stage, view })
 */
export function boundsOf(
  node: Node,
  options: { readonly root: Node; readonly view?: Renderer },
): Rect {
  const path = pathTo(options.root, node)
  if (!path)
    throw new Error(
      "island: boundsOf takes a node under root; this one isn't there (add it, or pass the root it is under)",
    )
  const parent = path
    .slice(0, -1)
    .reduce((world, step) => times(world, local(step)), IDENTITY)
  // the node asked for counts even hidden: only hidden nodes inside it are skipped
  return measured(node, times(parent, local(node)), options.view)
}

/**
 * The rectangle `node` and everything in it cover in its own space,
 * before its own place, turn and scale: what `boundsOf` measures,
 * without the node's transform. Measured even when hidden itself; with
 * `view`, its curves are cut as that renderer's draw cuts them.
 *
 *   const { width, height } = localBoundsOf(panel)
 */
export function localBoundsOf(
  node: Node,
  options: { readonly view?: Renderer } = {},
): Rect {
  return measured(node, IDENTITY, options.view)
}

/**
 * Scales `node` so what it covers is `width` wide and, given, `height`
 * high (without it, only the width changes): its scale becomes the size
 * over what `localBoundsOf` measures, its sign kept, so a flipped node
 * stays flipped; a node that covers nothing that way gets a scale of 1,
 * its sign kept, as Pixi's width and height. Its place, turn and the
 * nodes in it are left as they are. Pixi's `width = …` and `setSize`.
 *
 *   scaleToSize(badge, 240, 240)
 */
export function scaleToSize(node: Node, width: number, height?: number): void {
  for (const [name, value] of [
    ['width', width],
    ['height', height],
  ] as const)
    if (value !== undefined && !(value >= 0 && Number.isFinite(value)))
      throw new Error(
        `island: scaleToSize's ${name} is ${value}; it's a number, 0 or more`,
      )
  const own = localBoundsOf(node)
  const sign = (scale: number) => Math.sign(scale) || 1
  node.scaleX = own.width
    ? (width / own.width) * sign(node.scaleX)
    : sign(node.scaleX)
  if (height !== undefined)
    node.scaleY = own.height
      ? (height / own.height) * sign(node.scaleY)
      : sign(node.scaleY)
}

/**
 * What `node` covers through `world`, in scene pixels. Without a
 * renderer, curves are cut at scene size by the default tolerance; with
 * one, as its draw cuts them.
 */
function measured(node: Node, world: Matrix, view: Renderer | undefined): Rect {
  if (!view) return rectOf(boundsThrough(node, world, DEFAULT_CURVE_TOLERANCE))
  const scale = drawScaleOf(view)
  const tolerance = checkedCurveTolerance(view.curveTolerance)
  return boundsAsDrawn(node, world, { scale, tolerance })
}

/**
 * What `node` covers through `world`, in scene pixels, its curves cut as
 * a draw at `scale` real pixels per scene pixel cuts them, `tolerance`
 * real pixels from the curve at most: measured in those pixels, then
 * brought back. A renderer's draw, or a texture drawn at its own
 * resolution (a cache, `generateTexture`). With `filtersInside`, each
 * node inside with enabled filters covers what they draw (`filterRoom`):
 * what a cache's texture must hold.
 */
export function boundsAsDrawn(
  node: Node,
  world: Matrix,
  options: {
    readonly scale: number
    readonly tolerance: number
    readonly filtersInside?: boolean
  },
): Rect {
  const { scale: k, tolerance, filtersInside = false } = options
  const filtersAt = filtersInside ? k : null
  const scaled = times([k, 0, 0, k, 0, 0], world)
  const drawn = boundsThrough(node, scaled, tolerance, filtersAt)
  return rectOf(drawn.map((side) => side / k) as Box)
}

/** `[left, top, right, bottom]`; while nothing is in it, left is past right. */
type Box = [number, number, number, number]

const EMPTY = (): Box => [Infinity, Infinity, -Infinity, -Infinity]

/** What `node` covers, placed in its parent at `parent`: nothing when hidden; with `filtersAt`, what its filters draw too. */
function covered(
  node: Node,
  parent: Matrix,
  tolerance: number,
  filtersAt: number | null = null,
): Box {
  if (!node.visible) return EMPTY()
  const world = times(parent, local(node))
  const box = boundsThrough(node, world, tolerance, filtersAt)
  return filtersAt === null ? box : filterRoom(node, world, box, filtersAt)
}

/**
 * What a node's enabled filters draw, as a draw lends them room: its
 * area (its `filterArea`, or `box`, what it covers) out to whole
 * pixels, grown by their padding at `resolution`; `box` itself when it
 * has none.
 */
function filterRoom(
  node: Node,
  world: Matrix,
  box: Box,
  resolution: number,
): Box {
  const filters = node.filters.filter((f) => f.enabled)
  if (filters.length === 0) return box
  const area = node.filterArea ? boxOfRect(node.filterArea, world) : box
  const padding = paddingOf(plansOf(filters), resolution)
  return outToWhole(grown(outToWhole(area), padding))
}

/**
 * What `node` covers through `world`, its own transform included: its
 * own shape or its children, cut by its mask. An inverse mask hides only
 * inside its shape, so it cuts nothing off the outside. A draw tests it
 * to skip what is off the target. Curves stray from the shape by
 * `tolerance` real pixels at most, unless a node says its own. With
 * `filtersAt`, the resolution they are drawn at, the nodes inside cover
 * what their filters draw too (`filterRoom`).
 */
export function boundsThrough(
  node: Node,
  world: Matrix,
  tolerance: number,
  filtersAt: number | null = null,
): Box {
  const box = ownOrChildren(node, world, tolerance, filtersAt)
  const mask = node.mask
  if (!mask || mask.inverse) return box
  const shape = covered(mask.node, world, tolerance) // the mask sits in the node's own space
  return [
    Math.max(box[0], shape[0]),
    Math.max(box[1], shape[1]),
    Math.min(box[2], shape[2]),
    Math.min(box[3], shape[3]),
  ]
}

/** A leaf by what it draws (as the hit test and the GPU see it), a group by its children. */
function ownOrChildren(
  node: Node,
  world: Matrix,
  tolerance: number,
  filtersAt: number | null,
): Box {
  const box = EMPTY()
  switch (node.kind) {
    case 'group':
      for (const child of node.children) {
        const inner = covered(child, world, tolerance, filtersAt)
        if (inner[0] <= inner[2] && inner[1] <= inner[3]) grow(box, inner) // its two corners, as points
      }
      return box
    case 'sprite':
    case 'tiling':
    case 'nineSlice':
      return grow(box, aroundAnchor(node.anchor, sizeOf(node), world))
    case 'text': // measured now, as a draw would paint it: its width and height are the last draw's, stale once content or style change
      return grow(box, aroundAnchor(node.anchor, textSize(node), world))
    case 'bitmapText':
      return grow(box, aroundAnchor(node.anchor, layoutBitmap(node), world))
    case 'graphics': // curves flattened at their size on screen, as drawn
      for (const mesh of meshesOf(node, scaleOf(world), tolerance))
        grow(box, placed(mesh, world))
      return box
    case 'smoothGraphics': // its shapes as graphics' (a pixel line `width` units of this space wide, as graphics' is one)
      for (const triangles of smoothTrianglesOf(node, world, tolerance, 1))
        grow(box, triangles)
      return box
    case 'triangles':
    case 'pathStrip':
      return grow(box, moved(flat(node).positions, world))
    case 'shaderMesh': // the triangles it says it covers: its program's output can't be read back
      return grow(box, moved(node.positions, world))
    case 'particles':
      for (let i = 0; i < node.count; i++)
        if (node.columns.alpha[i]! > 0)
          grow(box, particleCorners(node, i, world))
      return box
  }
}

/** Grows `box` over every point of `points` (`[x0, y0, x1, y1, …]`), and gives it back. */
function grow(box: Box, points: readonly number[]): Box {
  for (let i = 0; i < points.length; i += 2) {
    box[0] = Math.min(box[0], points[i]!)
    box[1] = Math.min(box[1], points[i + 1]!)
    box[2] = Math.max(box[2], points[i]!)
    box[3] = Math.max(box[3], points[i + 1]!)
  }
  return box
}

/** A `width × height` block's corners around its anchor, through `world`. */
function aroundAnchor(
  anchor: [number, number],
  size: { readonly width: number; readonly height: number },
  world: Matrix,
): readonly number[] {
  return cornersOf(boxOf(anchor, size.width, size.height), world)
}

/** The box as a rectangle; nothing in it is an empty one at 0, 0. */
function rectOf([left, top, right, bottom]: Box): Rect {
  if (!(right >= left && bottom >= top))
    return { x: 0, y: 0, width: 0, height: 0 }
  return { x: left, y: top, width: right - left, height: bottom - top }
}
