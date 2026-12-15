/**
 * Colours as the graphics modules take them (line's `ColorSource`: a
 * number, a CSS colour, an array), read into four numbers. CSS colours
 * are read by the browser itself. Internal: not a module.
 */

import { BoundedCache } from '../../shared/cache/bounded-cache'
import type { ColorSource } from '../line/nodes'

/** Red, green, blue, alpha, 0 to 1. */
export type Rgba = readonly [number, number, number, number]

/**
 * CSS colours read once each: a bitmap text's fill and a filter's colour
 * are read every frame. Bounded: a colour written as text that changes
 * every frame (`hsl(${t % 360} …)`) is a new text each time.
 */
const readColors = new BoundedCache<string, Rgba>(256)

type Probe = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D

let probe: Probe | undefined

/**
 * Two colours written before the one read: a text the browser can't read
 * leaves the last one as it was. One isn't enough, as a real colour may be
 * written exactly as it (`rgb(1, 2, 3)` is `#010203`).
 */
const MARKERS = ['#010203', '#000000'] as const

/**
 * A colour as it is, not premultiplied: `0xRRGGBB` (opaque), a CSS
 * colour (`'tomato'`, `'#ff6347'`, `'rgb(255 99 71 / 50%)'`) or
 * `[r, g, b, a?]` from 0 to 1 (alpha 1 when left out). Anything else
 * throws, naming it and `owner` (the module asking).
 *
 *   straight(0xff0000, 'island') // [1, 0, 0, 1]
 *   straight('rgb(0 0 255 / 50%)', 'island') // [0, 0, 1, 0.5…]
 *   straight([1, 0, 0], 'island') // [1, 0, 0, 1]
 */
export function straight(color: ColorSource, owner: string): Rgba {
  if (typeof color === 'string')
    return readColors.remember(color, () => readCss(color, owner))
  if (typeof color === 'number') {
    if (!(color >= 0 && color <= 0xffffff))
      throw notAColor(String(color), owner) // NaN too
    if (!Number.isInteger(color))
      // what a random colour written as Math.random() * 0xffffff gives
      throw new Error(
        `${owner}: ${color} is not a colour: 0xRRGGBB is a whole number; round it down with Math.floor(${color})`,
      )
    const [r, g, b] = [(color >> 16) & 255, (color >> 8) & 255, color & 255]
    return [r / 255, g / 255, b / 255, 1]
  }
  const fits = color.length === 3 || color.length === 4
  if (!fits || !color.every((c) => c >= 0 && c <= 1))
    throw notAColor(`[${color.join(', ')}]`, owner)
  return [color[0], color[1], color[2], color[3] ?? 1]
}

/**
 * A colour premultiplied by its alpha, as the GPU takes it: half-
 * transparent red, `'rgb(255 0 0 / 50%)'` or `[1, 0, 0, 0.5]`, is
 * `[0.5, 0, 0, 0.5]`.
 *
 *   premultiplied([1, 0, 0, 0.5], 'island') // [0.5, 0, 0, 0.5]
 */
export function premultiplied(color: ColorSource, owner: string): Rgba {
  const [r, g, b, a] = straight(color, owner)
  return [r * a, g * a, b * a, a]
}

/**
 * Red, green and blue, 0 to 1, for the places a colour is opaque: where
 * an alpha of its own sits beside it (`alphaField`: a filter's `alpha`,
 * a particle's), or where none is used at all. A colour with an alpha
 * below 1 throws, saying where its alpha goes: nothing is dropped
 * without a word.
 *
 *   rgb('white', 'glass') // [1, 1, 1]
 *   rgb('rgb(0 0 0 / 50%)', 'glass', 'alpha') // throws: write it opaque, and alpha: 0.5
 */
export function rgb(
  color: ColorSource,
  owner: string,
  alphaField?: string,
): [number, number, number] {
  const [r, g, b, a] = straight(color, owner)
  if (a < 1) {
    const shown =
      typeof color === 'string'
        ? `"${color}"`
        : Array.isArray(color)
          ? `[${color.join(', ')}]`
          : String(color)
    const where = alphaField
      ? `write it opaque, and its alpha in \`${alphaField}\` (${alphaField}: ${+a.toFixed(3)})`
      : 'a colour here is opaque: write it without alpha'
    throw new Error(
      `${owner}: ${shown} has an alpha of its own, which isn't read here; ${where}`,
    )
  }
  return [r, g, b]
}

/**
 * The browser reads `css` and writes it back (`fillStyle`): `#rrggbb`
 * or `rgba(r, g, b, a)` for an sRGB colour, which keeps red, green and
 * blue whole at any alpha, 0 too. A colour the browser keeps in its own
 * space (`oklch(…)`, `lab(…)`, `color(…)`, in Chromium and WebKit) is
 * painted opaque into one pixel, its alpha read from the text apart:
 * painting it see-through would mix its red, green and blue with the
 * alpha in 8 bits, and lose them at 0.
 */
function readCss(css: string, owner: string): Rgba {
  const ctx = (probe ??= onePixel())
  const [first, second] = MARKERS
  ctx.fillStyle = first
  ctx.fillStyle = css
  let written = String(ctx.fillStyle)
  if (written === first) {
    ctx.fillStyle = second
    ctx.fillStyle = css
    written = String(ctx.fillStyle)
    if (written === second) throw notAColor(`"${css}"`, owner)
  }
  return fromSrgb(written) ?? painted(ctx, written)
}

/** `#rrggbb` or `rgba(r, g, b, a)`, as a canvas writes an sRGB colour; anything else `undefined`. */
function fromSrgb(written: string): Rgba | undefined {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(written)
  if (hex) {
    const [r, g, b] = hex.slice(1).map((c) => parseInt(c, 16) / 255)
    return [r!, g!, b!, 1]
  }
  const rgba = /^rgba\((\d+), (\d+), (\d+), ([\d.e-]+)\)$/.exec(written)
  if (!rgba) return undefined
  const [r, g, b] = rgba.slice(1, 4).map((c) => Number(c) / 255)
  return [r!, g!, b!, Number(rgba[4])]
}

/** A colour in another space, `fn(… / alpha)`: painted without its alpha, the alpha read from the text. */
function painted(ctx: Probe, written: string): Rgba {
  const alpha = / \/ ([\d.e-]+)\)$/.exec(written)
  const opaque = alpha ? written.replace(/ \/ [\d.e-]+\)$/, ')') : written
  ctx.clearRect(0, 0, 1, 1)
  ctx.fillStyle = opaque
  ctx.fillRect(0, 0, 1, 1)
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
  return [r! / 255, g! / 255, b! / 255, alpha ? Number(alpha[1]) : 1]
}

/** A 1 × 1 canvas: offscreen where the browser has it (a worker too), else one of the page. */
function onePixel(): Probe {
  if (typeof OffscreenCanvas !== 'undefined')
    return new OffscreenCanvas(1, 1).getContext('2d')!
  return Object.assign(document.createElement('canvas'), {
    width: 1,
  }).getContext('2d')!
}

function notAColor(shown: string, owner: string): Error {
  return new Error(
    `${owner}: ${shown} is not a colour; write 0xRRGGBB (0xff6347), a CSS colour ('tomato', '#ff6347') or [r, g, b, a] from 0 to 1`,
  )
}
