/** glass's batch a of pixi-filters ports drawn by island with cable, pixels read back (y from the top). */
import * as cable from '../cable/index'
import { clear, texture } from '../cable/index'
import { draw, group, renderer, sprite } from '../island/index'
import { add } from '../line/index'
import { adjustment } from './adjustment'
import { ascii } from './ascii'
import { bevel } from './bevel'
import { bulgePinch } from './bulge-pinch'
import { colorGradient } from './color-gradient'
import { colorMap } from './color-map'
import { colorOverlay } from './color-overlay'
import { colorReplace } from './color-replace'
import { convolution } from './convolution'

const life = { signal: new AbortController().signal }

function start(width = 30, height = 30) {
  const canvas = document.createElement('canvas')
  Object.assign(canvas, { width, height })
  const gpu = cable.cable(canvas, { signal: new AbortController().signal })
  clear(gpu, [0, 0, 0, 1])
  return { gpu, view: renderer(gpu, { ...life, backend: cable }) }
}

/** One pixel, y from the top. */
function pixel(gl: WebGL2RenderingContext, x: number, y: number) {
  const out = new Uint8Array(4)
  gl.readPixels(
    x,
    gl.drawingBufferHeight - 1 - y,
    1,
    1,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    out,
  )
  return [...out]
}

/** Pixels from a function of x and y, `[r, g, b]` opaque or `[r, g, b, a]` straight, nearest or linear. */
function image(
  gpu: any,
  width: number,
  height: number,
  rgba: (x: number, y: number) => number[],
  scaleMode: 'nearest' | 'linear' = 'nearest',
) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    const [r, g, b, a = 255] = rgba(i % width, Math.floor(i / width))
    data.set([r!, g!, b!, a], i * 4)
  }
  return texture(gpu, new ImageData(data, width, height), { scaleMode })
}

const solid = (gpu: any, rgb: number[]) => image(gpu, 1, 1, () => rgb)

/** A 20 × 20 sprite at 5, 5 through `filters`, drawn alone. */
function drawn(texture: any, filters: any[]) {
  return sprite(texture, { x: 5, y: 5, width: 20, height: 20, filters })
}

/** One colour through `filters`: the sprite's centre pixel. */
function centre(rgb: number[], filters: (gpu: any) => any[]) {
  const { gpu, view } = start()
  draw(view, drawn(solid(gpu, rgb), filters(gpu)))
  return pixel(gpu.gl, 15, 15)
}

/** Steps of 12 down the sprite, red only: a pixel's row shows where it was read. */
const rampDown = (gpu: any) => image(gpu, 20, 20, (_x, y) => [y * 12, 0, 0])

/** The sprite's column at x 15, red only, top to bottom: plain, and through `filters`. */
function columns(filters: () => any[]) {
  const { gpu, view } = start()
  const column = () =>
    Array.from({ length: 20 }, (_, i) => pixel(gpu.gl, 15, 5 + i)[0]!)
  draw(view, drawn(rampDown(gpu), []))
  const plain = column()
  draw(view, drawn(rampDown(gpu), filters()))
  return [plain, column()]
}

/**
 * A colour table of size 2 (4 × 2): each slice of blue a square with red
 * across and green down, `rgb` of those three, linear as tables are.
 */
function table(gpu: any, rgb: (r: number, g: number, b: number) => number[]) {
  return image(
    gpu,
    4,
    2,
    (x, y) => rgb(x % 2, y, Math.floor(x / 2)).map((c) => c * 255),
    'linear',
  )
}

/** The same colours, the two ways a filter takes them. */
const LIME = [0x00ff00, 'lime'] as const

;(window as any).glassTest = {
  /** [200, 100, 50] through an adjustment of `options`. */
  adjusted(options: object) {
    return centre([200, 100, 50], () => [adjustment(options)])
  },
  /**
   * A dark sprite as white characters of size 8: the lit pixels of its
   * top-left cell, `[x, y]` from the cell's top left.
   */
  asciiCell() {
    const { gpu, view } = start()
    draw(view, drawn(solid(gpu, [20, 20, 20]), [ascii({ color: 0xffffff })]))
    const lit: number[][] = []
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++)
        if (pixel(gpu.gl, 5 + x, 5 + y)[0]! > 128) lit.push([x, y])
    return lit
  },
  /** A white sprite as characters in its own colours and in lime: a lit pixel of each ('#', 2 across and 1 down in its cell). */
  asciiColours() {
    const lit = (filter: any) => {
      const { gpu, view } = start()
      draw(view, drawn(solid(gpu, [255, 255, 255]), [filter]))
      return pixel(gpu.gl, 5 + 2, 5 + 1)
    }
    return [lit(ascii()), lit(ascii({ color: 'lime' }))]
  },
  /** A square of `rgba` (grey by default) bevelled with `options`: its top-left edge, its centre and its bottom-right edge. */
  bevelled(options: object, rgba = [128, 128, 128]) {
    const { gpu, view } = start()
    draw(view, drawn(solid(gpu, rgba), [bevel(options)]))
    const [topLeft, middle, bottomRight] = [
      pixel(gpu.gl, 5, 5),
      pixel(gpu.gl, 15, 15),
      pixel(gpu.gl, 24, 24),
    ]
    return [topLeft, middle, bottomRight]
  },
  /** The ramp's column, plain and through a bulge-pinch of `options`. */
  bulged(options: object) {
    return columns(() => [bulgePinch(options)])
  },
  /** An opaque white sprite under a gradient of `options`: its middle row, left to right. */
  gradientRow(options: object) {
    const { gpu, view } = start()
    draw(view, drawn(solid(gpu, [255, 255, 255]), [colorGradient(options)]))
    return Array.from({ length: 20 }, (_, i) => pixel(gpu.gl, 5 + i, 15))
  },
  /** An opaque white sprite under a gradient of `options`: its left, right, top and bottom middles. */
  gradient(options: object) {
    const { gpu, view } = start()
    const filter = colorGradient(options)
    draw(view, drawn(solid(gpu, [255, 255, 255]), [filter]))
    return [
      pixel(gpu.gl, 6, 15),
      pixel(gpu.gl, 23, 15),
      pixel(gpu.gl, 15, 6),
      pixel(gpu.gl, 15, 23),
    ]
  },
  /** `rgba` ([200, 100, 50] by default) through a size-2 table that is the identity, or one that turns green over. */
  mapped(which: 'identity' | 'greenOver', rgba = [200, 100, 50]) {
    return centre(rgba, (gpu) => [
      colorMap({
        colorMap: table(gpu, (r, g, b) =>
          which === 'identity' ? [r, g, b] : [r, 1 - g, b],
        ),
      }),
    ])
  },
  /** [200, 100, 50] under lime at `alpha`, given as 0xRRGGBB (0) or as CSS (1). */
  overlaid(alpha: number, how: 0 | 1) {
    return centre([200, 100, 50], () => [
      colorOverlay({ color: LIME[how], alpha }),
    ])
  },
  /** [200, 100, 50] with `originalColor` replaced by blue within `tolerance`. */
  replaced(originalColor: number, tolerance: number) {
    return centre([200, 100, 50], () => [
      colorReplace({ originalColor, targetColor: 0x0000ff, tolerance }),
    ])
  },
  /**
   * The ramp's column, plain and through a convolution of `matrix`. The
   * step is 1 / 30 of the texture, one pixel: the filter's texture is
   * the 30 × 30 surface's size (Pixi's `width` is the texture's too).
   */
  convolved(matrix: number[]) {
    return columns(() => [convolution({ matrix, width: 30, height: 30 })])
  },
  /** For a person to look at: a colourful picture plain and through each filter of the batch. */
  picture() {
    const [cell, size, across] = [90, 80, 5]
    const { gpu, view } = start(across * cell + 10, 2 * cell + 10)
    const colourful = image(
      gpu,
      size,
      size,
      (x, y) => [
        x * 3,
        y * 3,
        (Math.floor(x / 10) + Math.floor(y / 10)) % 2 ? 255 : 60,
      ],
      'linear',
    )
    const swapRedBlue = table(gpu, (r, g, b) => [b, g, r])
    const filters = [
      [],
      [adjustment({ gamma: 1.4, saturation: 1.8, contrast: 1.2 })],
      [ascii({ size: 6 })],
      [bevel({ thickness: 4 })],
      [bulgePinch({ radius: 35, strength: 0.8 })],
      [
        colorGradient({
          stops: [
            { offset: 0, color: 'orange', alpha: 0.9 },
            { offset: 1, color: 'purple', alpha: 0.2 },
          ],
          angle: Math.PI,
        }),
      ],
      [colorMap({ colorMap: swapRedBlue })],
      [colorOverlay({ color: 'teal', alpha: 0.6 })],
      [colorReplace({ originalColor: 0x0000ff, targetColor: 'gold' })],
      [
        convolution({
          matrix: [-2, -1, 0, -1, 1, 1, 0, 1, 2], // emboss
          width: 128, // an 80-pixel sprite's filter texture: the next power of two
          height: 128,
        }),
      ],
    ]
    const stage = group()
    filters.forEach((f, i) =>
      add(
        stage,
        sprite(colourful, {
          x: 10 + (i % across) * cell,
          y: 10 + Math.floor(i / across) * cell,
          width: size,
          height: size,
          filters: f,
        }),
        life,
      ),
    )
    draw(view, stage)
    const canvas = gpu.surface as HTMLCanvasElement
    canvas.style.cssText = `width:${canvas.width * 2}px;image-rendering:pixelated`
    document.body.append(canvas)
    return true
  },
}
