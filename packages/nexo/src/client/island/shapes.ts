import type { PixelGrid } from './backend'
import type { Matrix } from './matrix'
import type { NineSlice, Sprite, Tiling } from './nodes'

/** One rectangle to draw, in the node's own pixels, and the part of the texture it shows. */
export interface Piece {
  /** `[left, top, right, bottom]` around the node's anchor. */
  readonly rect: readonly [number, number, number, number]
  /**
   * Where each corner reads the texture, from 0 to 1 (beyond 1 repeats,
   * for a repeating texture): `[u, v]` for the top-left, top-right,
   * bottom-right and bottom-left corners, as `cornersOf` gives them.
   */
  readonly uv: readonly [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ]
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
 * trimming), a tiling's or a nine-slice's whole texture, over the
 * texture's resolution. Everything that draws, measures or hits a leaf
 * reads its size here.
 */
export function sizeOf(node: Leaf): { width: number; height: number } {
  const r = node.texture.resolution ?? 1
  if (node.kind !== 'sprite')
    return {
      width: node.width ?? node.texture.width / r,
      height: node.height ?? node.texture.height / r,
    }
  const frame = node.frame // a trimmed or turned one's size, upright and before trimming, is its seventh and eighth numbers
  return {
    width:
      node.width ?? (frame ? (frame[6] ?? frame[2]) : node.texture.width) / r,
    height:
      node.height ?? (frame ? (frame[7] ?? frame[3]) : node.texture.height) / r,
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

/**
 * A trimmed frame is drawn where its rectangle sat in its picture, the
 * node's box being the whole picture. A turned one's corners read its
 * rectangle as Pixi's `Texture.updateUvs` does, and on a quarter turn
 * its rectangle stands with its sides swapped, as Pixi's
 * `updateQuadBounds` draws a rotated atlas frame. The frame is in the
 * texture's pixels: its own size is scaled by the texture's resolution.
 */
function spritePiece(node: Sprite): Piece {
  // number by number, with no frame, size or box made in between: this runs for every sprite, every frame
  const texture = node.texture
  const frame: readonly (number | undefined)[] | null = node.frame // a plain frame has no trim or turn: its last five are undefined
  const x = frame ? frame[0]! : 0
  const y = frame ? frame[1]! : 0
  const w = frame ? frame[2]! : texture.width
  const h = frame ? frame[3]! : texture.height
  const turn = frame?.[8] ?? 0
  if (UX[turn] === undefined) throw notATurn(turn)
  const vertical = (turn & 3) === 2 // a quarter turn, Pixi's groupD8.isVertical: the rectangle lies on its side
  const uprightWidth = vertical ? h : w
  const uprightHeight = vertical ? w : h
  const sourceWidth = frame?.[6] ?? uprightWidth
  const sourceHeight = frame?.[7] ?? uprightHeight
  const resolution = texture.resolution ?? 1
  const width = node.width ?? sourceWidth / resolution
  const height = node.height ?? sourceHeight / resolution
  const sx = width / sourceWidth
  const sy = height / sourceHeight
  const l = 0 - node.anchor[0] * width + (frame?.[4] ?? 0) * sx // never -0, as boxOf
  const t = 0 - node.anchor[1] * height + (frame?.[5] ?? 0) * sy
  const tw = texture.width
  const th = texture.height
  const r = turn * 8 // where its corners' reads start in READS
  return {
    rect: [l, t, l + uprightWidth * sx, t + uprightHeight * sy],
    uv: [
      (x + w * READS[r]!) / tw,
      (y + h * READS[r + 1]!) / th,
      (x + w * READS[r + 2]!) / tw,
      (y + h * READS[r + 3]!) / th,
      (x + w * READS[r + 4]!) / tw,
      (y + h * READS[r + 5]!) / th,
      (x + w * READS[r + 6]!) / tw,
      (y + h * READS[r + 7]!) / th,
    ],
  }
}

/**
 * Pixi's groupD8, its 16 turns and mirrors: where each sends the
 * picture's x axis (`UX`, `UY`) and its y axis (`VX`, `VY`). The odd
 * ones are turns of 45°, their axes diagonal.
 */
const UX = [1, 1, 0, -1, -1, -1, 0, 1, 1, 1, 0, -1, -1, -1, 0, 1]
const UY = [0, 1, 1, 1, 0, -1, -1, -1, 0, 1, 1, 1, 0, -1, -1, -1]
const VX = [0, -1, -1, -1, 0, 1, 1, 1, 0, 1, 1, 1, 0, -1, -1, -1]
const VY = [1, 1, 0, -1, -1, -1, 0, 1, -1, -1, 0, 1, 1, 1, 0, -1]

const notATurn = (turn: number) =>
  new RangeError(
    `island: a frame's turn is one of groupD8's, a whole number from 0 to 15; got ${turn}`,
  )

/**
 * Where each turn's quad reads its frame's rectangle, eight numbers a
 * turn: across and down, 0 to 1, for the top-left, top-right,
 * bottom-right and bottom-left corners. Each is the corner (-1 or 1
 * from the middle) sent by the turn, cut to -1, 0 or 1, as Pixi's
 * `updateUvs` works it out. Worked out once: read for every sprite,
 * every frame.
 */
const READS = UX.flatMap((_, turn) =>
  [
    [-1, -1], // top-left
    [1, -1], // top-right
    [1, 1], // bottom-right
    [-1, 1], // bottom-left
  ].flatMap(([cornerX, cornerY]) => [
    (1 + Math.sign(UX[turn]! * cornerX! + VX[turn]! * cornerY!)) / 2,
    (1 + Math.sign(UY[turn]! * cornerX! + VY[turn]! * cornerY!)) / 2,
  ]),
)

/** The pattern runs past 1, moved back by the offset, each tile the texture's size (over its resolution) times tileScale. */
function tilingPiece(node: Tiling): Piece {
  const r = node.texture.resolution ?? 1
  const width = (node.texture.width / r) * node.tileScale[0]
  const height = (node.texture.height / r) * node.tileScale[1]
  const [u0, v0] = [(0 - node.offset[0]) / width, (0 - node.offset[1]) / height] // never -0
  const size = sizeOf(node)
  return {
    rect: boxOf(node.anchor, size.width, size.height),
    uv: uvOfRect(u0, v0, u0 + size.width / width, v0 + size.height / height),
  }
}

/**
 * Three columns and three rows: the borders keep their texture size
 * (over its resolution), the middle stretches. A box smaller than its
 * borders shrinks them all alike, as Pixi's NineSliceGeometry, so its
 * columns never cross.
 */
function nineSlicePieces(node: NineSlice): Piece[] {
  const { width: boxWidth, height: boxHeight } = sizeOf(node)
  const [left, top, right, bottom] = boxOf(node.anchor, boxWidth, boxHeight)
  // the borders and the texture in scene pixels: both over its resolution, so where they read it stays put
  const resolution = node.texture.resolution ?? 1
  const [l, t, r, b] = node.borders.map(
    (side) => side / resolution,
  ) as typeof node.borders
  const fit = Math.min(
    boxWidth >= l + r ? 1 : boxWidth / (l + r), // >=: no borders is 1, never 0 / 0
    boxHeight >= t + b ? 1 : boxHeight / (t + b),
  )
  const w = node.texture.width / resolution
  const h = node.texture.height / resolution
  const xs = [left, left + l * fit, right - r * fit, right]
  const ys = [top, top + t * fit, bottom - b * fit, bottom]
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
    uv: uvOfRect(us[col]!, vs[row]!, us[col + 1]!, vs[row + 1]!),
  }
}

/** An upright rectangle of a texture, from `u0, v0` to `u1, v1`, as its corners' uv: top-left first, as `cornersOf`. */
export function uvOfRect(
  u0: number,
  v0: number,
  u1: number,
  v1: number,
): Piece['uv'] {
  return [u0, v0, u1, v0, u1, v1, u0, v1]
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
