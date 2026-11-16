/**
 * Colours as the graphics modules take them (line's `ColorSource`: a
 * number, a CSS colour, an array), read into four numbers. CSS colours
 * are read by the browser itself. Internal: not a module.
 */

import type { ColorSource } from '../line/nodes'

/** Red, green, blue, alpha, 0 to 1. */
export type Rgba = readonly [number, number, number, number]

/** CSS colours read once each: a bitmap text's fill and a filter's colour are read every frame. */
const read = new Map<string, Rgba>()

type Probe = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D

let probe: Probe | undefined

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
  if (typeof color === 'string') return read.get(color) ?? readCss(color, owner)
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

/** The browser paints one pixel in `css`, kept for the next read; a text it can't read leaves the marker colour. */
function readCss(css: string, owner: string): Rgba {
  const ctx = (probe ??= onePixel())
  ctx.clearRect(0, 0, 1, 1)
  ctx.fillStyle = MARKER
  ctx.fillStyle = css
  if (ctx.fillStyle === MARKER && !isMarker(css))
    throw notAColor(`"${css}"`, owner)
  ctx.fillRect(0, 0, 1, 1)
  const data = ctx.getImageData(0, 0, 1, 1).data
  const made = [...data].map((c) => c / 255) as unknown as Rgba
  read.set(css, made)
  return made
}

/** A 1 × 1 canvas: offscreen where the browser has it (a worker too), else one of the page. */
function onePixel(): Probe {
  if (typeof OffscreenCanvas !== 'undefined')
    return new OffscreenCanvas(1, 1).getContext('2d')!
  return Object.assign(document.createElement('canvas'), {
    width: 1,
  }).getContext('2d')!
}

/** A colour nobody writes, to tell an unreadable text from a real one. */
const MARKER = '#010203'

const isMarker = (css: string) => css.trim().toLowerCase() === MARKER

function notAColor(shown: string, owner: string): Error {
  return new Error(
    `${owner}: ${shown} is not a colour; write 0xRRGGBB (0xff6347), a CSS colour ('tomato', '#ff6347') or [r, g, b, a] from 0 to 1`,
  )
}
