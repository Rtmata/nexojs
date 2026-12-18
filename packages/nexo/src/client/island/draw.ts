import {
  batchFor,
  batchOf,
  checkedResolution,
  counted,
  drawActive,
  drawingOf,
  stencilNow,
  type Box,
  type Drawing,
  type RecordingNow,
  type Renderer,
  type GradientStrip,
} from './renderer'
import {
  blendDrawnStraight,
  filtered,
  poolOf,
  type BasicBlend,
  type SoftMask,
  type Target,
} from './filtered'
import { boxOfRect } from './filter-area'
import { boundsThrough } from './bounds'
import { drawCached } from './cache'
import { framingOf } from './pixel-perfect'
import type {
  Handle,
  PixelGrid,
  SmoothShape,
  StencilStep,
  TriangleSet,
  Wrap,
} from './backend'
import { drawBitmapText, drawText } from './text-draw'
import { drawParticles } from './particles-draw'
import { IDENTITY, local, moved, scaleOf, times, type Matrix } from './matrix'
import type { Graphics, SmoothGraphics } from './graphics'
import {
  gradientStrip,
  radialSpaceOf,
  type ColorStop,
  type Paint,
} from './fills'
import { straight } from '../color/css'
import type { BlendMode, Group, Mask, Node, Tiling } from './nodes'
import {
  checkedCurveTolerance,
  curveScaleOf,
  meshesOf,
  placed,
  placedUvs,
  type Mesh,
} from './vector/mesh'
import {
  cornersOf,
  framedTilingOf,
  piecesOf,
  type Leaf,
  snapped,
  tilingPiece,
  WHOLE_PIXELS,
} from './shapes'
import type { ShaderMesh } from './shader-mesh'
import { flat } from './strip'
import {
  smoothPartsOf,
  smoothTrianglesOf,
  type SmoothPart,
} from './vector/smooth'
import { premultipliedTint, tintOf, WHITE, type Tint } from './tint'
import type { PathStrip, Triangles } from './triangles'

/**
 * Draws `node` and everything in it, in order: siblings by `zIndex`, a
 * transform, alpha and tint passed down the tree. Clearing is yours (cable's
 * `clear`). As few draw calls as the textures allow. With `pixelPerfect`,
 * the scene is placed (and cut, or drawn apart and upscaled) as Unity's
 * Pixel Perfect Camera does. Nodes inside with a `layer` are left out;
 * with `layer`, only that layer's nodes are drawn (see `drawLayer`).
 * `resolution` is real pixels per scene pixel for this draw: the
 * renderer's on the surface; into a `target`, 1 unless it says, as a
 * Pixi render texture's, so a 300-pixel framebuffer holds 300 scene
 * pixels on any screen.
 *
 *   draw(view, stage)
 *   draw(view, stage, { layer: 'bars' })
 *   draw(view, minimap, { target: sharp, resolution: view.resolution })
 */
export function draw(
  renderer: Renderer,
  node: Node,
  options: {
    readonly target?: Target
    readonly layer?: string
    readonly resolution?: number
  } = {},
): void {
  const view = drawingOf(renderer)
  view.curveTolerance = checkedCurveTolerance(renderer.curveTolerance) // read now: it may have changed since the last draw
  const { target, layer } = options
  const settings = view.pixelPerfect
  if (!settings) {
    const own = target === undefined ? renderer.resolution : 1 // the renderer's is read now: it may have changed since the last draw
    const r = checkedResolution(options.resolution ?? own)
    return drawFramed(view, node, [r, 0, 0, r, 0, 0], { target, layer }) // the scene in CSS pixels, drawn in real ones
  }
  if (options.resolution !== undefined)
    throw new Error(
      'island: pixelPerfect sets its own zoom; leave resolution out of draw',
    )
  const size = view.backend.targetSize(view.gpu, target)
  const {
    scale: k,
    origin: [x, y],
    apart,
  } = framingOf(settings, size)
  if (!apart)
    return drawFramed(view, node, [k, 0, 0, k, x, y], { target, layer })
  {
    // drawn apart into a lent target, at its top-left corner as filters' are, then upscaled onto the real one
    const [backend, pool, area] = [view.backend, poolOf(view), apart.size]
    const lent = backend.borrow(pool, area)
    try {
      backend.clear(view.gpu, [0, 0, 0, 0], { target: lent })
      drawFramed(view, node, [k, 0, 0, k, x, y], {
        target: lent,
        layer,
      })
      const { rect, filterMode } = apart
      backend.upscale(view.gpu, {
        input: lent.texture,
        area,
        target,
        rect,
        filterMode,
      })
    } finally {
      backend.giveBack(pool, lent) // a draw that throws every frame doesn't take a target every frame
    }
  }
}

/**
 * The scene drawn into `target` under `root`, the matrix that puts it
 * there: its scale is the draw's real pixels per scene pixel, and with
 * `roundPixels` or pixel snapping, every vertex snaps to a grid. `node`
 * is placed in its parent at `parent`: `root` itself, unless the node's
 * own place must be undone (a texture made of its own space). With
 * `layer`, only that layer's nodes are drawn.
 */
export function drawFramed(
  view: Drawing,
  node: Node,
  root: Matrix,
  options: {
    readonly target: Target | undefined
    readonly parent?: Matrix
    readonly layer?: string
  },
): void {
  const { target, parent = root, layer } = options
  view.draws++
  for (const [cachedNode, cached] of view.caches)
    if (!cachedNode.cacheAsTexture) {
      // a node that turned its cache off: its texture is freed now
      cached.life.abort()
      view.caches.delete(cachedNode)
    }
  {
    // where it goes, how big a scene pixel is there, and the grid vertices snap to
    const grid = gridOf(view, root)
    const { width, height } = view.backend.targetSize(view.gpu, target)
    const viewport: Box = [0, 0, width, height]
    const inWhole = { x: 0, y: 0, scale: 1, width, height } // this target is the whole
    Object.assign(view, {
      target,
      resolution: root[0],
      grid,
      viewport,
      inWhole,
    })
  }
  try {
    if (layer === undefined) visit(view, node, parent, WHITE, 'normal')
    else drawLayer(view, node, parent, layer)
  } finally {
    // a draw that threw too: what was batched goes where its run said (left in the batch, the next draw would draw it with its own state), and no mask is left open, even if drawing that batch throws
    try {
      drawActive(view)
    } finally {
      Object.assign(view, { active: null, level: 0, openInverseMasks: 0 })
      Object.assign(view, { uncullableGroupsAround: 0, masking: undefined })
      view.grid = undefined
    }
  }
}

/**
 * The grid a draw under `root` snaps every vertex to, in target pixels:
 * whole reference pixels with pixelPerfect's `pixelSnapping`, whole
 * target pixels with `roundPixels`, or none. `hitTestOf` snaps to it too.
 */
export function gridOf(
  view: Pick<Drawing, 'pixelPerfect' | 'roundPixels'>,
  root: Matrix,
): PixelGrid | undefined {
  const [scale, , , , x, y] = root
  if (view.pixelPerfect?.gridSnapping === 'pixelSnapping')
    return { size: scale, origin: [x, y] } // from the scene's corner
  return view.roundPixels ? { size: 1, origin: [0, 0] } : undefined
}

function visit(
  view: Drawing,
  node: Node,
  parent: Matrix,
  parentTint: Tint,
  parentBlend: Exclude<BlendMode, 'inherit'>,
): void {
  if (!node.visible) return
  const world = times(parent, local(node))
  if (node.cullable && view.uncullableGroupsAround === 0 && !view.measuring) {
    // skipped, with all it holds, when what it covers is wholly off the target; a filter measuring itself, or prepare, sees it all
    const [left, top, right, bottom] = node.cullArea
      ? boxOfRect(node.cullArea, world)
      : boundsThrough(node, world, view.curveTolerance)
    const { width, height } = view.backend.targetSize(view.gpu, view.target)
    if (left >= width || top >= height || right <= 0 || bottom <= 0) return
  }
  const blend = node.blendMode === 'inherit' ? parentBlend : node.blendMode
  const tint = tintOf(parentTint, node)
  const mask = node.mask
  if (!mask && !node.cacheAsTexture) {
    // a plain node, the most common, is drawn now: nothing is made to draw it apart
    const straight = blendDrawnStraight(view, node, blend, false)
    if (straight) return drawNode(view, node, world, tint, straight)
  }
  const soft: SoftMask | null = mask?.soft
    ? {
        channel: mask.channel ?? 'alpha',
        inverse: mask.inverse ?? false,
        draw: (v, w) => visit(v, mask.node, w, WHITE, 'normal'),
      }
    : null
  // a cache is drawn as its quad; a mask's shape, or a measure, needs what is really in it
  const own = (v: Drawing, w: Matrix, b: BasicBlend) =>
    node.cacheAsTexture && !v.masking && !v.measuring
      ? drawCached(v, node, w, tint, b, (into, at) =>
          drawNode(into, node, at, WHITE, 'normal'),
        )
      : drawNode(v, node, w, tint, b)
  const inside = () => filtered(view, node, world, blend, own, soft)
  if (mask && !mask.soft && !view.masking) masked(view, mask, world, inside)
  else inside()
}

/**
 * The nodes of `layer` under `node` (itself included), each drawn as a
 * draw draws it, placed, faded and mixed by its parents, but through
 * none of their masks and filters: those are pictures of the parents'
 * own place in the tree. Ordered by `zIndex` among them, wherever they
 * are; equal ones keep the tree's order. Hidden parents hide them.
 */
function drawLayer(
  view: Drawing,
  node: Node,
  parent: Matrix,
  layer: string,
): void {
  type Member = {
    node: Node
    parent: Matrix
    tint: Tint
    blend: Exclude<BlendMode, 'inherit'>
  }
  const members: Member[] = []
  const walk = (at: Member) => {
    const { node, parent, tint, blend } = at
    if (!node.visible) return
    if (node.layer === layer) members.push(at)
    if (node.kind !== 'group') return
    const world = times(parent, local(node))
    const own = node.blendMode === 'inherit' ? blend : node.blendMode
    for (const child of byZ(node.children))
      walk({
        node: child,
        parent: world,
        tint: tintOf(tint, node),
        blend: own,
      })
  }
  walk({ node, parent, tint: WHITE, blend: 'normal' })
  members.sort((a, b) => a.node.zIndex - b.node.zIndex) // stable: equal ones stay in the tree's order
  for (const m of members) visit(view, m.node, m.parent, m.tint, m.blend)
}

/** A leaf with its blend and the mask state now; a group's children in zIndex order. */
function drawNode(
  view: Drawing,
  node: Node,
  world: Matrix,
  tint: Tint,
  blend: BasicBlend,
): void {
  if (node.kind === 'group') {
    // a mask's shape, or a measure, needs every child where it is: those walk the group
    if (node.renderGroup && !view.masking && !view.measuring)
      return drawRenderGroup(view, node, world, tint, blend)
    if (!node.renderGroup && view.made.has(node)) {
      // a group that turned renderGroup off: its recordings are freed now
      const kept = view.made.get(node) as RenderGroupKept
      kept.life.abort()
      view.made.delete(node)
    }
    if (!node.cullableChildren) view.uncullableGroupsAround++
    for (const child of byZ(node.children))
      if (child.layer === null) visit(view, child, world, tint, blend) // one in a layer is drawn with its layer
    if (!node.cullableChildren) view.uncullableGroupsAround--
    return
  }
  view.wanted.blend = blend
  view.wanted.stencil = stencilNow(view)
  DRAWERS[node.kind](view, node as never, world, tint)
}

/**
 * A render group: its recordings replayed under the group's `world` and
 * `tint`, the batch drawn first so the order holds, and the children
 * that couldn't be recorded drawn live in their place between them.
 */
function drawRenderGroup(
  view: Drawing,
  node: Group,
  world: Matrix,
  tint: Tint,
  blend: BasicBlend,
): void {
  const { parts } = renderGroupOf(view, node, world)
  if (!node.cullableChildren) view.uncullableGroupsAround++
  const shade = premultipliedTint(tint)
  const [r, g, b, a] = tint
  for (const part of parts) {
    if (part.live === null) {
      if (a <= 0) continue
      drawActive(view)
      view.active = null
      view.backend.replay(view.gpu, part.recording, {
        ...{ target: view.target, blend, stencil: stencilNow(view) },
        ...{ pixelGrid: view.grid, matrix: world, tint: shade },
      })
      continue
    }
    // its parent's place and tint were recorded in the group's space: the group's now go over them
    const [pr, pg, pb, pa] = part.tint
    const parentTint: Tint = [r * pr, g * pg, b * pb, a * pa]
    if (part.uncullable) view.uncullableGroupsAround++
    visit(view, part.live, times(world, part.parent), parentTint, blend)
    if (part.uncullable) view.uncullableGroupsAround--
  }
  if (!node.cullableChildren) view.uncullableGroupsAround--
}

/**
 * A render group's recording in one renderer: the runs of recorded
 * leaves and the children drawn live between them, in draw order; what
 * it was recorded for (the group's version, the context's restores, the
 * draw's resolution and curve tolerance, the doubling of size its curves
 * were cut for), and its life: ended by
 * `release`, by `renderGroup = false`, when what the renderer made for a
 * leaf in it is freed, or when a bitmap font it draws from ends.
 */
interface RenderGroupKept {
  readonly key: string
  readonly parts: readonly RenderGroupPart[]
  readonly life: AbortController
}

/**
 * A run of recorded leaves (`live` null), or a child drawn live, under
 * its parent's place and tint in the group's space; `uncullable` when a
 * group between says `cullableChildren: false`.
 */
type RenderGroupPart =
  | { readonly live: null; readonly recording: Handle<'recording'> }
  | {
      readonly live: Node
      readonly parent: Matrix
      readonly tint: Tint
      readonly uncullable: boolean
    }

/**
 * The group's recording, made when there is none or it is stale: its
 * children walked once in the group's own space, leaves added to a
 * recording, cut where a child must be drawn live. `world` is where the
 * group is now: curves inside are rounded for that size. `prepare`
 * records one ahead with it, so its first draw only replays it.
 */
export function renderGroupOf(
  view: Drawing,
  node: Group,
  world: Matrix,
): RenderGroupKept {
  const restores = view.backend.contextRestoresOf(view.gpu)
  const curves = curveScaleOf(scaleOf(world)) // grown past the size its curves were cut for, it is recorded again
  const key = `${node.renderGroupVersion} ${restores} ${view.resolution} ${view.curveTolerance} ${curves}`
  const kept = view.made.get(node) as RenderGroupKept | undefined
  if (kept?.key === key && !kept.life.signal.aborted) return kept
  kept?.life.abort() // stale: freed now, and gone even if recording it again throws
  view.made.delete(node)
  const life = new AbortController()
  const signal = AbortSignal.any([view.signal, life.signal])
  const parts: RenderGroupPart[] = []
  const cut = () => {
    if (now.current === null) return
    view.backend.seal(now.current)
    parts.push({ live: null, recording: now.current })
    now.current = null
    now.kind = null
  }
  const now: RecordingNow = {
    ...{ current: null, kind: null, cut, signal },
    ...{ outer: world, life },
  }
  const walk = (
    child: Node,
    parent: Matrix,
    parentTint: Tint,
    uncullable: boolean,
  ) => {
    if (!child.visible || child.layer !== null) return // one in a layer is drawn with its layer
    if (drawnLive(child)) {
      cut()
      parts.push({ live: child, parent, tint: parentTint, uncullable })
      return
    }
    if (child.cullable) throw new Error(CULLABLE_INSIDE)
    const at = times(parent, local(child))
    const tint = tintOf(parentTint, child)
    if (child.kind !== 'group') {
      DRAWERS[child.kind](view, child as never, at, tint)
      // the recording now points at what the renderer made for the leaf (a
      // text's texture): when that is freed (`release`), so is the
      // recording, and the next draw records the group again. Anything
      // made for the leaf counts, used here or not: at worst one recording
      // more than needed, never a freed texture drawn. The listener goes
      // with the recording (`signal`).
      const made = view.made.get(child) as { life: AbortController } | undefined
      const stale = () => life.abort()
      made?.life.signal.addEventListener('abort', stale, { once: true, signal })
      return
    }
    const keepAll = uncullable || !child.cullableChildren
    for (const inner of byZ(child.children)) walk(inner, at, tint, keepAll)
  }
  view.recording = now
  try {
    for (const child of byZ(node.children)) walk(child, IDENTITY, WHITE, false)
    cut()
  } catch (error) {
    life.abort() // what was recorded before the error is freed
    throw error
  } finally {
    view.recording = null
  }
  const made: RenderGroupKept = { key, parts, life }
  view.made.set(node, made)
  return made
}

const CULLABLE_INSIDE =
  "island: a node inside a render group is cullable, and culling inside a render group isn't supported yet; make the group itself cullable instead"

/**
 * A child a render group draws live, in its place between its
 * recordings: what is drawn apart (a mask, filters, an advanced blend,
 * a cache), drawn under its own blend, drawn by its own path
 * (particles, signed-distance text, a mesh with its own program, a
 * tiling of a frame), a render group of its own, or graphics
 * with a pixel line (a pixel wide where it lands, so it can't be
 * recorded in the group's space and moved with it).
 */
export function drawnLive(node: Node): boolean {
  if (node.mask || node.cacheAsTexture || node.blendMode !== 'inherit')
    return true
  for (const filter of node.filters) if (filter.enabled) return true
  if (node.kind === 'group') return node.renderGroup
  if (node.kind === 'graphics')
    return node.drawn.some(
      (d) => d.kind === 'stroke' && d.style.pixelLine === true,
    )
  if (node.kind === 'bitmapText') return node.font.distanceRange !== null
  if (node.kind === 'tiling') return node.frame !== null
  return node.kind === 'particles' || node.kind === 'shaderMesh'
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
  if (view.openInverseMasks > 0) throw new Error(INSIDE_INVERSE)
  const shown = view.level
  writeMask(view, mask.node, world, { mode: 'increment', level: shown })
  mask.inverse ? view.openInverseMasks++ : view.level++
  try {
    inside()
  } finally {
    // after an inside that threw too: the stencil isn't cleared between draws, so what the shape wrote is taken back
    mask.inverse ? view.openInverseMasks-- : view.level--
    writeMask(view, mask.node, world, { mode: 'decrement', level: shown + 1 })
  }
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
  visit(view, node, world, WHITE, 'normal')
  view.masking = undefined
}

/** A leaf drawn in `tint`, its parents' tint and alpha and its own multiplied. */
type Drawer = (view: Drawing, node: never, world: Matrix, tint: Tint) => void

/** How each kind of leaf is drawn: by a draw, and by `prepare`, leaf by leaf. */
export const DRAWERS: Record<Exclude<Node['kind'], 'group'>, Drawer> = {
  sprite: drawLeaf,
  tiling: renderTiling,
  nineSlice: drawLeaf,
  graphics: drawGraphics,
  smoothGraphics: drawSmooth,
  triangles: drawMesh,
  pathStrip: drawMesh,
  shaderMesh: drawShaderMesh,
  text: drawText,
  bitmapText: drawBitmapText,
  particles: drawParticles,
}

/**
 * Higher zIndex later (on top); a stable sort keeps the order they were
 * added in. Asked every frame of every group, and kept exact: a node's
 * `zIndex` is a plain field, so nothing remembered could tell it changed.
 * A loop, not `some`: its callback per child cost 3 ms of a 100 000-sprite frame.
 */
function byZ(children: readonly Node[]): readonly Node[] {
  for (const child of children)
    if (child.zIndex !== 0)
      return [...children].sort((a, b) => a.zIndex - b.zIndex)
  return children
}

function drawLeaf(view: Drawing, node: Leaf, world: Matrix, tint: Tint): void {
  if (tint[3] <= 0) return
  const quadTint = premultipliedTint(tint)
  const own = node.roundPixels && !view.grid // the renderer's grid snaps every vertex already
  for (const { rect, uv } of piecesOf(node)) {
    const placed = cornersOf(rect, world)
    const corners = own ? snapped(placed, WHOLE_PIXELS) : placed
    view.backend.addQuad(batchFor(view, 'plain'), node.texture, {
      corners,
      uv,
      tint: quadTint,
    })
  }
}

/**
 * A tiling of a whole texture is a quad in the batch, repeated by the
 * GPU: the texture must say it was made to repeat both ways (island
 * reads it as it was made, as `pattern` does). One of a frame is drawn
 * apart, by the backend's own shader (`renderTiling`): the GPU's repeat
 * can't repeat part of a texture. What is batched before it draws first;
 * a filter measuring itself only needs where it lands.
 */
function renderTiling(
  view: Drawing,
  node: Tiling,
  world: Matrix,
  tint: Tint,
): void {
  if (!node.frame) {
    // a texture that says how it wraps (cable's all do) must say repeat
    const { wrapS, wrapT } = node.texture as {
      readonly wrapS?: Wrap
      readonly wrapT?: Wrap
    }
    const says = wrapS !== undefined || wrapT !== undefined
    if (says && (wrapS !== 'repeat' || wrapT !== 'repeat'))
      throw new Error(
        `island: tiling: a whole texture is repeated by the GPU's own wrap, and this one was made with wrapS: '${wrapS}' and wrapT: '${wrapT}'; make it with wrap: 'repeat' (cable's texture and framebuffer, generateTexture), or tile a frame of it`,
      )
    return drawLeaf(view, node, world, tint)
  }
  if (tint[3] <= 0) return
  const { rect, uv } = tilingPiece(node)
  const placed = cornersOf(rect, world)
  const grid = view.grid ?? (node.roundPixels ? WHOLE_PIXELS : undefined) // snapped as the batch snaps a quad
  const corners = grid ? snapped(placed, grid) : placed
  if (view.measuring) {
    view.backend.addQuad(batchFor(view, 'plain'), node.texture, { corners })
    return
  }
  drawActive(view)
  view.active = null
  const { blend, stencil } = view.wanted
  view.backend.renderTiling(view.gpu, node.texture, {
    corners,
    tiles: uv,
    ...framedTilingOf(node),
    tint: premultipliedTint(tint),
    ...{ target: view.target, blend, stencil },
  })
}

/**
 * Each fill and stroke as triangles in its colour times the tint, over
 * its paint's picture if it has one. Batched, they are moved to the
 * surface here, every draw; kept (`batchMode`), they were recorded once
 * on the GPU, and are drawn from there under the node's matrix and tint.
 */
function drawGraphics(
  view: Drawing,
  node: Graphics,
  world: Matrix,
  tint: Tint,
): void {
  if (tint[3] <= 0) return
  const recording = view.recording
  const onScreen = recording ? times(recording.outer, world) : world // inside a render group, `world` is the group's space: curves are rounded for where the group is
  const meshes = meshesOf(node, scaleOf(onScreen), view.curveTolerance)
  const shade = premultipliedTint(tint)
  // a measure, or prepare, only needs the triangles where they land, and a render group keeps its own: those are batched
  if (!view.measuring && !recording && keptOnGpu(node, meshes)) {
    const recorded = recordingOf(view, node, meshes)
    drawActive(view) // what is batched before draws first
    view.active = null
    const { blend, stencil } = view.wanted
    view.backend.replay(view.gpu, recorded, {
      ...{ target: view.target, blend, stencil, pixelGrid: view.grid },
      matrix: world,
      tint: shade,
    })
    return
  }
  const readUntil = recording?.signal ?? null // a render group's recording draws the strips it reads until it ends
  for (const mesh of meshes) {
    const { color, paint } = mesh
    const uvs = placedUvs(mesh)
    const tinted = color.map((c, i) => c * shade[i]!) as unknown as Tint // both premultiplied: their product is too
    const { texture, gradient } = paintOf(view, paint, readUntil)
    view.backend.addTriangles(batchFor(view, 'plain'), texture, {
      positions: placed(mesh, world),
      ...(uvs && { uvs }),
      tint: tinted,
      ...(gradient && { gradient }),
    })
  }
}

/**
 * Points from which `auto` keeps a graphics node on the GPU: below,
 * moving its points into the batch costs less than a draw call of its
 * own. Measured: 500 shapes of n points turning, batched or kept, cost
 * the same at about 210 points (2.2 ms a frame, NVIDIA RTX 2050);
 * Pixi's is 200.
 */
const KEPT_POINTS = 210

function keptOnGpu(node: Graphics, meshes: readonly Mesh[]): boolean {
  // a pixel line's triangles are made where it is drawn, each draw: there is nothing to record
  if (meshes.some((mesh) => mesh.pixelLine)) return false
  if (node.batchMode !== 'auto') return node.batchMode === 'no-batch'
  let points = 0
  for (const { positions } of meshes) points += positions.length / 2
  return points >= KEPT_POINTS
}

/**
 * What `prepare` makes of a graphics node besides its triangles: when
 * it is kept on the GPU, its recording at the size `world` draws it, its
 * curves within `tolerance`, so its first draw only replays it.
 */
export function prepareKept(
  view: Drawing,
  node: Graphics,
  world: Matrix,
  tolerance: number,
): void {
  const meshes = meshesOf(node, scaleOf(world), tolerance)
  if (keptOnGpu(node, meshes)) recordingOf(view, node, meshes)
}

/**
 * A node's recordings in one renderer, for one restore of the context:
 * those of its current version by the triangles they hold, and those of
 * the version before not recorded into again yet. `life` ends them all
 * (`release`, or a context that came back without them); each has its
 * own too, to free one left over.
 */
interface Kept {
  version: number
  readonly restores: number
  byMeshes: Map<readonly Mesh[], KeptRecording>
  spare: KeptRecording[]
  readonly life: AbortController
}

interface KeptRecording {
  readonly recording: Handle<'recording'>
  readonly life: AbortController
  /** When it ends: what frees it. */
  readonly signal: AbortSignal
  /** Aborted when it is recorded again: the strips it read before are let go (`signal` lets go of the rest when it ends). */
  reads: AbortController
}

/**
 * The node's triangles for this size and curve tolerance (`meshes`, made
 * once for each by `meshesOf`), recorded on the GPU: made on their first
 * draw, kept while the node is unchanged and the context isn't lost.
 * Every size drawn is kept. A change records the new triangles into
 * the recordings it had (cable's `rerecord`: no new GL objects, and no
 * new memory on the GPU while the shape doesn't grow); a recording of
 * the version before that no size took again is freed at the next change.
 */
function recordingOf(
  view: Drawing,
  node: Graphics,
  meshes: readonly Mesh[],
): Handle<'recording'> {
  const { backend, gpu } = view
  const restores = backend.contextRestoresOf(gpu)
  let kept = view.made.get(node) as Kept | undefined
  if (kept?.restores !== restores) {
    // none yet, or a context that came back without them: start over, the stale ones freed
    kept?.life.abort()
    const life = new AbortController()
    const byMeshes = new Map()
    kept = { version: node.version, restores, byMeshes, spare: [], life }
    view.made.set(node, kept)
  }
  if (kept.version !== node.version) {
    // another shape: its recordings are recorded into again as sizes are drawn; those left over from the change before are freed
    for (const left of kept.spare) left.life.abort()
    kept.spare = [...kept.byMeshes.values()]
    kept.byMeshes = new Map()
    kept.version = node.version
  }
  let recorded = kept.byMeshes.get(meshes)
  if (recorded === undefined) {
    // one the version before had, emptied, or a new one; each mesh in its own colour, and the node's tint and place given at each replay
    recorded = kept.spare.pop()
    if (recorded) {
      backend.rerecord(recorded.recording)
      recorded.reads.abort() // what it held before is gone: its strips aren't read anymore
      recorded.reads = new AbortController()
    } else {
      const life = new AbortController()
      const signal = AbortSignal.any([
        view.signal,
        kept.life.signal,
        life.signal,
      ])
      const recording = backend.recording(gpu, { signal })
      recorded = { recording, life, signal, reads: new AbortController() }
      counted(view, 'recordings', signal)
    }
    const readUntil = AbortSignal.any([recorded.signal, recorded.reads.signal])
    for (const { positions, color, paint, uvs } of meshes) {
      const { texture, gradient } = paintOf(view, paint, readUntil) // replayed without asking for its strips again: they stay until it is recorded again or ends
      backend.addTriangles(recorded.recording, texture, {
        positions,
        ...(uvs && { uvs }),
        tint: color,
        ...(gradient && { gradient }),
      })
    }
    backend.seal(recorded.recording)
    kept.byMeshes.set(meshes, recorded)
  }
  return recorded.recording
}

/**
 * A smooth graphics node, its edges' coverage worked out on the GPU
 * where they land (cable's smooth shapes). Batched (`batchMode`), its
 * shapes are moved into the shared smooth batch on every draw, with the
 * smooth nodes around it: one draw call for many. Kept, they were
 * recorded once and are replayed under its matrix and tint, after what
 * is batched before, so the order holds. Inside a render group they are
 * recorded in the group's space with its other smooth leaves, a run of
 * their own. Writing a mask, or measuring, takes its shapes as plain
 * triangles: the stencil and a box have no coverage to keep.
 */
function drawSmooth(
  view: Drawing,
  node: SmoothGraphics,
  world: Matrix,
  tint: Tint,
): void {
  if (tint[3] <= 0) return
  const shade = premultipliedTint(tint)
  if (view.masking || view.measuring) {
    const triangles = smoothTrianglesOf(
      node,
      world,
      view.curveTolerance,
      view.resolution,
    )
    for (const positions of triangles)
      view.backend.addTriangles(batchFor(view, 'plain'), null, {
        positions,
        tint: shade,
      })
    return
  }
  const recording = view.recording
  const onScreen = recording ? times(recording.outer, world) : world // inside a render group, `world` is the group's space: curves are rounded for where the group is
  const parts = smoothPartsOf(node, scaleOf(onScreen), view.curveTolerance)
  // the node's dashes, given at the draw as the tint is: no shape built or recorded again
  if (node.dash) {
    const { dash, gap } = node.dash
    if (!(dash >= 0 && gap >= 0 && Number.isFinite(dash + gap)))
      throw new Error(
        `island: a smooth graphics node's dash takes dash and gap of 0 or more, not ${dash} and ${gap}`,
      )
  }
  const dash = node.dash
    ? { ...node.dash, resolution: view.resolution }
    : undefined
  const dashes = dashedSmooth(node, parts)
  if (!recording && keptSmooth(node, parts)) {
    const recorded = smoothRecordingOf(
      view,
      node,
      parts,
      view.resolution,
      dashes,
    )
    drawActive(view) // what is batched before draws first
    view.active = null
    const { blend, stencil } = view.wanted
    view.backend.replay(view.gpu, recorded, {
      ...{ target: view.target, blend, stencil },
      matrix: world,
      tint: shade,
      dash,
    })
    return
  }
  const readUntil = recording?.signal ?? null // a render group's recording draws the strips it reads until it ends
  const shapes = smoothShapesOf(view, parts, view.resolution, readUntil)
  const kind = dashes ? 'dashedSmooth' : 'smooth'
  view.backend.addSmooth(batchFor(view, kind), shapes, {
    matrix: world,
    tint: shade,
    dash,
  })
}

/**
 * Vertices from which `auto` keeps a smooth node on the GPU: below,
 * moving its joints into the smooth batch costs less than a draw call of
 * its own. Measured: 500 smooth polygons of n vertices turning, batched
 * or kept, cost the same at about 140 vertices (4.3 to 4.5 ms a frame,
 * JS and GPU, NVIDIA RTX 2050). A round rectangle, a star, a small
 * circle or a line has 4 to 84: batched.
 */
const KEPT_SMOOTH_VERTICES = 140

/** Whether the node draws dashes (its `dash`, or a stroke's own): what has them goes into a smooth batch or recording made with them, the rest into one that pays nothing for them. */
function dashedSmooth(
  node: SmoothGraphics,
  parts: readonly SmoothPart[],
): boolean {
  if (node.dash) return true
  for (const part of parts) if (part.dash) return true
  return false
}

function keptSmooth(
  node: SmoothGraphics,
  parts: readonly SmoothPart[],
): boolean {
  if (node.batchMode !== 'auto') return node.batchMode === 'no-batch'
  let vertices = 0
  for (const { vertices: v } of parts) vertices += v.length / 9
  return vertices >= KEPT_SMOOTH_VERTICES
}

/**
 * What `prepare` makes of a smooth graphics node: when it is kept on the
 * GPU, its recording at the size `world` draws it and the draw's
 * `resolution`, so its first draw only replays it; batched, the smooth
 * batch it is moved into.
 */
export function prepareSmooth(
  view: Drawing,
  node: SmoothGraphics,
  world: Matrix,
  tolerance: number,
  resolution: number,
): void {
  const parts = smoothPartsOf(node, scaleOf(world), tolerance)
  const dashes = dashedSmooth(node, parts)
  if (keptSmooth(node, parts))
    smoothRecordingOf(view, node, parts, resolution, dashes)
  else batchOf(view, dashes ? 'dashedSmooth' : 'smooth') // the smooth batch and its shader, so its first draw doesn't compile them
}

/** A smooth node's recordings in one renderer: for which version and restore of the context, by its parts and the draw's resolution, solid or with dashes, and their life. */
interface SmoothKept {
  readonly version: number
  readonly restores: number
  readonly byParts: Map<
    readonly SmoothPart[],
    Map<number, { solid?: Handle<'recording'>; dashed?: Handle<'recording'> }>
  >
  readonly life: AbortController
}

/**
 * The node's parts for this size (`parts`, made once for each by
 * `smoothPartsOf`), recorded on the GPU: made on their first draw,
 * kept while the node is unchanged and the context isn't lost, every
 * size drawn kept, all freed by a change. A `pixelLine` is recorded for
 * the draw's `resolution` too (its width is in CSS pixels, the
 * recording's in target pixels), so a cache drawn at another one has
 * its own. With `dashes` it is recorded with them: a solid node given a
 * `dash` is recorded once more, and keeps both.
 */
function smoothRecordingOf(
  view: Drawing,
  node: SmoothGraphics,
  parts: readonly SmoothPart[],
  resolution: number,
  dashes: boolean,
): Handle<'recording'> {
  const { backend, gpu } = view
  const restores = backend.contextRestoresOf(gpu)
  let kept = view.made.get(node) as SmoothKept | undefined
  if (kept?.version !== node.version || kept.restores !== restores) {
    // another shape, or a context that came back without them: start over, the old ones freed
    kept?.life.abort()
    const life = new AbortController()
    kept = { version: node.version, restores, byParts: new Map(), life }
    view.made.set(node, kept)
  }
  let byResolution = kept.byParts.get(parts)
  if (!byResolution) {
    byResolution = new Map()
    kept.byParts.set(parts, byResolution)
  }
  const at = pixelLineAt(parts, resolution)
  let both = byResolution.get(at)
  if (!both) {
    both = {}
    byResolution.set(at, both)
  }
  const which = dashes ? 'dashed' : 'solid'
  let recorded = both[which]
  if (recorded === undefined) {
    const signal = AbortSignal.any([view.signal, kept.life.signal])
    const shapes = smoothShapesOf(view, parts, resolution, signal) // replayed without asking for its strips again: they stay until it ends
    recorded = backend.recordSmooth(gpu, shapes, { signal, dashes })
    counted(view, 'recordings', signal)
    both[which] = recorded
  }
  return recorded
}

/** The resolution a node's shapes depend on: only a pixel line's width does (it is in CSS pixels, the shapes' in target pixels), so 0 for the rest. */
function pixelLineAt(parts: readonly SmoothPart[], resolution: number): number {
  return parts.some((part) => part.pixelLine) ? resolution : 0
}

/**
 * The parts as the backend takes smooth shapes, each with its paint and
 * its width in target pixels: made once per set of parts (and draw
 * resolution, for a pixel line), so a batched node makes no objects per
 * frame. Kept with the parts, which `smoothPartsOf` keeps per version.
 * The gradient strips they read are asked for on every call, as a
 * batched graphics node's are: among the most recently used, kept until
 * `readUntil` for a recording, and one freed since is painted again,
 * the shapes made again with it.
 */
function smoothShapesOf(
  view: Drawing,
  parts: readonly SmoothPart[],
  resolution: number,
  readUntil: AbortSignal | null,
): readonly SmoothShape<unknown>[] {
  let byResolution = view.made.get(parts) as
    Map<number, readonly SmoothShape<unknown>[]> | undefined
  if (!byResolution) {
    byResolution = new Map()
    view.made.set(parts, byResolution)
  }
  const at = pixelLineAt(parts, resolution)
  const kept = byResolution.get(at)
  if (kept) {
    let stripsUnchanged = true
    for (const [i, part] of parts.entries()) {
      const shape = kept[i]!
      if (!shape.gradient) continue
      const now = paintOf(view, part.paint, readUntil)
      if (now.texture !== shape.texture) stripsUnchanged = false
    }
    if (stripsUnchanged) return kept
  }
  const shapes = parts.map((part) => {
    const { texture, gradient } = paintOf(view, part.paint, readUntil)
    // a pixel line's width and dashes are in CSS pixels; the shapes' in target pixels
    const width = part.pixelLine ? part.width * resolution : part.width
    const k = part.pixelLine ? resolution : 1
    const dash = part.dash && {
      dash: part.dash.dash * k,
      gap: part.dash.gap * k,
    }
    return {
      ...{ vertices: part.vertices, indices: part.indices, width },
      ...{ travel: part.travel, dash },
      ...{ pixelLine: part.pixelLine, miterLimit: part.miterLimit },
      ...{ tint: part.color, texture, uv: part.uv },
      ...(gradient && { gradient }),
    }
  })
  byResolution.set(at, shapes)
  return shapes
}

/** What a fill reads besides its colour: a texture, and how it reads it when that is a gradient's strip. */
interface Painted {
  readonly texture: unknown
  readonly gradient: TriangleSet['gradient'] | null
}

/** A colour alone: no texture. */
const NO_PAINT: Painted = { texture: null, gradient: null }

/** What a gradient paint reads, worked out once per paint: the key of its strip (its stops) and how the GPU reads the strip. */
interface GradientRead {
  readonly key: string
  readonly gradient: NonNullable<TriangleSet['gradient']>
}

/**
 * Gradient strips a renderer keeps: past them, the least recently used
 * that no recording reads is freed (made again if it comes back). Each
 * is 1024 × 1 pixels, 4 KB: 256 hold 1 MB of the GPU, and a gradient
 * whose colours animate makes a new one every frame.
 */
const GRADIENT_STRIPS_KEPT = 256

/**
 * What a fill reads besides its colour: a pattern's or texture fill's
 * texture, worked out once per paint (frozen, a paint can't go stale),
 * or a gradient's strip and how the GPU reads it. The strip is painted
 * once per renderer for each set of stops and kept while it is among
 * the most recently used (`gradientStripOf`), or while a recording
 * reads it (until `readUntil` aborts): gradients with equal stops share it,
 * linear or radial, wherever each is placed, so a gradient made anew
 * each frame to move, turn or grow keeps one strip.
 */
function paintOf(
  view: Drawing,
  paint: Paint | null,
  readUntil: AbortSignal | null,
): Painted {
  if (!paint) return NO_PAINT
  if (paint.kind !== 'linearGradient' && paint.kind !== 'radialGradient') {
    let painted = view.made.get(paint) as Painted | undefined
    if (!painted) {
      painted = { texture: paint.texture, gradient: null }
      view.made.set(paint, painted)
    }
    return painted
  }
  let read = view.made.get(paint) as GradientRead | undefined
  if (!read) {
    // each colour as its numbers: 'red' and '#f00' are one gradient
    const stops = paint.colorStops.map(({ offset, color }) => [
      offset,
      ...straight(color, 'island'),
    ])
    const key = JSON.stringify(stops)
    const spread = paint.wrapMode
    if (paint.kind === 'linearGradient')
      read = { key, gradient: { kind: 'linear', spread } }
    else {
      const { kind, r0, dr } = radialSpaceOf(paint)
      read = { key, gradient: { kind, spread, r0, dr } }
    }
    view.made.set(paint, read)
  }
  const strip = gradientStripOf(view, read.key, paint.colorStops)
  if (readUntil && !readUntil.aborted) {
    // read by a recording, which draws it without asking for it again: kept until `readUntil` aborts (the recording ends, or is recorded again)
    strip.pins++
    const unpin = () => strip.pins--
    readUntil.addEventListener('abort', unpin, { once: true })
  }
  return { texture: strip.texture, gradient: read.gradient }
}

/**
 * The strip of the stops `key` names, now the most recently used:
 * painted when it isn't kept (never painted, or freed since). Past
 * `GRADIENT_STRIPS_KEPT`, the least recently used that no recording
 * reads is freed, but none the draw under way used: its batch may not
 * have drawn it yet, and more gradients in one draw than the strips
 * kept would paint them all again in the next.
 */
function gradientStripOf(
  view: Drawing,
  key: string,
  colorStops: readonly ColorStop[],
): GradientStrip {
  const { gradients } = view
  let strip = gradients.get(key)
  if (strip) {
    gradients.delete(key) // back in at the end: the most recently used
    gradients.set(key, strip)
    strip.usedInDraw = view.draws
    return strip
  }
  const life = new AbortController()
  const signal = AbortSignal.any([view.signal, life.signal])
  const pixels = gradientStrip(colorStops) // straight bytes: the upload premultiplies them, as a picture's
  const texture = view.backend.texture(
    view.gpu,
    new ImageData(pixels, pixels.length / 4, 1),
    { scaleMode: 'linear', signal },
  )
  counted(view, 'gradients', signal)
  strip = { texture, life, pins: 0, usedInDraw: view.draws }
  gradients.set(key, strip)
  for (const [oldKey, old] of gradients) {
    if (gradients.size <= GRADIENT_STRIPS_KEPT || old === strip) break
    if (old.pins > 0 || old.usedInDraw === view.draws) continue
    old.life.abort()
    gradients.delete(oldKey)
  }
  return strip
}

/**
 * A mesh with its own program: what is batched draws first, then one
 * draw call, given the scene's matrices and its tint where its program
 * reads them, under the draw's blend and stencil. As a mask's shape, or
 * measured, the triangles it covers stand for it.
 */
function drawShaderMesh(
  view: Drawing,
  node: ShaderMesh,
  world: Matrix,
  tint: Tint,
): void {
  if (tint[3] <= 0) return
  const shade = premultipliedTint(tint)
  if (view.masking || view.measuring) {
    view.backend.addTriangles(batchFor(view, 'plain'), null, {
      positions: moved(node.positions, world),
      tint: shade,
    })
    return
  }
  drawActive(view) // what is batched before draws first
  view.active = null
  const { blend, stencil } = view.wanted
  const [a, b, c, d, tx, ty] = world
  view.backend.render(view.gpu, {
    program: node.program,
    attributes: node.attributes,
    uniforms: node.uniforms,
    samplers: node.samplers,
    vertices: node.vertices,
    primitive: node.primitive,
    ...(node.indices !== null && { indices: node.indices }),
    instances: node.instances,
    optionalUniforms: {
      uProjectionMatrix: view.backend.projectionOf(view.gpu, view.target),
      uWorldTransformMatrix: [1, 0, 0, 0, 1, 0, 0, 0, 1], // no render group of Pixi's: its matrix is in uTransformMatrix
      uTransformMatrix: [a, b, 0, c, d, 0, tx, ty, 1],
      uColor: shade,
    },
    ...{ target: view.target, blend, stencil },
  })
}

/** Textured triangles (a mesh, a bendable, a path strip), moved to the surface. */
function drawMesh(
  view: Drawing,
  node: Triangles | PathStrip,
  world: Matrix,
  tint: Tint,
): void {
  if (tint[3] <= 0) return
  const { positions, uvs } = flat(node)
  if (positions.length === 0) return
  const triangles = {
    positions: moved(positions, world),
    uvs,
    tint: premultipliedTint(tint),
  }
  view.backend.addTriangles(batchFor(view, 'plain'), node.texture, triangles)
}
