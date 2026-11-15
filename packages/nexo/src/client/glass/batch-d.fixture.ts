/** Batch d of glass's filters, those that read the filter's own input, drawn by island with cable: pixels read back (y from the top). */
import * as cable from '../cable/index'
import { clear, texture } from '../cable/index'
import { draw, group, renderer, sprite } from '../island/index'
import { add } from '../line/index'
import { advancedBloom } from './advanced-bloom'
import { backdropBlur } from './backdrop-blur'
import { bloom } from './bloom'
import { dropShadow } from './drop-shadow'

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

/** Pixels from a function of x and y giving red, green, blue and alpha (0 to 255, straight). */
function image(
  gpu: any,
  width: number,
  height: number,
  rgba: (x: number, y: number) => number[],
) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i++)
    data.set(rgba(i % width, Math.floor(i / width)), i * 4)
  return texture(gpu, new ImageData(data, width, height), {
    scaleMode: 'nearest',
  })
}

const solid = (gpu: any, rgb: number[]) => image(gpu, 1, 1, () => [...rgb, 255])

/** 20 × 20 of `dark`, a white 4 × 4 square in its middle. */
const spot = (gpu: any, dark: number) =>
  image(gpu, 20, 20, (x, y) => {
    const inside = x >= 8 && x < 12 && y >= 8 && y < 12
    return inside ? [255, 255, 255, 255] : [dark, dark, dark, 255]
  })

/** A 20 × 20 sprite at 5, 5 through `filters`, drawn alone. */
function drawn(texture: any, filters: any[]) {
  return sprite(texture, { x: 5, y: 5, width: 20, height: 20, filters })
}

/** Red of a dark pixel beside the square (2 from it) and of one far from it (in the corner). */
const nearAndFar = (gl: WebGL2RenderingContext) => [
  pixel(gl, 11, 15)[0],
  pixel(gl, 6, 6)[0],
]

/** A 3 × 20 opaque red stripe on the left, see-through black (alpha 64) beside it. */
const pane = (gpu: any) =>
  image(gpu, 20, 20, (x) => (x < 3 ? [255, 0, 0, 255] : [0, 0, 0, 64]))

/** Black on the left, white from x 15: a hard edge. */
function edge(gpu: any) {
  const stage = group()
  const white = solid(gpu, [255, 255, 255])
  add(stage, sprite(white, { x: 15, y: 0, width: 15, height: 30 }), life)
  return stage
}

;(window as any).glassTest = {
  /** The square's dark neighbour and a far dark pixel, plain then through `kind`'s bloom. */
  bloomed(kind: 'bloom' | 'advancedBloom') {
    const { gpu, view } = start()
    draw(view, drawn(spot(gpu, 30), []))
    const plain = nearAndFar(gpu.gl)
    const shine = kind === 'bloom' ? bloom({ strength: 4 }) : advancedBloom()
    draw(view, drawn(spot(gpu, 30), [shine]))
    return [plain, nearAndFar(gpu.gl)]
  },
  /**
   * A red 10 × 10 square in a see-through 20 × 20 sprite at 5, 5, through
   * bloom, over a blue background: the middle row, x 5 to 24.
   */
  haloOverBlue() {
    const { gpu, view } = start()
    const stage = group()
    const blue = sprite(solid(gpu, [0, 0, 255]), { width: 30, height: 30 })
    const square = image(gpu, 20, 20, (x, y) => {
      const inside = x >= 5 && x < 15 && y >= 5 && y < 15
      return inside ? [255, 0, 0, 255] : [0, 0, 0, 0]
    })
    add(stage, blue, life)
    add(stage, drawn(square, [bloom({ strength: 4 })]), life)
    draw(view, stage)
    return Array.from({ length: 20 }, (_, i) => pixel(gpu.gl, 5 + i, 15))
  },
  /** A dark sprite (under the default threshold) through advancedBloom: its middle pixel. */
  darkAdvancedBloom() {
    const { gpu, view } = start()
    draw(view, drawn(solid(gpu, [60, 80, 40]), [advancedBloom()]))
    return pixel(gpu.gl, 15, 15)
  },
  /** The pane over the hard edge, plain and through backdropBlur: the middle row from x 5 to 24. */
  frosted(filtered: boolean) {
    const { gpu, view } = start()
    const stage = edge(gpu)
    const filters = filtered ? [backdropBlur({ strength: 6 })] : []
    add(stage, drawn(pane(gpu), filters), life)
    draw(view, stage)
    return Array.from({ length: 20 }, (_, i) => pixel(gpu.gl, 5 + i, 15))
  },
  /** A 10 × 10 red square at 10, 10 with a green shadow: inside it, in the shadow past its corner, and before it. */
  shadowed(shadowOnly: boolean) {
    const { gpu, view } = start()
    const shadow = dropShadow({ color: 0x00ff00, alpha: 1, shadowOnly })
    const red = solid(gpu, [255, 0, 0])
    const square = sprite(red, {
      x: 10,
      y: 10,
      width: 10,
      height: 10,
      filters: [shadow],
    })
    draw(view, square)
    return [pixel(gpu.gl, 12, 12), pixel(gpu.gl, 21, 21), pixel(gpu.gl, 7, 7)]
  },
  /**
   * For a person to look at: bloom, advancedBloom, backdropBlur and
   * dropShadow, each plain on top and filtered below.
   */
  picture() {
    const cell = 80
    const { gpu, view } = start(4 * (cell + 10) + 10, 2 * (cell + 10) + 10)
    clear(gpu, [0.12, 0.12, 0.14, 1])
    const stage = group()
    const lights = image(gpu, cell, cell, (x, y) => {
      const d = Math.hypot(x - 40, y - 40)
      if (d < 6) return [255, 250, 220, 255]
      if (Math.abs(x - 20) < 3 && Math.abs(y - 60) < 3)
        return [255, 80, 200, 255]
      if (Math.abs(x - 62) < 4 && Math.abs(y - 18) < 2)
        return [120, 220, 255, 255]
      return [20 + y / 4, 20, 40 + x / 4, 255]
    })
    const stripes = image(gpu, cell, cell, (x, y) =>
      (x + y) % 16 < 8 ? [250, 210, 40, 255] : [30, 60, 160, 255],
    )
    const panel = image(gpu, 50, 50, (x, y) =>
      x > 6 && x < 20 && y > 6 && y < 20
        ? [230, 40, 40, 255]
        : [255, 255, 255, 90],
    )
    const card = image(gpu, 44, 44, (x, y) =>
      Math.hypot(x - 22, y - 22) < 20 ? [240, 120, 30, 255] : [0, 0, 0, 0],
    )
    const light = solid(gpu, [225, 225, 230])
    const place = (column: number, row: number) => ({
      x: 10 + column * (cell + 10),
      y: 10 + row * (cell + 10),
    })
    for (const row of [0, 1]) {
      const at = (column: number) => place(column, row)
      const on = (filters: any[]) => (row === 1 ? filters : [])
      const size = { width: cell, height: cell }
      add(
        stage,
        sprite(lights, {
          ...at(0),
          ...size,
          filters: on([bloom({ strength: 6 })]),
        }),
        life,
      )
      add(
        stage,
        sprite(lights, {
          ...at(1),
          ...size,
          filters: on([advancedBloom({ threshold: 0.6, bloomScale: 1.5 })]),
        }),
        life,
      )
      add(stage, sprite(stripes, { ...at(2), ...size }), life)
      const { x, y } = at(2)
      add(
        stage,
        sprite(panel, {
          x: x + 15,
          y: y + 15,
          width: 50,
          height: 50,
          filters: on([backdropBlur({ strength: 1.5 })]),
        }),
        life,
      )
      add(stage, sprite(light, { ...at(3), ...size }), life)
      const c = at(3)
      add(
        stage,
        sprite(card, {
          x: c.x + 14,
          y: c.y + 14,
          width: 44,
          height: 44,
          filters: on([dropShadow({ offset: [6, 6], blur: 4 })]),
        }),
        life,
      )
    }
    draw(view, stage)
    document.body.append(gpu.surface as HTMLCanvasElement)
    return true
  },
}
