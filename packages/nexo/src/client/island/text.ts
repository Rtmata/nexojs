import { straight } from '../color/css'
import {
  gradientPixels,
  type LinearGradient,
  type RadialGradient,
} from './fills'
import type { ColorSource } from '../line/nodes'
import { alignedX, wrapLines } from './lines'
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

/** Text the browser draws (every script it knows, right-to-left included), shown as a texture. */
export interface Text extends Common {
  readonly kind: 'text'
  content: string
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
  wordWrapWidth: 100,
  lineHeight: 0,
  letterSpacing: 0,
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
  content: string,
  options: Partial<TextStyle> &
    Partial<Omit<Text, 'kind' | 'content' | 'style'>> = {},
): Text {
  const style = { ...DEFAULT_STYLE, ...pick(options, STYLE_KEYS) }
  const leaf = {
    anchor: [0, 0] as [number, number],
    width: 0,
    height: 0,
    resolution: null,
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
 * the canvas's size in CSS pixels, how far it reaches past the text's
 * box at its left and top (the room its shadow is painted in), and the
 * box itself: what `textSize` measures, rounded up to the canvas's
 * pixels.
 */
export interface Painted {
  readonly canvas: OffscreenCanvas | HTMLCanvasElement
  readonly width: number
  readonly height: number
  readonly margin: number
  readonly box: { readonly width: number; readonly height: number }
}

/** Draws the text the browser's way: lines wrapped and aligned, with stroke and shadow. */
export function paintText(node: Text, resolution: number): Painted {
  const ctx = context2d(1, 1)
  ctx.font = fontOf(node.style)
  const layout = laidOut(node, ctx)
  const room = layout.pad * 2
  resize(ctx, layout.width + room, layout.height + room, resolution)
  prepare(ctx, node.style, resolution)
  const margin = layout.pad - layout.inset
  const { fill, stroke } = node.style
  if (!isGradient(fill) && !(stroke && isGradient(stroke.color)))
    layout.lines.forEach((line, i) =>
      drawLine(ctx, node.style, layout, line, i),
    )
  else {
    // a gradient is painted on a layer of its own: the letters (or outline) in white, the gradient kept where they are; the outline first, then the letters, each casting the shadow
    for (const part of ['stroke', 'fill'] as const) {
      const paint = part === 'fill' ? fill : stroke?.color
      if (paint === undefined) continue
      const layer = context2d(ctx.canvas.width, ctx.canvas.height)
      prepare(layer, { ...node.style, dropShadow: null }, resolution)
      if (isGradient(paint)) layer.fillStyle = layer.strokeStyle = 'white'
      layout.lines.forEach((line, i) =>
        drawLine(layer, node.style, layout, line, i, part),
      )
      if (isGradient(paint)) {
        const { width, height } = layer.canvas
        const colours = context2d(width, height)
        const place = gradientPlace(
          layout,
          margin,
          resolution,
          paint.textureSpace,
        )
        const pixels = gradientPixels(paint, width, height, place)
        colours.putImageData(new ImageData(pixels, width, height), 0, 0)
        layer.setTransform(1, 0, 0, 1, 0, 0)
        layer.globalCompositeOperation = 'source-in'
        layer.drawImage(colours.canvas, 0, 0)
      }
      ctx.save()
      ctx.setTransform(1, 0, 0, 1, 0, 0) // the layer is in real pixels already; the shadow's offset is too
      ctx.drawImage(layer.canvas, 0, 0)
      ctx.restore()
    }
  }
  const css = cssSize(ctx.canvas.width, ctx.canvas.height, resolution)
  // the box in whole pixels of the painted canvas, as Pixi sizes a text by its texture: placed by its anchor, the picture lands on the pixel grid
  const box = { width: css.width - 2 * margin, height: css.height - 2 * margin }
  return { canvas: ctx.canvas, ...css, margin, box }
}

/**
 * A text's size in CSS pixels, measured without painting: its lines
 * laid out with the browser's metrics, and half its stroke around them,
 * as Pixi counts it. Its shadow stays out, as CSS's `text-shadow` stays
 * out of layout: what its anchor, bounds and hit test take.
 */
export function textSize(node: Text): { width: number; height: number } {
  const ctx = context2d(1, 1)
  ctx.font = fontOf(node.style)
  return boxOfLayout(laidOut(node, ctx))
}

function boxOfLayout(layout: Layout): { width: number; height: number } {
  const edge = layout.inset * 2
  return { width: layout.width + edge, height: layout.height + edge }
}

const cssSize = (width: number, height: number, resolution: number) => ({
  width: width / resolution,
  height: height / resolution,
})

/** Lines, the block they make, half the stroke around it (`inset`, inside the text's box) and the room stroke and shadow are painted in (`pad`), measured on `ctx` (its font set). */
export function laidOut(node: Text, ctx: Context2d) {
  const { style } = node
  spaced(ctx, style)
  // Canvas 2D adds the spacing after every letter, the last too: a line is as wide as its letters and the gaps between them
  const measure = (s: string) =>
    s ? ctx.measureText(s).width - style.letterSpacing : 0
  const wrapAt = style.wordWrap ? style.wordWrapWidth : undefined
  const lines = wrapLines(node.content, measure, wrapAt)
  const widths = lines.map(measure)
  const { ascent, lineHeight } = lineOf(ctx, style)
  const [width, height] = [Math.max(0, ...widths), lines.length * lineHeight]
  const inset = style.stroke ? style.stroke.width / 2 : 0
  return {
    ...{ lines, widths, width, height, lineHeight, ascent },
    ...{ inset, pad: padOf(style) },
  }
}

/** The font's ascent, and the line height: the style's, else the font's own. */
function lineOf(ctx: Context2d, style: TextStyle) {
  const metrics = ctx.measureText('Mg')
  const ascent = metrics.fontBoundingBoxAscent
  return {
    ascent,
    lineHeight: style.lineHeight || ascent + metrics.fontBoundingBoxDescent,
  }
}

type Layout = ReturnType<typeof laidOut>

/** The style's letter spacing on `ctx`, which measures and paints with it. */
function spaced(ctx: Context2d, style: TextStyle): void {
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

/** One line's outline and letters, or only one of them (`only`): what a gradient's layer paints. */
function drawLine(
  ctx: Context2d,
  style: TextStyle,
  layout: Layout,
  line: string,
  i: number,
  only?: 'stroke' | 'fill',
): void {
  const x = layout.pad + alignedX(style.align, layout.widths[i]!, layout.width)
  const y = layout.pad + i * layout.lineHeight + layout.ascent
  if (style.stroke && only !== 'fill') ctx.strokeText(line, x, y)
  if (only !== 'stroke') ctx.fillText(line, x, y)
}

function isGradient(
  paint: TextPaint,
): paint is LinearGradient | RadialGradient {
  return typeof paint === 'object' && 'kind' in paint
}

/**
 * Where a real pixel of the painted canvas is in a gradient's
 * `textureSpace`: the text's box starts `margin` CSS pixels in; `local`
 * is 0 to 1 over the band of the line the pixel is in (the box's whole
 * width, one line high; the stroke above the first line and below the
 * last belongs to them), `global` the box's own pixels.
 */
function gradientPlace(
  layout: Layout,
  margin: number,
  resolution: number,
  space: 'local' | 'global',
) {
  const width = layout.width + 2 * layout.inset || 1
  const { lineHeight, inset } = layout
  const last = layout.lines.length - 1
  return (x: number, y: number): readonly [number, number] => {
    const [bx, by] = [x / resolution - margin, y / resolution - margin]
    if (space === 'global') return [bx, by]
    const line = Math.min(
      Math.max(Math.floor((by - inset) / lineHeight), 0),
      last,
    )
    const top = inset + line * lineHeight
    return [bx / width, (by - top) / (lineHeight || 1)]
  }
}

/** Font, spacing, colours and shadow on a canvas just sized (sizing clears them). */
function prepare(ctx: Context2d, style: TextStyle, resolution: number): void {
  ctx.scale(resolution, resolution)
  Object.assign(ctx, {
    font: fontOf(style),
    fillStyle: isGradient(style.fill) ? 'white' : canvasColor(style.fill),
    textBaseline: 'alphabetic',
  })
  spaced(ctx, style)
  if (style.stroke) outline(ctx, style.stroke)
  if (style.dropShadow) shadow(ctx, style.dropShadow, resolution)
}

function outline(
  ctx: Context2d,
  stroke: NonNullable<TextStyle['stroke']>,
): void {
  Object.assign(ctx, {
    strokeStyle: isGradient(stroke.color) ? 'white' : canvasColor(stroke.color),
    lineWidth: stroke.width,
    lineJoin: 'round',
  })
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
export function canvasColor(color: ColorSource): string {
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
