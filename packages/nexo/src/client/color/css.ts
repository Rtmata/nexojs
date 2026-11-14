/**
 * CSS colours read by the browser itself, for the graphics modules
 * (island's text, glass's colour adjustments). Internal: not a module.
 */

/** Red, green, blue, alpha, 0 to 1. */
export type Rgba = [number, number, number, number]

/** Colours read once each: a bitmap text's fill is read every frame. */
const read = new Map<string, Rgba>()

type Probe = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D

let probe: Probe | undefined

/**
 * A CSS colour (`'#e63946'`, `'rgb(0 0 0 / 50%)'`, `'white'`) premultiplied
 * by its alpha, as the GPU takes it. A text that isn't a colour throws,
 * naming it and `owner` (the module asking).
 */
export function premultiplied(css: string, owner: string): Rgba {
  const [r, g, b, a] = straight(css, owner)
  return [r * a, g * a, b * a, a]
}

/** A CSS colour as it is, not premultiplied. */
export function straight(css: string, owner: string): Rgba {
  const known = read.get(css)
  if (known) return known
  const made = painted(css, owner)
  read.set(css, made)
  return made
}

/** The browser paints one pixel in `css`; a text it can't read leaves the marker colour. */
function painted(css: string, owner: string): Rgba {
  const ctx = (probe ??= onePixel())
  ctx.clearRect(0, 0, 1, 1)
  ctx.fillStyle = MARKER
  ctx.fillStyle = css
  if (ctx.fillStyle === MARKER && !isMarker(css)) throw notAColor(css, owner)
  ctx.fillRect(0, 0, 1, 1)
  const data = ctx.getImageData(0, 0, 1, 1).data
  return [...data].map((c) => c / 255) as Rgba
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

function notAColor(css: string, owner: string): Error {
  return new Error(
    `${owner}: "${css}" is not a CSS colour; write one such as '#e63946' or 'white'`,
  )
}
