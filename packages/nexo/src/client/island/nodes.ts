import type { TextureLike } from './backend'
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
}

/** A node that holds others and moves them together. Groups nest. */
export interface Group extends Common {
  readonly kind: 'group'
  readonly children: Node[]
}

/** A texture in the scene. */
export interface Sprite extends Common {
  readonly kind: 'sprite'
  texture: TextureLike
  /** The point of the texture that sits at x, y, from 0 to 1: `[0.5, 0.5]` is its centre. */
  pivot: [number, number]
  /** Its size in scene pixels: the texture's own by default. */
  width: number
  height: number
}

export type Node = Group | Sprite

const COMMON = (): Common => ({
  x: 0,
  y: 0,
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
  alpha: 1,
  visible: true,
  z: 0,
})

/**
 * An empty group, as plain data: change its fields whenever you like.
 *
 *   const fleet = group({ x: 100, rotation: 0.3 })
 */
export function group(fields: Partial<Common> = {}): Group {
  return { ...COMMON(), ...fields, kind: 'group', children: [] }
}

/**
 * A texture in the scene, as plain data.
 *
 *   const ship = sprite(image, { x: 10, y: 20, pivot: [0.5, 0.5] })
 */
export function sprite(
  texture: TextureLike,
  fields: Partial<Omit<Sprite, 'kind' | 'texture'>> = {},
): Sprite {
  const size = { width: texture.width, height: texture.height }
  return {
    ...COMMON(),
    pivot: [0, 0],
    ...size,
    ...fields,
    kind: 'sprite',
    texture,
  }
}
