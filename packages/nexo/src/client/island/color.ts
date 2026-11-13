import { context2d, type Context2d } from './text'

/** A colour as the backend takes it: red, green, blue, alpha from 0 to 1, premultiplied. */
export type Premultiplied = [number, number, number, number]

/** Colours read once each: a bitmap text's fill is read every frame. */
const read = new Map<string, Premultiplied>()

let probe: Context2d | undefined

/**
 * A CSS colour (`'#e63946'`, `'rgb(0 0 0 / 50%)'`, `'white'`) as the
 * backend takes it, read by the browser itself. A text that isn't a colour
 * throws, naming it.
 */
export function premultiplied(css: string): Premultiplied {
  const known = read.get(css)
  if (known) return known
  const made = painted(css)
  read.set(css, made)
  return made
}

/** The browser paints one pixel in `css`; a text it can't read leaves the marker colour. */
function painted(css: string): Premultiplied {
  const ctx = (probe ??= context2d(1, 1))
  ctx.clearRect(0, 0, 1, 1)
  ctx.fillStyle = MARKER
  ctx.fillStyle = css
  if (ctx.fillStyle === MARKER && !isMarker(css)) throw notAColor(css)
  ctx.fillRect(0, 0, 1, 1)
  const [r, g, b, a] = [...ctx.getImageData(0, 0, 1, 1).data].map(
    (c) => c / 255,
  )
  return [r! * a!, g! * a!, b! * a!, a!] // ImageData is straight alpha: premultiply
}

/** A colour nobody writes, to tell an unreadable text from a real one. */
const MARKER = '#010203'

const isMarker = (css: string) => css.trim().toLowerCase() === MARKER

function notAColor(css: string): Error {
  return new Error(
    `island: "${css}" is not a CSS colour; write one such as '#e63946' or 'white'`,
  )
}
