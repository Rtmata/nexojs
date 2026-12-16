import { straight } from '../color/css'
import {
  gradientPixels,
  type LinearGradient,
  type RadialGradient,
} from './fills'
import type { ColorSource, Rect } from '../line/nodes'
import { alignedX, wrapUnits } from './lines'
import { COMMON, type Common } from './nodes'

/** How a `text` looks: Pixi's `TextStyle` names; colours are any `ColorSource`, as everywhere. */
export interface TextStyle {
  fontFamily: string
  /** In CSS pixels. */
  fontSize: number
  fontWeight: string | number
  /** Italic or oblique letters, as CSS's and Pixi's `fontStyle`: `'normal'` by default. */
  fontStyle: 'normal' | 'italic' | 'oblique'
  /** Small capitals, as CSS's and Pixi's `fontVariant`: `'normal'` by default. */
  fontVariant: 'normal' | 'small-caps'
  /**
   * `'#e63946'`, `'white'`, `0xe63946`, `[0.9, 0.22, 0.27]`, or a
   * `linearGradient` or `radialGradient` as graphics takes them: `local`,
   * 0 to 1 over each line's band of the text's box (its whole width,
   * one line high), so every line has the whole gradient; `global`, in
   * the text's own pixels from its box's top left.
   */
  fill: TextPaint
  align: 'left' | 'center' | 'right'
  /** Wraps lines at `wordWrapWidth`. */
  wordWrap: boolean
  /** With `wordWrap`, a word wider than the line is cut where it stops fitting, as Pixi's `breakWords`; false by default: it keeps a line of its own. */
  breakWords: boolean
  wordWrapWidth: number
  /** In CSS pixels; 0 is the font's own. */
  lineHeight: number
  /**
   * CSS pixels between letters, as CSS's and Pixi's (negative closes
   * them up): 0 by default. The browser's Canvas 2D spaces them (Chrome
   * 99, Firefox 115, Safari 18.4); without it, a spacing other than 0
   * throws. The text's width counts the gaps between letters, not one
   * after the last, as Pixi's.
   */
  letterSpacing: number
  /**
   * Cuts the text to its ink, as Pixi's `trim`: its width, height,
   * anchor and bounds are the letters' own ink (and half the stroke
   * around it), measured by the browser (`measureText`'s
   * `actualBoundingBox`), rather than the font's whole line. Its shadow
   * stays out, as always. False by default.
   */
  trim: boolean
  /** Its colour any `ColorSource`, or a gradient placed as `fill`'s. */
  stroke: { color: TextPaint; width: number } | null
  /** `distance` in CSS pixels along `angle` (radians). */
  dropShadow: {
    color: ColorSource
    blur: number
    distance: number
    angle: number
  } | null
}

/** What a text's letters or outline are painted with: a colour, or a gradient as graphics' fills take. */
export type TextPaint = ColorSource | LinearGradient | RadialGradient

/**
 * A run of a text's content in style fields of its own, over the text's
 * style: a word in bold, a name in another colour. What `tagged` makes
 * of Pixi's tags.
 */
export interface TextRun {
  readonly text: string
  readonly style?: RunStyle
}

/**
 * What a run may change: its letters' font, colours, outline and
 * spacing. The lines, their wrap, alignment and height rule, the shadow
 * and `trim` stay the text's.
 */
export type RunStyle = Partial<
  Pick<
    TextStyle,
    | 'fontFamily'
    | 'fontSize'
    | 'fontWeight'
    | 'fontStyle'
    | 'fontVariant'
    | 'fill'
    | 'stroke'
    | 'letterSpacing'
  >
>

/** Text the browser draws (every script it knows, right-to-left included), shown as a texture. */
export interface Text extends Common {
  readonly kind: 'text'
  /**
   * What it says: a string in its style, or runs of it, each in its own
   * style fields over the text's (`tagged` writes them from Pixi's
   * tags). A line holds runs of any size: it is as high as its tallest
   * font's ascent and descent together, as Pixi's, unless `lineHeight`
   * says.
   */
  content: string | readonly TextRun[]
  style: TextStyle
  /** The point that sits at x, y, from 0 to 1. */
  anchor: [number, number]
  /** Its size in CSS pixels, measured when it is drawn: read, don't set. */
  width: number
  height: number
  /**
   * Real pixels per CSS pixel its texture is painted at, as Pixi's
   * `resolution`: higher stays sharp when it is scaled up, and costs a
   * larger texture. `null`, the default, takes the draw's: the renderer's
   * `resolution` (a cache's, `generateTexture`'s, pixelPerfect's zoom).
   * A change paints it again on the next draw.
   */
  resolution: number | null
  /**
   * How its texture is read when it is drawn larger or smaller than it
   * was painted, as Pixi's `textureStyle.scaleMode`: `'linear'` (the
   * default) smooths it; `'nearest'` keeps its pixels as blocks, for
   * pixel fonts scaled up. A change makes its texture again.
   */
  scaleMode: 'linear' | 'nearest'
  /**
   * Its corners on whole target pixels when it is drawn (and hit), as
   * Pixi's `roundPixels` on one node: pixel art or text that never lands
   * between two pixels, while what is around it moves freely. False by
   * default; the renderer's own `roundPixels` rounds every node already.
   */
  roundPixels: boolean
}

/** Pixi's defaults. */
const DEFAULT_STYLE: TextStyle = {
  fontFamily: 'Arial',
  fontSize: 26,
  fontWeight: 'normal',
  fontStyle: 'normal',
  fontVariant: 'normal',
  fill: 'black',
  align: 'left',
  wordWrap: false,
  breakWords: false,
  wordWrapWidth: 100,
  lineHeight: 0,
  letterSpacing: 0,
  trim: false,
  stroke: null,
  dropShadow: null,
}

const STYLE_KEYS = Object.keys(DEFAULT_STYLE) as (keyof TextStyle)[]

/**
 * Text drawn by the browser, its style and common fields in one object.
 * Change `content` or `style` whenever you like: it is drawn again on the
 * next `draw`, and only then.
 *
 *   const title = text('Arcade', { fontFamily: 'Inter', fontSize: 32, fill: 'white', x: 20 })
 */
export function text(
  content: string | readonly TextRun[],
  options: Partial<TextStyle> &
    Partial<Omit<Text, 'kind' | 'content' | 'style'>> = {},
): Text {
  const style = { ...DEFAULT_STYLE, ...pick(options, STYLE_KEYS) }
  const leaf = {
    anchor: [0, 0] as [number, number],
    width: 0,
    height: 0,
    resolution: null,
    scaleMode: 'linear' as const,
    roundPixels: false,
  }
  return {
    ...COMMON(),
    ...leaf,
    ...omit(options, STYLE_KEYS),
    content,
    style,
    kind: 'text',
  }
}

function pick<T extends object>(from: T, keys: readonly string[]): Partial<T> {
  return Object.fromEntries(
    Object.entries(from).filter(([k]) => keys.includes(k)),
  ) as Partial<T>
}

function omit<T extends object>(from: T, keys: readonly string[]): Partial<T> {
  return Object.fromEntries(
    Object.entries(from).filter(([k]) => !keys.includes(k)),
  ) as Partial<T>
}

/** The CSS `font` a style draws with, in CSS's order: `italic normal bold 26px Arial`. */
export function fontOf(
  style: Pick<
    TextStyle,
    'fontFamily' | 'fontSize' | 'fontWeight' | 'fontStyle' | 'fontVariant'
  >,
): string {
  const { fontStyle, fontVariant, fontWeight, fontSize, fontFamily } = style
  return `${fontStyle} ${fontVariant} ${fontWeight} ${fontSize}px ${fontFamily}`
}

/**
 * The text drawn on a canvas, `resolution` real pixels per CSS pixel:
 * the canvas's size in CSS pixels, and the text's box in it (`x`, `y`
 * from the canvas's top left, CSS pixels): what `textSize` measures,
 * its anchor and bounds. Past the box, the room its shadow is painted
 * in, and with `trim` the rest of its line.
 */
export interface Painted {
  readonly canvas: OffscreenCanvas | HTMLCanvasElement
  readonly width: number
  readonly height: number
  /** The text's box in the canvas, CSS pixels. */
  readonly box: Rect
}

/** Draws the text the browser's way: lines wrapped and aligned, each run in its style, with stroke and shadow. */
export function paintText(node: Text, resolution: number): Painted {
  const layout = laidOut(node)
  const room = layout.pad * 2
  const ctx = context2d(1, 1)
  resize(ctx, layout.width + room, layout.height + room, resolution)
  ctx.scale(resolution, resolution)
  ctx.textBaseline = 'alphabetic'
  const { dropShadow } = node.style
  if (dropShadow) shadow(ctx, dropShadow, resolution)
  const box = boxIn(layout, resolution)
  const painted = {
    canvas: ctx.canvas,
    ...cssSize(ctx.canvas.width, ctx.canvas.height, resolution),
    box,
  }
  const placed = placedPieces(layout)
  const hasGradient = placed.some(
    ({ style }) =>
      isGradient(style.fill) ||
      (style.stroke !== null && isGradient(style.stroke.color)),
  )
  if (!hasGradient) {
    // every outline first, then every letter, each casting the shadow
    for (const part of ['stroke', 'fill'] as const)
      for (const piece of placed) drawPiece(ctx, piece, part, null)
    return painted
  }
  // a gradient is painted on a layer of its own: the letters (or outline) in white, the gradient kept where they are; the outlines first, then the letters, each part casting the shadow
  const { width, height } = ctx.canvas
  for (const part of ['stroke', 'fill'] as const) {
    const layer = scaledLayer(width, height, resolution)
    const byGradient = new Map<LinearGradient | RadialGradient, Context2d>()
    for (const piece of placed) {
      const paint = paintOf(piece.style, part)
      if (paint === null) continue
      if (!isGradient(paint)) {
        drawPiece(layer, piece, part, null)
        continue
      }
      let own = byGradient.get(paint)
      if (!own) {
        own = scaledLayer(width, height, resolution)
        byGradient.set(paint, own)
      }
      drawPiece(own, piece, part, 'white')
    }
    for (const [paint, own] of byGradient) {
      const colours = context2d(width, height)
      const place = gradientPlace(layout, box, resolution, paint.textureSpace)
      const pixels = gradientPixels(paint, width, height, place)
      colours.putImageData(new ImageData(pixels, width, height), 0, 0)
      own.setTransform(1, 0, 0, 1, 0, 0)
      own.globalCompositeOperation = 'source-in'
      own.drawImage(colours.canvas, 0, 0)
      layer.save()
      layer.setTransform(1, 0, 0, 1, 0, 0)
      layer.drawImage(own.canvas, 0, 0)
      layer.restore()
    }
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0) // the layer is in real pixels already; the shadow's offset is too
    ctx.drawImage(layer.canvas, 0, 0)
    ctx.restore()
  }
  return painted
}

/** An empty canvas the size of the painted one, scaled as it is. */
function scaledLayer(width: number, height: number, resolution: number) {
  const layer = context2d(width, height)
  layer.scale(resolution, resolution)
  layer.textBaseline = 'alphabetic'
  return layer
}

/**
 * A text's size in CSS pixels, measured without painting: its lines
 * laid out with the browser's metrics, and half its stroke around them,
 * as Pixi counts it. Its shadow stays out, as CSS's `text-shadow` stays
 * out of layout: what its anchor, bounds and hit test take.
 */
export function textSize(node: Text): { width: number; height: number } {
  const { width, height } = boxIn(laidOut(node), node.resolution ?? 1)
  return { width, height }
}

/**
 * Where the text's box is in the canvas it is painted on: its letters'
 * block (or, with `trim`, their ink) and half the stroke around it,
 * pushed out to whole pixels of the canvas, as Pixi sizes a text by its
 * texture: placed by its anchor, the picture lands on the pixel grid.
 */
function boxIn(layout: Layout, resolution: number): Rect {
  const { pad, inset } = layout
  const [left, top, right, bottom] = layout.ink ?? [
    0,
    0,
    layout.width,
    layout.height,
  ]
  const out = (v: number, round: (n: number) => number) =>
    round(v * resolution) / resolution
  const x = out(pad + left - inset, Math.floor)
  const y = out(pad + top - inset, Math.floor)
  return {
    x,
    y,
    width: out(pad + right + inset, Math.ceil) - x,
    height: out(pad + bottom + inset, Math.ceil) - y,
  }
}

const cssSize = (width: number, height: number, resolution: number) => ({
  width: width / resolution,
  height: height / resolution,
})

/** A character of a text and the style it is written in (the index of its run's). */
interface Char {
  readonly character: string
  readonly styleIndex: number
}

/** A piece of a line in one style: its text, where it starts in the line and how wide it is (the spacing after its last letter included). */
interface Piece {
  readonly text: string
  readonly style: TextStyle
  readonly x: number
  readonly width: number
}

/** A line: its pieces, how wide its letters are, where its top is in the block, its ascent and height. */
interface Line {
  readonly pieces: readonly Piece[]
  readonly width: number
  readonly top: number
  readonly ascent: number
  readonly height: number
}

/**
 * Each text's last layout and what it was laid out from, by value, as its
 * texture is kept: a style changed in place lays it out again. `stale`
 * once a web font it was measured without has arrived; `faces`, how many
 * the page's (or the worker's) fonts held then.
 */
const layouts = new WeakMap<
  Text,
  { key: string; layout: Layout; stale: boolean; faces: number }
>()

/**
 * The text's lines, each its pieces in their styles, measured on the
 * browser's canvas: the block they make, half the widest stroke around
 * it (`inset`, inside the text's box), the room stroke and shadow are
 * painted in (`pad`), and with `trim` where the letters' ink is. Asked
 * again with the same content and style (its bounds, every frame), the
 * last one, not measured again, unless a web font it was measured
 * without (the fallback stood in) has arrived since, or a font was put in
 * or taken out of the page (glyph's `loadFont` puts one in only once
 * loaded, so it was never waited for).
 */
export function laidOut(node: Text): Layout {
  const key = JSON.stringify([node.content, node.style])
  const known = layouts.get(node)
  const faces = fontCount()
  if (known?.key === key && !known.stale && known.faces === faces)
    return known.layout
  const layout = measuredLayout(node)
  const kept = { key, layout, stale: false, faces }
  layouts.set(node, kept)
  // a font that fails to load leaves the fallback, as a browser does
  for (const [font, text] of missingFonts(layout))
    fontSet()!
      .load(font, text)
      .then(
        () => void (kept.stale = true),
        () => {},
      )
  return layout
}

/** The page's fonts, or in a worker its own; none where there is neither (a server, a test runner). */
function fontSet(): FontFaceSet | undefined {
  // DOM's types describe only the page's global; a worker's holds its fonts too.
  return (
    (globalThis as { fonts?: FontFaceSet }).fonts ?? globalThis.document?.fonts
  )
}

/** How many fonts the font set holds, read once a task (Chromium takes a microsecond each time: every text asks, every frame). */
function fontCount(): number {
  if (counted === null) {
    counted = fontSet()?.size ?? 0
    queueMicrotask(() => (counted = null))
  }
  return counted
}
let counted: number | null = null

/** The fonts a layout's pieces are in that aren't loaded yet, each with the text it writes: CSS `font`, text. */
function missingFonts(layout: Layout): [string, string][] {
  const set = fontSet()
  if (!set) return []
  // check() costs Chromium as much as several measures: asked only of a font that names a family still to load
  const pending: string[] = []
  set.forEach(({ status, family }) => {
    if (status === 'unloaded' || status === 'loading')
      pending.push(family.replace(/^["']|["']$/g, '').toLowerCase())
  })
  if (!pending.length) return []
  const texts = new Map<string, string>()
  for (const line of layout.lines)
    for (const { style, text } of line.pieces) {
      const family = style.fontFamily.toLowerCase()
      if (!pending.some((name) => family.includes(name))) continue
      const font = fontOf(style)
      texts.set(font, (texts.get(font) ?? '') + text)
    }
  return [...texts].filter(([font, text]) => !set.check(font, text))
}

/** The 2D context texts are measured on: one, kept while the page's fonts stay the same, its font set for each style it measures. */
let measuring: { ctx: Context2d; faces: number } | null = null

function measuredLayout(node: Text): Layout {
  const base = node.style
  const given: readonly TextRun[] =
    typeof node.content === 'string' ? [{ text: node.content }] : node.content
  const runs = given.length > 0 ? given : [{ text: '' }] // no runs (what tagged('') gives) are an empty string in the base style
  const styles = runs.map((run) =>
    run.style ? { ...base, ...run.style } : base,
  )
  // a new one when fonts came or went: WebKit's keeps a font it once found missing as missing
  const faces = fontCount()
  if (measuring?.faces !== faces) measuring = { ctx: context2d(1, 1), faces }
  const { ctx } = measuring
  let using: TextStyle | null = null
  const use = (style: TextStyle) => {
    if (using === style) return
    ctx.font = fontOf(style)
    setLetterSpacing(ctx, style)
    using = style
  }
  // Canvas 2D adds the spacing after every letter, the last too: a line is as wide as its letters and the gaps between them
  const measure = (chars: readonly Char[]) => {
    const pieces = piecesOf(chars)
    let width = 0
    for (const { text, styleIndex } of pieces) {
      use(styles[styleIndex]!)
      width += ctx.measureText(text).width
    }
    const last = pieces[pieces.length - 1]
    return last ? width - styles[last.styleIndex]!.letterSpacing : 0
  }
  const chars: Char[] = runs.flatMap((run, styleIndex) =>
    [...run.text].map((character) => ({ character, styleIndex })),
  )
  const paragraphs: Char[][] = [[]]
  for (const char of chars)
    if (char.character === '\n') paragraphs.push([])
    else paragraphs[paragraphs.length - 1]!.push(char)
  const wrapAt = base.wordWrap ? base.wordWrapWidth : undefined
  const lineChars =
    wrapAt === undefined
      ? paragraphs
      : paragraphs.flatMap((line) =>
          wrapUnits(line, measure, wrapAt, base.breakWords, isSpace),
        )
  // each line: its pieces placed one after another, as high as its tallest font
  const metrics = new Map<TextStyle, { ascent: number; descent: number }>()
  const metricsOf = (style: TextStyle) => {
    let known = metrics.get(style)
    if (!known) {
      use(style)
      const m = ctx.measureText('Mg')
      known = {
        ascent: m.fontBoundingBoxAscent,
        descent: m.fontBoundingBoxDescent,
      }
      metrics.set(style, known)
    }
    return known
  }
  let top = 0
  const lines: Line[] = lineChars.map((line) => {
    let x = 0
    const pieces = piecesOf(line).map(({ text, styleIndex }) => {
      const style = styles[styleIndex]!
      use(style)
      const width = ctx.measureText(text).width
      const piece = { text, style, x, width }
      x += width
      return piece
    })
    const fonts = pieces.length ? pieces.map((p) => p.style) : [base]
    const ascent = Math.max(...fonts.map((f) => metricsOf(f).ascent))
    const descent = Math.max(...fonts.map((f) => metricsOf(f).descent))
    const height = base.lineHeight || ascent + descent
    const placed = { pieces, width: measure(line), top, ascent, height }
    top += height
    return placed
  })
  const width = Math.max(0, ...lines.map((line) => line.width))
  const inset = Math.max(
    ...styles.map((style) => (style.stroke ? style.stroke.width / 2 : 0)),
  )
  const pad = Math.max(
    ...styles.map((style) => padOf({ ...style, dropShadow: base.dropShadow })),
  )
  const layout = { lines, width, height: top, inset, pad, align: base.align }
  const ink = base.trim ? inkOf(ctx, layout, use) : null
  return { ...layout, ink }
}

/** Characters as pieces of one style each: each run of neighbours written in the same. */
function piecesOf(
  chars: readonly Char[],
): { text: string; styleIndex: number }[] {
  const pieces: { text: string; styleIndex: number }[] = []
  for (const { character, styleIndex } of chars) {
    const last = pieces[pieces.length - 1]
    if (last && last.styleIndex === styleIndex) last.text += character
    else pieces.push({ text: character, styleIndex })
  }
  return pieces
}

const isSpace = (char: Char) => char.character === ' '

/** Every piece of every line, where it is in the painted canvas: `x` its start, `y` its line's baseline. */
function placedPieces(layout: Layout): (Piece & { readonly y: number })[] {
  return layout.lines.flatMap((line) => {
    const start = layout.pad + alignedX(layout.align, line.width, layout.width)
    const y = layout.pad + line.top + line.ascent
    return line.pieces.map((piece) => ({
      ...piece,
      x: start + piece.x,
      y,
    }))
  })
}

/**
 * Where the letters' ink is in the block, `[left, top, right, bottom]`
 * in CSS pixels: each piece's `actualBoundingBox` where it is placed,
 * together; `null` when nothing is drawn.
 */
function inkOf(
  ctx: Context2d,
  layout: Omit<Layout, 'ink'>,
  use: (style: TextStyle) => void,
): [number, number, number, number] | null {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const line of layout.lines) {
    const start = alignedX(layout.align, line.width, layout.width)
    const baseline = line.top + line.ascent
    for (const piece of line.pieces) {
      if (!piece.text) continue
      use(piece.style)
      const m = ctx.measureText(piece.text)
      const x = start + piece.x
      left = Math.min(left, x - m.actualBoundingBoxLeft)
      right = Math.max(right, x + m.actualBoundingBoxRight)
      top = Math.min(top, baseline - m.actualBoundingBoxAscent)
      bottom = Math.max(bottom, baseline + m.actualBoundingBoxDescent)
    }
  }
  return left < right ? [left, top, right, bottom] : null
}

/** A text laid out: its lines, the block they make (CSS pixels), half the widest stroke (`inset`), the room stroke and shadow are painted in (`pad`), its alignment, and with `trim` its ink, `[left, top, right, bottom]` in the block. */
export interface Layout {
  readonly lines: readonly Line[]
  readonly width: number
  readonly height: number
  readonly inset: number
  readonly pad: number
  readonly align: TextStyle['align']
  readonly ink: readonly [number, number, number, number] | null
}

/** The style's letter spacing on `ctx`, which measures and paints with it. */
export function setLetterSpacing(ctx: Context2d, style: TextStyle): void {
  const { letterSpacing } = style
  if (!Number.isFinite(letterSpacing))
    throw new Error(
      `island: a text's letterSpacing is ${letterSpacing}; it's a number of CSS pixels`,
    )
  if (letterSpacing === 0 && !('letterSpacing' in ctx)) return
  if (!('letterSpacing' in ctx))
    throw new Error(
      `island: a text's letterSpacing needs the browser's Canvas 2D letterSpacing (Chrome 99, Firefox 115, Safari 18.4); this browser has none`,
    )
  ctx.letterSpacing = `${letterSpacing}px`
}

/** Room around the block for the stroke and the shadow. */
function padOf(style: TextStyle): number {
  const stroke = style.stroke ? style.stroke.width / 2 : 0
  const shadow = style.dropShadow
    ? style.dropShadow.distance + style.dropShadow.blur
    : 0
  return Math.ceil(stroke + shadow)
}

/** A piece's outline or letters in its style, in its own colour or in `colour` (a gradient's white). */
function drawPiece(
  ctx: Context2d,
  piece: Piece & { readonly y: number },
  part: 'stroke' | 'fill',
  colour: string | null,
): void {
  const { style, text, x, y } = piece
  const paint = paintOf(style, part)
  if (paint === null || !text) return
  const shown = colour ?? (isGradient(paint) ? 'white' : canvasColor(paint))
  ctx.font = fontOf(style)
  setLetterSpacing(ctx, style)
  if (part === 'stroke') {
    Object.assign(ctx, {
      strokeStyle: shown,
      lineWidth: style.stroke!.width,
      lineJoin: 'round',
    })
    ctx.strokeText(text, x, y)
  } else {
    ctx.fillStyle = shown
    ctx.fillText(text, x, y)
  }
}

/** What a style paints its letters (`fill`) or its outline (`stroke`) with; `null`: no outline. */
function paintOf(style: TextStyle, part: 'stroke' | 'fill'): TextPaint | null {
  if (part === 'fill') return style.fill
  return style.stroke ? style.stroke.color : null
}

function isGradient(
  paint: TextPaint,
): paint is LinearGradient | RadialGradient {
  return typeof paint === 'object' && 'kind' in paint
}

/**
 * Where a real pixel of the painted canvas is in a gradient's
 * `textureSpace`: `local` is 0 to 1 over the band of the line the pixel
 * is in (the block's whole width and half the stroke each side, the
 * line's height; the stroke above the first line and below the last
 * belongs to them), `global` the pixels of the text's box from its top
 * left.
 */
function gradientPlace(
  layout: Layout,
  box: Rect,
  resolution: number,
  space: 'local' | 'global',
) {
  const { lines, inset, pad } = layout
  const width = layout.width + 2 * inset || 1
  return (x: number, y: number): readonly [number, number] => {
    const [cx, cy] = [x / resolution, y / resolution]
    if (space === 'global') return [cx - box.x, cy - box.y]
    // in the block's own pixels: its letters start at the pad
    const [bx, by] = [cx - pad, cy - pad]
    let line = lines[0]
    for (const each of lines) if (by >= each.top) line = each
    const [top, height] = line ? [line.top, line.height] : [0, 1]
    return [(bx + inset) / width, (by - top) / (height || 1)]
  }
}

/** The shadow's offset and blur are not scaled with the canvas: in real pixels. */
function shadow(
  ctx: Context2d,
  s: NonNullable<TextStyle['dropShadow']>,
  resolution: number,
): void {
  ctx.shadowColor = canvasColor(s.color)
  ctx.shadowBlur = s.blur * resolution
  ctx.shadowOffsetX = Math.cos(s.angle) * s.distance * resolution
  ctx.shadowOffsetY = Math.sin(s.angle) * s.distance * resolution
}

/** A colour as the canvas takes it: a CSS colour as written, a number or an array as `rgb()`; anything else throws. */
function canvasColor(color: ColorSource): string {
  const [r, g, b, a] = straight(color, 'island')
  if (typeof color === 'string') return color
  return `rgb(${r * 255} ${g * 255} ${b * 255} / ${a})`
}

export type Context2d =
  OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D

/** A 2D canvas: offscreen where the browser has it (a worker too), else one of the page. */
export function context2d(width: number, height: number): Context2d {
  if (typeof OffscreenCanvas !== 'undefined')
    return new OffscreenCanvas(width, height).getContext('2d')!
  const canvas = Object.assign(document.createElement('canvas'), {
    width,
    height,
  })
  return canvas.getContext('2d')!
}

function resize(
  ctx: Context2d,
  width: number,
  height: number,
  resolution: number,
): void {
  ctx.canvas.width = Math.max(1, Math.ceil(width * resolution))
  ctx.canvas.height = Math.max(1, Math.ceil(height * resolution))
}
