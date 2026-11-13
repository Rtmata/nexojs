import { context2d, fontOf, type Context2d } from '../text'
import { coverageDistances } from './distance'

/** One character in the atlas: where, how far it sits from the pen, and how far it moves it. */
export interface Glyph {
  /** `[x, y, width, height]` in the atlas's pixels; width 0 for a blank (a space). */
  readonly rect: readonly [number, number, number, number]
  /** From the pen on the line's top to the rect's top left, in the font's pixels. */
  readonly offset: readonly [number, number]
  /** How far the pen moves on, in the font's pixels. */
  readonly advance: number
}

/** A signed-distance atlas made in the browser, and what each character needs to be laid out. */
export interface BitmapFont {
  /** Distances in the red channel: 0.5 at the glyph's edge. Island makes it a texture when first drawn. */
  readonly atlas: OffscreenCanvas | HTMLCanvasElement
  readonly glyphs: Readonly<Record<string, Glyph>>
  /** The size the glyphs were drawn at, in pixels. */
  readonly fontSize: number
  readonly lineHeight: number
  /** How many pixels of distance the atlas holds on each side of an edge. */
  readonly distanceRange: number
  /** The font it was drawn from, to name it in messages. */
  readonly fontFamily: string
  /** Ends the font: its atlas and the textures made from it are freed. */
  readonly signal: AbortSignal
}

export interface BitmapFontOptions {
  readonly fontFamily: string
  /** The size glyphs are drawn at, apart from the size they're shown at: 64 by default, sharp at any size. */
  readonly fontSize?: number
  readonly fontWeight?: string | number
  /** Every character the text will use; a missing one is reported and skipped when drawn. */
  readonly characters: string
  /** Frees the atlas and its textures: nothing else would. */
  readonly signal: AbortSignal
  /** Distance kept around each glyph, in pixels: 8 by default, an eighth of the default size. */
  readonly padding?: number
}

/** How wide the atlas is; it grows down as glyphs need. */
const ATLAS_WIDTH = 512

/**
 * A font's characters drawn once by the browser and kept as signed
 * distances, so `bitmapText` stays sharp at any size and is cheap to
 * change. No kerning pairs; right-to-left scripts belong to `text`.
 *
 *   const digits = bitmapFont({ fontFamily: 'Inter', characters: '0123456789:', signal })
 */
export function bitmapFont(options: BitmapFontOptions): BitmapFont {
  const fontSize = options.fontSize ?? 64
  const padding = options.padding ?? Math.ceil(fontSize / 8)
  const { cells, lineHeight } = drawnCells(options, fontSize, padding)
  const { fontFamily, signal } = options
  const atlas = freedWith(packed(cells), signal)
  const sizes = { fontSize, lineHeight, distanceRange: padding }
  return { atlas, glyphs: glyphsOf(cells), ...sizes, fontFamily, signal }
}

/** Every character measured and turned into distances, and the font's line height. */
function drawnCells(
  options: BitmapFontOptions,
  fontSize: number,
  padding: number,
) {
  const ctx = context2d(1, 1)
  ctx.font = fontOf({ fontWeight: 'normal', ...options, fontSize })
  const { ascent, lineHeight } = lineMetrics(ctx)
  const characters = [...new Set(options.characters)]
  const cells = characters.map((c) => cellOf(ctx, c, padding, ascent))
  return { cells, lineHeight }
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
  /** Its signed distances as greys, row by row. */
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
): Cell {
  const { size, origin, advance } = measured(ctx, character, padding)
  const draw = () => drawnDistances(ctx.font, character, size, origin, padding)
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
): Uint8ClampedArray {
  const ctx = context2d(width, height)
  Object.assign(ctx, { font, fillStyle: 'white', textBaseline: 'alphabetic' })
  ctx.fillText(character, origin[0], origin[1])
  const rgba = ctx.getImageData(0, 0, width, height).data
  const alpha = Uint8ClampedArray.from(
    { length: width * height },
    (_, i) => rgba[i * 4 + 3]!,
  )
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
function packed(cells: Cell[]): OffscreenCanvas | HTMLCanvasElement {
  const height = Math.max(1, place(cells))
  const ctx = context2d(ATLAS_WIDTH, height)
  const image = ctx.createImageData(ATLAS_WIDTH, height)
  for (const cell of cells) writeCell(image, cell)
  ctx.putImageData(image, 0, 0)
  return ctx.canvas
}

/** Shelf packing: left to right, a new row when the next doesn't fit; returns the height used. */
function place(cells: Cell[]): number {
  let [x, y, row] = [0, 0, 0]
  for (const cell of [...cells].sort((a, b) => b.rect[3] - a.rect[3])) {
    const [, , width, height] = cell.rect
    if (x + width > ATLAS_WIDTH) [x, y, row] = [0, y + row, 0]
    cell.rect = [x, y, width, height]
    ;[x, row] = [x + width + 1, Math.max(row, height)]
  }
  return y + row
}

function writeCell(image: ImageData, cell: Cell): void {
  const [left, top, width] = cell.rect
  cell.distances.forEach((grey, i) => {
    const [x, y] = [left + (i % width), top + Math.floor(i / width)]
    image.data.set([grey, grey, grey, 255], (y * image.width + x) * 4)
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
