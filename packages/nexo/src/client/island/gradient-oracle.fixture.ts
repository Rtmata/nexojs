/**
 * Radial gradients drawn by island and by Canvas 2D's own
 * `createRadialGradient`, the same circles and stops over the same black:
 * how far apart the two pictures are, pixel by pixel.
 */
import * as cable from '../cable/index'
import { draw, fill, graphics, radialGradient, rect, renderer } from './index'

const SIZE = 64
const life = { signal: new AbortController().signal }

/** A case: the inner circle (x, y, radius), then the outer one, in canvas pixels. */
type Circles = readonly [number, number, number, number, number, number]

const CASES: Record<string, Circles> = {
  // one centre, a point inside: the plain glow
  'equal centres, inner radius 0': [32, 32, 0, 32, 32, 28],
  'equal centres, inner radius 10': [32, 32, 10, 32, 32, 28],
  'focal inside, off the centre': [24, 28, 4, 32, 32, 28],
  // the inner circle touches the outer one from inside: the last case that isn't a cone
  'focal on the outer circle': [8, 32, 0, 32, 32, 24],
  // most of the square lies past the outer circle, in the last stop's colour
  'pad: a small circle in a large square': [32, 32, 0, 32, 32, 10],
  // the focal circle reaches outside the outer one: Canvas 2D paints a cone
  'cone: focal outside the circle': [4, 32, 6, 40, 32, 12],
  'cone: inner circle larger than the outer': [32, 32, 20, 36, 32, 10],
}

const STOPS = [
  { offset: 0, color: 'red' },
  { offset: 0.5, color: 'lime' },
  { offset: 1, color: 'blue' },
]

/** The canvas's own picture of the gradient, over black, rows from the top. */
function canvasPicture(circles: Circles) {
  const canvas = document.createElement('canvas')
  Object.assign(canvas, { width: SIZE, height: SIZE })
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = 'black'
  ctx.fillRect(0, 0, SIZE, SIZE)
  const painted = ctx.createRadialGradient(...circles)
  for (const { offset, color } of STOPS) painted.addColorStop(offset, color)
  ctx.fillStyle = painted
  ctx.fillRect(0, 0, SIZE, SIZE)
  return ctx.getImageData(0, 0, SIZE, SIZE).data
}

/**
 * island's picture of the same gradient over a square that covers the
 * canvas, rows from the top: a message instead when island can't make
 * that gradient.
 */
function islandPicture(circles: Circles): Uint8Array | string {
  const [x0, y0, r0, x1, y1, r1] = circles
  let gradient
  try {
    gradient = radialGradient({
      center: [x0, y0],
      innerRadius: r0,
      outerCenter: [x1, y1],
      outerRadius: r1,
      colorStops: STOPS,
      textureSpace: 'global',
    })
  } catch (error) {
    return (error as Error).message
  }
  const canvas = document.createElement('canvas')
  Object.assign(canvas, { width: SIZE, height: SIZE })
  const gpu = cable.cable(canvas, { ...life, antialias: false })
  cable.clear(gpu, [0, 0, 0, 1])
  const view = renderer(gpu, { ...life, backend: cable })
  const g = graphics()
  rect(g, 0, 0, SIZE, SIZE)
  fill(g, gradient)
  draw(view, g)
  return cable.readPixels(gpu)
}

;(window as any).gradientOracle = {
  /**
   * Each case's difference: the largest of any channel (0 to 255), the
   * mean over every colour channel, and the share of pixels with a
   * channel more than 8 apart; or island's message when it can't draw it.
   */
  compare() {
    return Object.entries(CASES).map(([name, circles]) => {
      const drawn = islandPicture(circles)
      if (typeof drawn === 'string') return { name, refused: drawn }
      const oracle = canvasPicture(circles)
      let [most, sum, over] = [0, 0, 0]
      for (let pixel = 0; pixel < SIZE * SIZE; pixel++) {
        let worst = 0
        for (let channel = 0; channel < 3; channel++) {
          const i = pixel * 4 + channel
          const apart = Math.abs(drawn[i]! - oracle[i]!)
          sum += apart
          worst = Math.max(worst, apart)
        }
        most = Math.max(most, worst)
        if (worst > 8) over++
      }
      return {
        name,
        most,
        mean: sum / (SIZE * SIZE * 3),
        over8: over / (SIZE * SIZE),
      }
    })
  },
}
