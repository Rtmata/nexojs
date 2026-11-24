import type { ColorSource } from '../../line/nodes'
import { alignedX, wrapLines } from '../lines'
import { COMMON, type Common } from '../nodes'
import { type Piece, uvOfRect } from '../shapes'
import type { BitmapFont, Glyph } from './bitmap-font'

/** Text laid out from a bitmap font's glyphs: cheap to change every frame; a distance font's sharp at any size. */
export interface BitmapText extends Common {
  readonly kind: 'bitmapText'
  font: BitmapFont
  content: string
  /** In CSS pixels: the font's own size by default. */
  fontSize: number
  /** Any `ColorSource`, as `text`'s: white by default. */
  fill: ColorSource
  align: 'left' | 'center' | 'right'
  wordWrap: boolean
  /** With `wordWrap`, a word wider than the line is cut where it stops fitting, as Pixi's `breakWords`; false by default: it keeps a line of its own. */
  breakWords: boolean
  wordWrapWidth: number
  /** In CSS pixels; 0 is the font's own, scaled. */
  lineHeight: number
  /**
   * CSS pixels added after every character (negative closes them up), as
   * Pixi's: 0 by default. Its width counts the last one too, as Pixi's; a
   * line breaks when it is over `wordWrapWidth` without it.
   */
  letterSpacing: number
  anchor: [number, number]
  /** Its size in CSS pixels, measured when it is drawn: read, don't set. */
  width: number
  height: number
  /**
   * Its corners on whole target pixels when it is drawn (and hit), as
   * Pixi's `roundPixels` on one node: pixel art or text that never lands
   * between two pixels, while what is around it moves freely. False by
   * default; the renderer's own `roundPixels` rounds every node already.
   */
  roundPixels: boolean
}

/**
 * Text from a bitmap font (island's `bitmapFont`, or line's
 * `loadBitmapFont`), its fields and common ones in one object.
 * A character the font doesn't have is reported, once, and skipped.
 *
 *   const score = bitmapText(digits, '1200', { fontSize: 64, fill: 'white', x: 20 })
 */
export function bitmapText(
  font: BitmapFont,
  content: string,
  fields: Partial<Omit<BitmapText, 'kind' | 'font' | 'content'>> = {},
): BitmapText {
  return {
    ...COMMON(),
    ...DEFAULTS(font),
    ...fields,
    font,
    content,
    kind: 'bitmapText',
  }
}

/** Its fields before any are given: the font's size, white, left, not wrapped. */
const DEFAULTS = (font: BitmapFont) => ({
  fontSize: font.fontSize,
  fill: 'white',
  align: 'left' as const,
  wordWrap: false,
  breakWords: false,
  wordWrapWidth: 100,
  lineHeight: 0,
  letterSpacing: 0,
  anchor: [0, 0] as [number, number],
  width: 0,
  height: 0,
  roundPixels: false,
})

/** One glyph to draw: its rectangle in the node's pixels, and its part of the atlas. */
export interface Placed {
  readonly rect: [number, number, number, number]
  readonly uv: Piece['uv']
}

/**
 * Every glyph's place, and the block's size, in the node's CSS pixels.
 * Lines start below the top by the font's `lineHeight - base`, scaled,
 * as Pixi places them; the block's height counts it. The line height,
 * the node's own or a font file's, centres the glyphs in it, as Pixi
 * does, when that moves them further than the base does: by half of
 * what it has over the font's size, kept out of the block's height. A
 * font island draws has a line height of its own only to reach its
 * glyphs, drawn from its top: Pixi doesn't centre in it either.
 */
export function layoutBitmap(node: BitmapText): Layout {
  const { lines, widths, width, lineHeight, scale } = linesOf(node)
  const { font } = node
  const below = (font.lineHeight - font.base) * scale
  const centring = node.lineHeight || font.origin === 'file'
  const centred = centring ? (lineHeight - font.fontSize * scale) / 2 : 0
  const shift = centred >= below ? centred : 0
  const pen = (i: number): Pen => {
    const x = alignedX(node.align, widths[i]!, width)
    return [x, below + shift + i * lineHeight]
  }
  const glyphs = lines.flatMap((line, i) =>
    placeLine(node, line, pen(i), scale),
  )
  return { glyphs, width, height: below + lines.length * lineHeight }
}

/** The lines, each one's width and the block's, the line height, the scale, and how wide a run is, in the node's pixels. */
export function linesOf(node: BitmapText) {
  const { letterSpacing } = node
  if (!Number.isFinite(letterSpacing))
    throw new Error(
      `island: a bitmap text's letterSpacing is ${letterSpacing}; it's a number of CSS pixels`,
    )
  const scale = node.fontSize / node.font.fontSize
  const measure = (s: string) =>
    widthOf(node.font, s) * scale + [...s].length * letterSpacing
  const wrapAt = node.wordWrap ? node.wordWrapWidth : undefined
  // a line fits while it is no wider than the wrap width without its last spacing, as Pixi checks
  const lines = wrapLines(
    node.content,
    (s) => measure(s) - (s ? letterSpacing : 0),
    wrapAt,
    node.breakWords,
  )
  const widths = lines.map(measure)
  const lineHeight = node.lineHeight || node.font.lineHeight * scale
  const width = Math.max(0, ...widths)
  return { lines, widths, width, lineHeight, scale, measure }
}

type Pen = [number, number]

/** What `layoutBitmap` gives: every glyph's place, and the block's size. */
export interface Layout {
  readonly glyphs: Placed[]
  readonly width: number
  readonly height: number
}

/** A run's width in the font's own pixels: each character's advance, and each pair's kerning. */
function widthOf(font: BitmapFont, run: string): number {
  let [width, previous] = [0, '']
  for (const c of run) {
    width += (font.kernings[previous + c] ?? 0) + (font.glyphs[c]?.advance ?? 0)
    previous = c
  }
  return width
}

function placeLine(
  node: BitmapText,
  line: string,
  start: [number, number],
  scale: number,
): Placed[] {
  const placed: Placed[] = []
  let [x, previous] = [start[0], '']
  for (const character of line) {
    x += (node.font.kernings[previous + character] ?? 0) * scale
    previous = character
    const glyph = node.font.glyphs[character]
    if (!glyph) reportMissing(node.font, character)
    if (glyph && glyph.rect[2] > 0)
      placed.push(placedGlyph(node.font, glyph, [x, start[1]], scale))
    x += (glyph?.advance ?? 0) * scale + node.letterSpacing
  }
  return placed
}

function placedGlyph(
  font: BitmapFont,
  glyph: Glyph,
  pen: [number, number],
  scale: number,
): Placed {
  const [ax, ay, w, h] = glyph.rect
  const [left, top] = [
    pen[0] + glyph.offset[0] * scale,
    pen[1] + glyph.offset[1] * scale,
  ]
  const { width: aw, height: ah } = font.atlas
  return {
    rect: [left, top, left + w * scale, top + h * scale],
    uv: uvOfRect(ax / aw, ay / ah, (ax + w) / aw, (ay + h) / ah),
  }
}

/** Characters already reported per font: a text drawn every frame says it once. */
const reported = new WeakMap<BitmapFont, Set<string>>()

/** Markup and data report rather than throw: the rest of the text still draws. */
function reportMissing(font: BitmapFont, character: string): void {
  const seen = reported.get(font) ?? new Set<string>()
  reported.set(font, seen)
  if (seen.has(character)) return
  seen.add(character)
  const message = `island: bitmapText: "${character}" is not in the font ${font.fontFamily}; add it to its characters`
  reportError(new Error(message))
}
