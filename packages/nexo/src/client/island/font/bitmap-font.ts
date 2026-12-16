import type { BitmapFont, Glyph } from '../../line/bitmap-font'
import { context2d, fontOf, type Context2d } from '../text'
import { coverageDistances } from './distance'

export type { BitmapFont, Glyph }

export interface BitmapFontOptions {
  readonly fontFamily: string
  /** The size glyphs are drawn at, apart from the size they're shown at: 64 by default, sharp at any size. */
  readonly fontSize?: number
  readonly fontWeight?: string | number
  /** As a text's: `'normal'`, `'italic'` or `'oblique'`; `'normal'` by default. */
  readonly fontStyle?: 'normal' | 'italic' | 'oblique'
  /** As a text's: `'normal'` or `'small-caps'`; `'normal'` by default. */
  readonly fontVariant?: 'normal' | 'small-caps'
  /** Every character the text will use; a missing one is reported and skipped when drawn. */
  readonly characters: string
  /** Frees the atlas and its textures: nothing else would. */
  readonly signal: AbortSignal
  /** Room kept around each glyph, in pixels: an eighth of `fontSize` by default (8 at 64), the distance a glyph's edge is smoothed over; 1 for a plain font. */
  readonly padding?: number
  /**
   * True (the default): the glyphs are kept as signed distances, sharp
   * and smooth at any size. False: as the browser drew them, plain
   * pixels drawn `nearest`, as Pixi's `textureStyle: { scaleMode:
   * 'nearest' }`: a pixel font scaled up shows its pixels as blocks.
   */
  readonly distance?: boolean
}

/** How wide the atlas is; it grows down as glyphs need. */
const ATLAS_WIDTH = 512

/**
 * A font's characters drawn once by the browser and kept as signed
 * distances, so `bitmapText` stays sharp at any size and is cheap to
 * change. Every pair of its characters keeps the kerning the browser
 * gives it, in its order (n² measures, once). Right-to-left scripts
 * belong to `text`.
 *
 *   const digits = bitmapFont({ fontFamily: 'Inter', characters: '0123456789:', signal })
 */
export function bitmapFont(options: BitmapFontOptions): BitmapFont {
  const fontSize = options.fontSize ?? 64
  const distance = options.distance ?? true
  const padding = options.padding ?? (distance ? Math.ceil(fontSize / 8) : 1)
  const { cells, lineHeight, kernings } = drawnCells(
    options,
    fontSize,
    padding,
    distance,
  )
  const { fontFamily, signal } = options
  const atlas = freedWith(packed(cells, distance), signal)
  // its glyphs sit from the line's top already: base at the bottom moves no line
  const sizes = {
    fontSize,
    lineHeight,
    base: lineHeight,
    distanceRange: distance ? padding : null, // none: plain pixels, drawn nearest
    origin: 'drawn' as const,
  }
  const glyphs = glyphsOf(cells)
  return { atlas, glyphs, kernings, ...sizes, fontFamily, signal }
}

/** Every character measured and turned into distances, the font's line height, and its kerning pairs. */
function drawnCells(
  options: BitmapFontOptions,
  fontSize: number,
  padding: number,
  distance: boolean,
) {
  const ctx = context2d(1, 1)
  const plain = {
    fontWeight: 'normal',
    fontStyle: 'normal',
    fontVariant: 'normal',
  } as const
  ctx.font = fontOf({ ...plain, ...options, fontSize })
  const { ascent, lineHeight } = lineMetrics(ctx)
  const characters = [...new Set(options.characters)]
  const cells = characters.map((c) => cellOf(ctx, c, padding, ascent, distance))
  return { cells, lineHeight, kernings: kerningsOf(ctx, characters) }
}

/**
 * How much the browser moves the second character of each pair, in its
 * order: the pair's width less its two characters' (`first + second`,
 * keyed as `bitmapText` reads it). Pairs it doesn't move are left out.
 */
function kerningsOf(
  ctx: Context2d,
  characters: readonly string[],
): Record<string, number> {
  const widths = new Map(characters.map((c) => [c, ctx.measureText(c).width]))
  const kernings: Record<string, number> = {}
  for (const first of characters)
    for (const second of characters) {
      const pair = first + second
      const amount =
        ctx.measureText(pair).width - widths.get(first)! - widths.get(second)!
      if (amount !== 0) kernings[pair] = amount
    }
  return kernings
}

/** The atlas canvas, emptied when `signal` aborts (its pixels are the font's memory). */
function freedWith<T extends OffscreenCanvas | HTMLCanvasElement>(
  atlas: T,
  signal: AbortSignal,
): T {
  signal.addEventListener(
    'abort',
    () => Object.assign(atlas, { width: 0, height: 0 }),
    { once: true },
  )
  return atlas
}

/** The font's ascent and line height, from its bounding box. */
function lineMetrics(ctx: Context2d) {
  const line = ctx.measureText('Mg')
  const ascent = line.fontBoundingBoxAscent
  return { ascent, lineHeight: ascent + line.fontBoundingBoxDescent }
}

/** One character's distances, measured and computed before it is packed. */
interface Cell {
  readonly character: string
  /** Its signed distances as greys, or for a plain font its coverage, row by row. */
  readonly distances: Uint8ClampedArray
  readonly offset: [number, number]
  readonly advance: number
  /** Its place in the atlas once packed; its size before. */
  rect: [number, number, number, number]
}

function cellOf(
  ctx: Context2d,
  character: string,
  padding: number,
  ascent: number,
  distance: boolean,
): Cell {
  const { size, origin, advance } = measured(ctx, character, padding)
  const draw = () =>
    drawnDistances(ctx.font, character, size, origin, padding, distance)
  const distances = size[0] === 0 ? new Uint8ClampedArray(0) : draw()
  const offset: [number, number] = [-origin[0], ascent - origin[1]]
  return { character, distances, offset, advance, rect: [0, 0, ...size] }
}

/** The glyph's room with its padding (none for a blank), where its pen sits in it, and its advance. */
function measured(ctx: Context2d, character: string, padding: number) {
  const m = ctx.measureText(character)
  const ink = inkOf(m)
  const blank = ink[0] <= 0 || ink[1] <= 0
  const size = blank ? [0, 0] : ink.map((n) => n + padding * 2)
  const left = padding + m.actualBoundingBoxLeft
  const origin = [left, padding + m.actualBoundingBoxAscent]
  return { size, origin, advance: m.width } as Measured
}

interface Measured {
  readonly size: [number, number]
  readonly origin: [number, number]
  readonly advance: number
}

/** How much room the glyph's ink takes, in whole pixels. */
function inkOf(m: TextMetrics): [number, number] {
  const width = m.actualBoundingBoxLeft + m.actualBoundingBoxRight
  const height = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent
  return [Math.ceil(width), Math.ceil(height)]
}

/** The glyph drawn alone, and the distance of every pixel to its edge, found from its coverage. */
function drawnDistances(
  font: string,
  character: string,
  [width, height]: [number, number],
  origin: [number, number],
  padding: number,
  distance: boolean,
): Uint8ClampedArray {
  const ctx = context2d(width, height)
  Object.assign(ctx, { font, fillStyle: 'white', textBaseline: 'alphabetic' })
  ctx.fillText(character, origin[0], origin[1])
  const rgba = ctx.getImageData(0, 0, width, height).data
  const alpha = Uint8ClampedArray.from(
    { length: width * height },
    (_, i) => rgba[i * 4 + 3]!,
  )
  if (!distance) return alpha
  return greys(coverageDistances(alpha, width, height), padding)
}

/** Distances as greys: 128 at the edge, white `padding` pixels inside, black as far outside. */
function greys(distances: Float64Array, padding: number): Uint8ClampedArray {
  return Uint8ClampedArray.from(
    distances,
    (d) => (0.5 + d / (2 * padding)) * 255,
  )
}

/** The cells placed in rows on one canvas, distances written as grey (0.5 at the edge). */
function packed(
  cells: Cell[],
  distance: boolean,
): OffscreenCanvas | HTMLCanvasElement {
  const height = Math.max(1, place(cells))
  const ctx = context2d(ATLAS_WIDTH, height)
  const image = ctx.createImageData(ATLAS_WIDTH, height)
  for (const cell of cells) writeCell(image, cell, distance)
  ctx.putImageData(image, 0, 0)
  return ctx.canvas
}

/** Shelf packing: left to right, a new row when the next doesn't fit; returns the height used. A cell wider than a row would be written over the next row's: it throws. */
function place(cells: Cell[]): number {
  let [x, y, row] = [0, 0, 0]
  for (const cell of [...cells].sort((a, b) => b.rect[3] - a.rect[3])) {
    const [, , width, height] = cell.rect
    if (width > ATLAS_WIDTH)
      throw new Error(
        `island: bitmapFont: the glyph "${cell.character}" is ${width} pixels wide with its padding, more than the atlas's ${ATLAS_WIDTH}; make the font with a smaller fontSize: a bitmap text is drawn at any size`,
      )
    if (x + width > ATLAS_WIDTH) [x, y, row] = [0, y + row, 0]
    cell.rect = [x, y, width, height]
    ;[x, row] = [x + width + 1, Math.max(row, height)]
  }
  return y + row
}

/** A cell's values into the atlas: distances as opaque greys, a plain font's coverage as white of that alpha. */
function writeCell(image: ImageData, cell: Cell, distance: boolean): void {
  const [left, top, width] = cell.rect
  cell.distances.forEach((value, i) => {
    const [x, y] = [left + (i % width), top + Math.floor(i / width)]
    const pixel = distance ? [value, value, value, 255] : [255, 255, 255, value]
    image.data.set(pixel, (y * image.width + x) * 4)
  })
}

function glyphsOf(cells: Cell[]): Record<string, Glyph> {
  return Object.fromEntries(
    cells.map(({ character, rect, offset, advance }) => [
      character,
      { rect, offset, advance },
    ]),
  )
}
