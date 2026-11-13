import type { TextureLike } from './backend'
import type { Graphics } from './graphics'
import type { BitmapText } from './font/bitmap-text'
import type { Text } from './text'
import type { PathStrip, Triangles } from './triangles'
import type { Placement } from './matrix'

/** What every node has: where it is, how see-through, whether it's drawn, and its order among siblings. */
export interface Common extends Placement {
  x: number
  y: number
  /** In radians. */
  rotation: number
  scaleX: number
  scaleY: number
  /** 0 to 1, multiplied down the tree. */
  alpha: number
  visible: boolean
  /** Higher draws over lower among siblings; equal ones keep the order they were added in. */
  z: number
  /** How it mixes with what's below: `inherit` (the default) takes its group's, `normal` at the top. */
  blendMode: BlendMode
  /** A shape that shows only what's inside it (or, `inverse`, outside it): none by default. */
  mask: Mask | null
}

/**
 * How a node mixes with what's below, as Pixi names them: `normal` lays
 * it over, `add` adds light, `multiply` darkens, `screen` lightens,
 * `erase` cuts its shape out; `inherit` takes its group's.
 */
export type BlendMode =
  'inherit' | 'normal' | 'add' | 'multiply' | 'screen' | 'erase'

/**
 * A shape mask: `node`'s shape (every leaf in it; a sprite counts as its
 * rectangle) hides what's outside it, or with `inverse` what's inside.
 * The mask node isn't drawn as itself and needn't be in the tree; it is
 * placed in the masked node's own space, so it moves with it.
 */
export interface Mask {
  readonly node: Node
  readonly inverse?: boolean
}

/** A rectangle of a texture: `[x, y, width, height]` in the texture's pixels. */
export type Frame = readonly [number, number, number, number]

/** What every leaf has besides `Common`: its texture, its size and where its pivot is. */
interface Leaf extends Common {
  texture: TextureLike
  /** The point that sits at x, y, from 0 to 1: `[0.5, 0.5]` is its centre. */
  pivot: [number, number]
  /** Its size in scene pixels. */
  width: number
  height: number
}

/** A node that holds others and moves them together. Groups nest. */
export interface Group extends Common {
  readonly kind: 'group'
  readonly children: Node[]
}

/** A texture, or a frame of it, in the scene. */
export interface Sprite extends Leaf {
  readonly kind: 'sprite'
  /** The part of the texture drawn: all of it by default. */
  frame: Frame
}

/** A texture repeated over an area. The texture must be made with `wrap: 'repeat'`. */
export interface Tiling extends Leaf {
  readonly kind: 'tiling'
  /** How far the pattern is moved inside the area, in scene pixels: change it to scroll. */
  offset: [number, number]
}

/** A texture stretched in the middle, its corners kept as they are. */
export interface NineSlice extends Leaf {
  readonly kind: 'nineSlice'
  /** `[left, top, right, bottom]` in the texture's pixels: what doesn't stretch. */
  borders: [number, number, number, number]
}

export type Node =
  | Group
  | Sprite
  | Tiling
  | NineSlice
  | Graphics
  | Triangles
  | PathStrip
  | Text
  | BitmapText

export const COMMON = (): Common => ({
  x: 0,
  y: 0,
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
  alpha: 1,
  visible: true,
  z: 0,
  blendMode: 'inherit',
  mask: null,
})

/** What a leaf starts with: in place, its pivot at the top left. */
const leafBase = () => ({ ...COMMON(), pivot: [0, 0] as [number, number] })

const sizeOf = (texture: TextureLike) => ({
  width: texture.width,
  height: texture.height,
})

/** The fields a leaf's maker takes. */
type Fields<T> = Partial<Omit<T, 'kind' | 'texture'>>

/**
 * An empty group, as plain data: change its fields whenever you like.
 *
 *   const fleet = group({ x: 100, rotation: 0.3 })
 */
export function group(fields: Partial<Common> = {}): Group {
  return { ...COMMON(), ...fields, kind: 'group', children: [] }
}

/**
 * A texture, or a frame of it, in the scene, as plain data; the frame's
 * size by default.
 *
 *   const coin = sprite(sheet, { frame: [32, 0, 16, 16], pivot: [0.5, 0.5] })
 */
export function sprite(
  texture: TextureLike,
  fields: Fields<Sprite> = {},
): Sprite {
  const frame = fields.frame ?? ([0, 0, texture.width, texture.height] as const)
  const base = { ...leafBase(), width: frame[2], height: frame[3] }
  return { ...base, ...fields, frame, kind: 'sprite', texture }
}

/**
 * A texture repeated over `width × height`; the texture must be made with
 * `wrap: 'repeat'`, and whole: a frame of a sheet can't repeat by itself.
 *
 *   const floor = tiling(stone, { width: 400, height: 32 })
 */
export function tiling(
  texture: TextureLike,
  fields: Fields<Tiling> = {},
): Tiling {
  const base = { ...leafBase(), ...sizeOf(texture), offset: [0, 0] }
  return { ...base, ...fields, kind: 'tiling', texture } as Tiling
}

/**
 * A texture stretched to `width × height`, its `borders` kept: a frame or
 * a button that grows without blurring its corners.
 *
 *   const box = nineSlice(frameTexture, { width: 200, height: 80, borders: [8, 8, 8, 8] })
 */
export function nineSlice(
  texture: TextureLike,
  fields: Fields<NineSlice> = {},
): NineSlice {
  const base = { ...leafBase(), ...sizeOf(texture), borders: [0, 0, 0, 0] }
  return { ...base, ...fields, kind: 'nineSlice', texture } as NineSlice
}
