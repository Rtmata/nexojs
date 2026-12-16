import type { PixelGrid, Quad, TextureLike, TilingRenderer } from './backend'
import type { Matrix } from './matrix'
import type { Frame, NineSlice, Sprite, Tiling } from './nodes'

/** One rectangle to draw, in the node's own pixels, and the part of the texture it shows. */
export interface Piece {
  /** `[left, top, right, bottom]` around the node's anchor. */
  readonly rect: readonly [number, number, number, number]
  /**
   * Where each corner reads the texture, from 0 to 1 (beyond 1 repeats,
   * for a repeating texture; a tiling of a frame's, in tiles): `[u, v]`
   * for the top-left, top-right, bottom-right and bottom-left corners, as
   * `cornersOf` gives them.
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
 * they are `null` what it shows: its frame (a trimmed one before
 * trimming), or its whole texture, over the texture's resolution.
 * Everything that draws, measures or hits a leaf reads its size here.
 */
export function sizeOf(node: Leaf): { width: number; height: number } {
  const r = node.texture.resolution ?? 1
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

/**
 * The pattern runs past 1, moved back by the offset, each tile the size
 * of what it shows (the frame's picture before trimming, or the whole
 * texture) over the texture's resolution, times tileScale. Of a whole
 * texture, its uv are the texture's own, repeated by the GPU; of a frame,
 * they count tiles, which `framedTilingOf` maps into the frame.
 */
function tilingPiece(node: Tiling): Piece {
  const r = node.texture.resolution ?? 1
  const picture = pictureOf(node.texture, node.frame)
  const width = (picture.sourceWidth / r) * node.tileScale[0]
  const height = (picture.sourceHeight / r) * node.tileScale[1]
  const [u0, v0] = [(0 - node.offset[0]) / width, (0 - node.offset[1]) / height] // never -0
  const size = sizeOf(node)
  return {
    rect: boxOf(node.anchor, size.width, size.height),
    uv: uvOfRect(u0, v0, u0 + size.width / width, v0 + size.height / height),
  }
}

/**
 * What a tiling of a frame is drawn with besides its piece (cable's
 * `renderTiling`): `map`, `[a, b, c, d, tx, ty]` from a point of a tile (0
 * to 1 across and down the picture, upright and before trimming) to
 * where the texture holds it, turned as the frame's corners read it;
 * `trim`, the part of a tile the frame holds (`[left, top, right,
 * bottom]`, 0 to 1; outside it, a trimmed frame's see-through border);
 * and `frame`, its rectangle in the texture, 0 to 1.
 */
export function framedTilingOf(
  node: Tiling,
): Pick<TilingRenderer, 'map' | 'trim' | 'frame'> {
  const texture = node.texture
  const picture = pictureOf(texture, node.frame)
  const { sourceWidth, sourceHeight, width, height, trimX, trimY } = picture
  // a point of the tile into what the frame holds (0 to 1 over its trimmed picture), then into the texture along its corners' reads
  const [cornerU, cornerV] = readAt(texture, picture, 0, 0)
  const [rightU, rightV] = readAt(texture, picture, 1, 0)
  const [downU, downV] = readAt(texture, picture, 0, 1)
  const [acrossU, acrossV] = [rightU - cornerU, rightV - cornerV]
  const [alongU, alongV] = [downU - cornerU, downV - cornerV]
  const [kx, ky] = [sourceWidth / width, sourceHeight / height]
  const [ox, oy] = [-trimX / width, -trimY / height]
  return {
    map: [
      acrossU * kx,
      acrossV * kx,
      alongU * ky,
      alongV * ky,
      cornerU + acrossU * ox + alongU * oy,
      cornerV + acrossV * ox + alongV * oy,
    ],
    trim: [
      trimX / sourceWidth,
      trimY / sourceHeight,
      (trimX + width) / sourceWidth,
      (trimY + height) / sourceHeight,
    ],
    frame: [
      picture.x / texture.width,
      picture.y / texture.height,
      (picture.x + picture.w) / texture.width,
      (picture.y + picture.h) / texture.height,
    ],
  }
}

/**
 * Three columns and three rows: the borders keep their size in scene
 * pixels, the middle stretches. A box smaller than its borders shrinks
 * them all alike, as Pixi's NineSliceGeometry, so its columns never
 * cross. Of a frame, the cells read what it holds, upright: a trimmed
 * one's see-through border is left out, what it holds fills the box and
 * its borders are measured from its edges, as Pixi's NineSliceGeometry
 * reads a trimmed texture (its uvs from the trim).
 */
function nineSlicePieces(node: NineSlice): Piece[] {
  const { width: boxWidth, height: boxHeight } = sizeOf(node)
  const [left, top, right, bottom] = boxOf(node.anchor, boxWidth, boxHeight)
  // the borders in scene pixels, as Pixi's leftWidth…; they read the picture in its texture's pixels (times the resolution), so the same borders serve a 1x and a @0.5x texture
  const resolution = node.texture.resolution ?? 1
  const picture = pictureOf(node.texture, node.frame)
  const [l, t, r, b] = node.borders
  const fit = Math.min(
    boxWidth >= l + r ? 1 : boxWidth / (l + r), // >=: no borders is 1, never 0 / 0
    boxHeight >= t + b ? 1 : boxHeight / (t + b),
  )
  const xs = [left, left + l * fit, right - r * fit, right]
  const ys = [top, top + t * fit, bottom - b * fit, bottom]
  const across = [
    0,
    (l * resolution) / picture.width,
    1 - (r * resolution) / picture.width,
    1,
  ]
  const down = [
    0,
    (t * resolution) / picture.height,
    1 - (b * resolution) / picture.height,
    1,
  ]
  const at = (col: number, row: number) =>
    readAt(node.texture, picture, across[col]!, down[row]!)
  return [0, 1, 2].flatMap((row) =>
    [0, 1, 2].map((col): Piece => {
      const [u0, v0] = at(col, row)
      const [u1, v1] = at(col + 1, row)
      const [u2, v2] = at(col + 1, row + 1)
      const [u3, v3] = at(col, row + 1)
      return {
        rect: [xs[col]!, ys[row]!, xs[col + 1]!, ys[row + 1]!],
        uv: [u0, v0, u1, v1, u2, v2, u3, v3],
      }
    }),
  )
}

/**
 * What a leaf's frame holds, in its texture's pixels: its rectangle
 * (`x`, `y`, `w`, `h`, as it lies in the texture), its turn, and its
 * picture upright: trimmed (`width`, `height`), where that sat
 * (`trimX`, `trimY`) and its size before trimming. Without a frame, the
 * whole texture, upright and untrimmed.
 */
function pictureOf(texture: TextureLike, frame: Frame | null) {
  const f: readonly (number | undefined)[] | null = frame // a plain frame has no trim or turn: its last five are undefined
  const x = f ? f[0]! : 0
  const y = f ? f[1]! : 0
  const w = f ? f[2]! : texture.width
  const h = f ? f[3]! : texture.height
  const turn = f?.[8] ?? 0
  if (UX[turn] === undefined) throw notATurn(turn)
  const vertical = (turn & 3) === 2 // a quarter turn: the rectangle lies on its side
  const width = vertical ? h : w
  const height = vertical ? w : h
  const trimX = f?.[4] ?? 0
  const trimY = f?.[5] ?? 0
  const sourceWidth = f?.[6] ?? width
  const sourceHeight = f?.[7] ?? height
  return {
    x,
    y,
    w,
    h,
    turn,
    width,
    height,
    trimX,
    trimY,
    sourceWidth,
    sourceHeight,
  }
}

/**
 * Where the texture holds a point of a frame's picture (`s`, `t`: 0 to
 * 1 across and down what it holds, upright), 0 to 1 of the texture: at
 * its corners, where a sprite's corners read it (`READS`), and in
 * proportion between them (every turn lays the picture as a
 * parallelogram in its rectangle).
 */
function readAt(
  texture: TextureLike,
  picture: ReturnType<typeof pictureOf>,
  s: number,
  t: number,
): [number, number] {
  const r = picture.turn * 8
  const x =
    READS[r]! +
    s * (READS[r + 2]! - READS[r]!) +
    t * (READS[r + 6]! - READS[r]!)
  const y =
    READS[r + 1]! +
    s * (READS[r + 3]! - READS[r + 1]!) +
    t * (READS[r + 7]! - READS[r + 1]!)
  return [
    (picture.x + picture.w * x) / texture.width,
    (picture.y + picture.h * y) / texture.height,
  ]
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
export function cornersOf(rect: Piece['rect'], world: Matrix): Quad['corners'] {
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
 * up, as cable's shader's `floor(v + 0.5)` does. As many numbers as it
 * is given: a quad's corners stay a quad's.
 */
export function snapped<Points extends readonly number[]>(
  positions: Points,
  grid: PixelGrid,
): { -readonly [K in keyof Points]: number } {
  const { size, origin } = grid
  const moved = positions.map((v, i) => {
    const o = origin[i % 2]!
    return Math.floor((v - o) / size + 0.5) * size + o
  })
  return moved as { -readonly [K in keyof Points]: number } // map keeps the length: a tuple stays one
}
