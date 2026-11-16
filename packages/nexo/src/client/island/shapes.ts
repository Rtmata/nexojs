import type { Matrix } from './matrix'
import type { NineSlice, Sprite, Tiling } from './nodes'

/** One rectangle to draw, in the node's own pixels, and the part of the texture it shows. */
export interface Piece {
  /** `[left, top, right, bottom]` around the node's anchor. */
  readonly rect: readonly [number, number, number, number]
  /** `[u0, v0, u1, v1]` from 0 to 1 (beyond 1 repeats, for a repeating texture). */
  readonly uv: readonly [number, number, number, number]
}

export type Leaf = Sprite | Tiling | NineSlice

/** The rectangles a leaf is drawn as: one for a sprite or a tiling, nine for a nine-slice. */
export function piecesOf(node: Leaf): Piece[] {
  if (node.kind === 'sprite') return [spritePiece(node)]
  if (node.kind === 'tiling') return [tilingPiece(node)]
  return nineSlicePieces(node)
}

/** The node's whole rectangle around its anchor. */
function box(node: Leaf): [number, number, number, number] {
  const [left, top] = [
    0 - node.anchor[0] * node.width, // never -0
    0 - node.anchor[1] * node.height,
  ]
  return [left, top, left + node.width, top + node.height]
}

/** A trimmed frame is drawn where its rectangle sat in its picture, the node's box being the whole picture. */
function spritePiece(node: Sprite): Piece {
  const [x, y, w, h, trimX = 0, trimY = 0, sourceWidth = w, sourceHeight = h] =
    node.frame
  const { width, height } = node.texture
  const [left, top] = box(node)
  const [sx, sy] = [node.width / sourceWidth, node.height / sourceHeight]
  const [l, t] = [left + trimX * sx, top + trimY * sy]
  return {
    rect: [l, t, l + w * sx, t + h * sy],
    uv: [x / width, y / height, (x + w) / width, (y + h) / height],
  }
}

/** The pattern runs past 1, moved back by the offset, one texture pixel per scene pixel. */
function tilingPiece(node: Tiling): Piece {
  const { width, height } = node.texture
  const [u0, v0] = [(0 - node.offset[0]) / width, (0 - node.offset[1]) / height] // never -0
  return {
    rect: box(node),
    uv: [u0, v0, u0 + node.width / width, v0 + node.height / height],
  }
}

/** Three columns and three rows: the borders keep their texture size, the middle stretches. */
function nineSlicePieces(node: NineSlice): Piece[] {
  const [left, top, right, bottom] = box(node)
  const [l, t, r, b] = node.borders
  const { width: w, height: h } = node.texture
  const xs = [left, left + l, right - r, right]
  const ys = [top, top + t, bottom - b, bottom]
  const us = [0, l / w, 1 - r / w, 1]
  const vs = [0, t / h, 1 - b / h, 1]
  return [0, 1, 2].flatMap((row) =>
    [0, 1, 2].map((col) => cell(xs, ys, us, vs, col, row)),
  )
}

function cell(
  xs: number[],
  ys: number[],
  us: number[],
  vs: number[],
  col: number,
  row: number,
): Piece {
  return {
    rect: [xs[col]!, ys[row]!, xs[col + 1]!, ys[row + 1]!],
    uv: [us[col]!, vs[row]!, us[col + 1]!, vs[row + 1]!],
  }
}

/** A rectangle's four corners, top-left first, through the node's world transform. */
export function cornersOf(rect: Piece['rect'], world: Matrix): number[] {
  const [left, top, right, bottom] = rect
  const [a, b, c, d, tx, ty] = world
  // written out, not through `apply`: a pair per corner, for every quad every frame, is most of a sprite's draw
  return [
    a * left + c * top + tx,
    b * left + d * top + ty,
    a * right + c * top + tx,
    b * right + d * top + ty,
    a * right + c * bottom + tx,
    b * right + d * bottom + ty,
    a * left + c * bottom + tx,
    b * left + d * bottom + ty,
  ]
}
