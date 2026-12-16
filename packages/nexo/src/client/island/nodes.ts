import type {
  BlendMode,
  ColorSource,
  Common as LineCommon,
  Frame,
  Mask as LineMask,
  TextureLike,
} from '../line/nodes'
import type { Graphics, SmoothGraphics } from './graphics'
import type { BitmapText } from './font/bitmap-text'
import type { Particles } from './particles'
import type { Text } from './text'
import type { PathStrip, Triangles } from './triangles'
import type { ShaderMesh } from './shader-mesh'

export type { BlendMode, Frame }

/** What every island node has: line's shared fields, its mask made of island's nodes, and its slant. */
export interface Common extends LineCommon {
  mask: Mask | null
  /**
   * A colour multiplied into everything it draws, and into everything in
   * it, down the tree as `alpha` is (Pixi's `tint`): white, the default,
   * changes nothing; `0xff0000` keeps only the red. Any opaque
   * `ColorSource`: its see-through part is `alpha`, so a colour with an
   * alpha of its own throws.
   */
  tint: ColorSource
  /**
   * How far its y axis leans, in radians: its vertical lines slant, the
   * bottom going right as `skewX` grows (y down). 0 by default.
   * `skewX: -θ, skewY: θ` is the same as `rotation: θ`.
   */
  skewX: number
  /** How far its x axis leans, in radians: its horizontal lines slant, the right end going down as `skewY` grows. 0 by default. */
  skewY: number
  /**
   * With `cullable`, the rectangle tested instead of what it covers,
   * `[x, y, width, height]` in its own space: nothing inside it is
   * measured. `null` (the default) measures it, as `boundsOf` does.
   */
  cullArea: readonly [number, number, number, number] | null
  /**
   * Drawn once into a texture of its own, then shown as one quad with its
   * own place, alpha, mask and filters: a still HUD of a hundred shapes
   * costs one quad a frame. `resolution` is real pixels per scene pixel
   * (the draw's by default), `antialias` as the surface by default,
   * `scaleMode` how the texture is read (`linear` by default). The
   * texture is made again only when these change, when the draw's
   * resolution does, or after `updateCacheTexture(node)`: a change
   * inside it shows only then. `null` (the default) draws it as it is,
   * and the texture is freed on the next draw.
   */
  cacheAsTexture: {
    readonly resolution?: number
    readonly antialias?: boolean
    readonly scaleMode?: 'nearest' | 'linear' | 'sharp'
  } | null
  /**
   * The layer it is drawn in, by name: a draw skips it, with everything
   * in it, and `draw(view, stage, { layer })` draws it, placed and faded
   * by its parents as always but over everything drawn before, with no
   * mask or filter of theirs. `null` (the default): drawn in its place.
   */
  layer: string | null
  /** Moved on by `updateCacheTexture`, so the next draw makes the cached texture again: read only. */
  readonly cacheVersion: number
}

/**
 * A shape mask: `node`'s shape (every leaf in it; a sprite counts as its
 * rectangle) hides what's outside it, or with `inverse` what's inside.
 * With `soft`, `node` is drawn as a picture and the masked node is kept
 * as much as its `channel` says (alpha by default; luminance or red),
 * pixel by pixel.
 * The mask node isn't drawn as itself and needn't be in the tree; it is
 * placed in the masked node's own space, so it moves with it.
 */
export type Mask = LineMask<Node>

/** What every leaf has besides `Common`: its texture (or a frame of it), its size and where its anchor is. */
interface Leaf extends Common {
  texture: TextureLike
  /**
   * The part of the texture shown, trimmed or turned (see `Frame`):
   * `null` (the default) is all of it, whatever the texture. A sprite
   * draws it, a nine-slice stretches it, a tiling repeats it.
   */
  frame: Frame | null
  /** The point that sits at x, y, from 0 to 1: `[0.5, 0.5]` is its centre. */
  anchor: [number, number]
  /**
   * Its size in scene pixels. `null` (the default) is what it shows:
   * its frame's (a trimmed frame's before trimming, upright), or its
   * whole texture's, so it follows a new texture or frame. A number keeps
   * that size whatever it shows.
   */
  width: number | null
  height: number | null
  /**
   * Its corners on whole target pixels when it is drawn (and hit), as
   * Pixi's `roundPixels` on one node: pixel art or text that never lands
   * between two pixels, while what is around it moves freely. False by
   * default; the renderer's own `roundPixels` rounds every node already.
   */
  roundPixels: boolean
}

/** A node that holds others and moves them together. Groups nest. */
export interface Group extends Common {
  readonly kind: 'group'
  readonly children: Node[]
  /**
   * Its children recorded once on the GPU, in the group's own space, and
   * drawn from there on every draw under the group's place, tint and
   * alpha (Pixi's `isRenderGroup`): moving, turning, scaling or fading
   * the group costs nothing per child. A change inside shows only after
   * `updateRenderGroup(group)`. Children with a mask, filters, a blend
   * mode of their own, `cacheAsTexture`, particles, signed-distance text
   * or a render group of their own are drawn as always, in their place
   * between the recorded ones. A `cullable` child throws: cull the group
   * itself. `false` by default.
   */
  renderGroup: boolean
  /** Moved on by `updateRenderGroup`, so the next draw records the group again: read only. */
  readonly renderGroupVersion: number
}

/** A texture, or a frame of it, in the scene. */
export interface Sprite extends Leaf {
  readonly kind: 'sprite'
}

/**
 * A texture, or a frame of it, repeated over an area. A whole texture
 * must be made with `wrap: 'repeat'`; a frame is repeated by a shader of
 * its own, in a draw call of its own.
 */
export interface Tiling extends Leaf {
  readonly kind: 'tiling'
  /** How far the pattern is moved inside the area, in scene pixels: change it to scroll. */
  offset: [number, number]
  /** How much each tile is stretched, `[x, y]`: `[2, 2]` draws the texture twice its size. The offset stays in scene pixels. */
  tileScale: [number, number]
}

/** A texture, or a frame of it, stretched in the middle, its corners kept as they are. */
export interface NineSlice extends Leaf {
  readonly kind: 'nineSlice'
  /** `[left, top, right, bottom]` in scene pixels, as Pixi's `leftWidth`…: what doesn't stretch, the same for a texture at any resolution. */
  borders: [number, number, number, number]
}

export type Node =
  | Group
  | Sprite
  | Tiling
  | NineSlice
  | Graphics
  | SmoothGraphics
  | Triangles
  | PathStrip
  | Text
  | BitmapText
  | Particles
  | ShaderMesh

export const COMMON = (): Common => ({
  label: null,
  x: 0,
  y: 0,
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
  originX: 0,
  originY: 0,
  pivotX: 0,
  pivotY: 0,
  skewX: 0,
  skewY: 0,
  alpha: 1,
  tint: 0xffffff,
  visible: true,
  zIndex: 0,
  blendMode: 'inherit',
  mask: null,
  filters: [],
  filterArea: null,
  eventMode: 'passive',
  cursor: null,
  hitArea: null,
  interactiveChildren: true,
  cullable: false,
  cullableChildren: true,
  cullArea: null,
  cacheAsTexture: null,
  cacheVersion: 0,
  layer: null,
  listeners: {},
})

/**
 * The node's cached texture is made again on the next draw, with what
 * changed inside it since, as Pixi's `updateCacheTexture`. A node with
 * no `cacheAsTexture` has nothing to update: that throws.
 *
 *   score.content = '1200'
 *   updateCacheTexture(hud)
 */
export function updateCacheTexture(node: Node): void {
  if (!node.cacheAsTexture)
    throw new Error(
      'island: updateCacheTexture: this node has no cacheAsTexture, so nothing is cached; set node.cacheAsTexture = {} first',
    )
  ;(node as { cacheVersion: number }).cacheVersion++ // its one writer: read only everywhere else
}

/**
 * The render group is recorded again on the next draw, with what
 * changed inside it since: its children's places, colours, textures,
 * who is in it. Moving, turning, scaling or fading the group itself
 * needs none. A node that isn't a render group has nothing recorded:
 * that throws.
 *
 *   ships.children[3].x += 10
 *   updateRenderGroup(ships)
 */
export function updateRenderGroup(node: Node): void {
  if (node.kind !== 'group' || !node.renderGroup)
    throw new Error(
      'island: updateRenderGroup: this node is not a render group, so nothing is recorded; set group.renderGroup = true first',
    )
  ;(node as { renderGroupVersion: number }).renderGroupVersion++ // its one writer: read only everywhere else
}

/** What a leaf starts with: in place, its anchor at the top left, the size of what it shows. */
const leafBase = () => ({
  ...COMMON(),
  anchor: [0, 0] as [number, number],
  width: null,
  height: null,
  roundPixels: false,
  frame: null,
})

/** The fields a leaf's maker takes. */
type Fields<T> = Partial<Omit<T, 'kind' | 'texture'>>

/**
 * An empty group, as plain data: change its fields whenever you like.
 *
 *   const fleet = group({ x: 100, rotation: 0.3 })
 */
export function group(
  fields: Partial<Omit<Group, 'kind' | 'children'>> = {},
): Group {
  const own = { renderGroup: false, renderGroupVersion: 0 }
  return { ...COMMON(), ...own, ...fields, kind: 'group', children: [] }
}

/**
 * A texture, or a frame of it, in the scene, as plain data; the frame's
 * size while `width` and `height` are `null` (a trimmed frame's size
 * before trimming), so a new texture or frame brings its own size.
 *
 *   const coin = sprite(sheet, { frame: [32, 0, 16, 16], anchor: [0.5, 0.5] })
 *   coin.texture = gem // drawn, measured and hit at the gem's size
 */
export function sprite(
  texture: TextureLike,
  fields: Fields<Sprite> = {},
): Sprite {
  return { ...leafBase(), ...fields, kind: 'sprite', texture }
}

/**
 * A texture, or a frame of it, repeated over `width × height`. A whole
 * texture is repeated by the GPU (make it with `wrap: 'repeat'`) and
 * batched with the sprites; a frame of a sheet, trimmed or turned too, is
 * repeated by a shader of its own, in a draw call of its own, reading
 * only inside its rectangle. A trimmed frame's tile is its picture before
 * trimming, the see-through border left empty.
 *
 *   const floor = tiling(stone, { width: 400, height: 32 })
 *   const water = tiling(sheet, { frame: sheetFrames['water.png'], width: 400, height: 32 })
 */
export function tiling(
  texture: TextureLike,
  fields: Fields<Tiling> = {},
): Tiling {
  const base = {
    ...leafBase(),
    offset: [0, 0] as [number, number],
    tileScale: [1, 1] as [number, number],
  }
  return { ...base, ...fields, kind: 'tiling', texture }
}

/**
 * A texture, or a frame of it, stretched to `width × height`, its
 * `borders` kept: a frame or a button that grows without blurring its
 * corners. A trimmed frame is stretched over the whole box, its borders
 * measured from the edges of what it holds, as Pixi's NineSliceSprite
 * reads a trimmed texture; a turned one is read upright. Batched with the
 * sprites, frame or not.
 *
 *   const box = nineSlice(frameTexture, { width: 200, height: 80, borders: [8, 8, 8, 8] })
 *   const button = nineSlice(sheet, { frame: sheetFrames['button.png'], width: 200, height: 80, borders: [8, 8, 8, 8] })
 */
export function nineSlice(
  texture: TextureLike,
  fields: Fields<NineSlice> = {},
): NineSlice {
  const borders: [number, number, number, number] = [0, 0, 0, 0]
  const base = { ...leafBase(), borders }
  return { ...base, ...fields, kind: 'nineSlice', texture }
}
