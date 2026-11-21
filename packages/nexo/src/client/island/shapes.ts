import type { PixelGrid } from './backend'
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

/**
 * A leaf's size in scene pixels: its own `width` and `height`, or where
 * they are `null` what it shows: a sprite's frame (a trimmed one before
 * trimming), a tiling's or a nine-slice's whole texture. Everything that
 * draws, measures or hits a leaf reads its size here.
 */
export function sizeOf(node: Leaf): { width: number; height: number } {
  if (node.kind !== 'sprite')
    return {
      width: node.width ?? node.texture.width,
      height: node.height ?? node.texture.height,
    }
  const frame = node.frame // a trimmed one's size before trimming is its last two numbers
  return {
    width: node.width ?? (frame ? (frame[6] ?? frame[2]) : node.texture.width),
    height:
      node.height ?? (frame ? (frame[7] ?? frame[3]) : node.texture.height),
  }
}

/** A block's rectangle around its anchor: `[left, top, right, bottom]`. */
export function boxOf(
  anchor: readonly [number, number],
  width: number,
  height: number,
): [number, number, number, number] {
  const [left, top] = [0 - anchor[0] * width, 0 - anchor[1] * height] // never -0
  return [left, top, left + width, top + height]
}

/** A trimmed frame is drawn where its rectangle sat in its picture, the node's box being the whole picture. */
function spritePiece(node: Sprite): Piece {
  // number by number, with no frame, size or box made in between: this runs for every sprite, every frame
  const texture = node.texture
  const frame: readonly (number | undefined)[] | null = node.frame // a plain frame has no trim: its last four are undefined
  const x = frame ? frame[0]! : 0
  const y = frame ? frame[1]! : 0
  const w = frame ? frame[2]! : texture.width
  const h = frame ? frame[3]! : texture.height
  const sourceWidth = frame?.[6] ?? w
  const sourceHeight = frame?.[7] ?? h
  const width = node.width ?? sourceWidth
  const height = node.height ?? sourceHeight
  const sx = width / sourceWidth
  const sy = height / sourceHeight
  const l = 0 - node.anchor[0] * width + (frame?.[4] ?? 0) * sx // never -0, as boxOf
  const t = 0 - node.anchor[1] * height + (frame?.[5] ?? 0) * sy
  return {
    rect: [l, t, l + w * sx, t + h * sy],
    uv: [
      x / texture.width,
      y / texture.height,
      (x + w) / texture.width,
      (y + h) / texture.height,
    ],
  }
}

/** The pattern runs past 1, moved back by the offset, one texture pixel per scene pixel. */
function tilingPiece(node: Tiling): Piece {
  const { width, height } = node.texture
  const [u0, v0] = [(0 - node.offset[0]) / width, (0 - node.offset[1]) / height] // never -0
  const size = sizeOf(node)
  return {
    rect: boxOf(node.anchor, size.width, size.height),
    uv: [u0, v0, u0 + size.width / width, v0 + size.height / height],
  }
}

/** Three columns and three rows: the borders keep their texture size, the middle stretches. */
function nineSlicePieces(node: NineSlice): Piece[] {
  const { width: boxWidth, height: boxHeight } = sizeOf(node)
  const [left, top, right, bottom] = boxOf(node.anchor, boxWidth, boxHeight)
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

/** Whole target pixels: the grid a node's own `roundPixels` snaps to. */
export const WHOLE_PIXELS: PixelGrid = { size: 1, origin: [0, 0] }

/**
 * Every point (`[x0, y0, x1, y1, …]`) moved to the nearest corner of
 * `grid`, as the backend snaps vertices (`Flush.pixelGrid`): halves go
 * up, as cable's shader's `floor(v + 0.5)` does.
 */
export function snapped(
  positions: readonly number[],
  grid: PixelGrid,
): number[] {
  const { size, origin } = grid
  return positions.map((v, i) => {
    const o = origin[i % 2]!
    return Math.floor((v - o) / size + 0.5) * size + o
  })
}
