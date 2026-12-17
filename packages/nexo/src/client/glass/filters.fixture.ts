/** glass's filters drawn by island with cable, pixels read back (y from the top). */
import * as cable from '../cable/index'
import { clear, texture } from '../cable/index'
import { draw, group, renderer, sprite } from '../island/index'
import { add } from '../line/index'
import {
  alpha,
  blur,
  colorMatrix,
  crt,
  displacement,
  grayscale,
  negative,
  noise,
  pixelate,
  sepia,
  tint,
} from './index'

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

/** Opaque pixels from a function of x and y. */
function image(
  gpu: any,
  width: number,
  height: number,
  rgb: (x: number, y: number) => number[],
) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i++)
    data.set([...rgb(i % width, Math.floor(i / width)), 255], i * 4)
  return texture(gpu, new ImageData(data, width, height), {
    scaleMode: 'nearest',
  })
}

const solid = (gpu: any, rgb: number[]) => image(gpu, 1, 1, () => rgb)

/** A 20 × 20 sprite at 5, 5 through `filters`, drawn alone. */
function drawn(texture: any, filters: any[]) {
  return sprite(texture, { x: 5, y: 5, width: 20, height: 20, filters })
}

/** Steps of 12 along x (or y), so a move of 4 pixels shows as a step of 48. */
const ramp = (gpu: any, along: 'x' | 'y') =>
  image(gpu, 20, 20, (x, y) => {
    const step = (along === 'x' ? x : y) * 12
    return [step, 255 - step, 128]
  })

/** One row (or column) of the sprite's middle, red only. */
function line(gl: WebGL2RenderingContext, along: 'x' | 'y') {
  const at = Array.from({ length: 12 }, (_, i) => 9 + i)
  return at.map((i) => (along === 'x' ? pixel(gl, i, 15) : pixel(gl, 15, i))[0])
}

/** A column of the sprite, red only, top to bottom. */
const column = (gl: WebGL2RenderingContext) =>
  Array.from({ length: 20 }, (_, i) => pixel(gl, 15, 5 + i)[0])

/** A CRT with every effect off: each test turns on the one it looks at. */
const quiet = { lineWidth: 0, vignetting: 0, noise: 0 }

/** 160 × 120, as an old game's screen: a checkerboard over colour bars. */
const BARS = [
  [255, 255, 255],
  [255, 255, 0],
  [0, 255, 255],
  [0, 255, 0],
  [255, 0, 255],
  [255, 0, 0],
  [0, 0, 255],
  [20, 20, 20],
]
const testCard = (gpu: any) =>
  image(gpu, 160, 120, (x, y) => {
    if (y >= 60) return BARS[Math.floor(x / 20)]!
    const cell = (Math.floor(x / 10) + Math.floor(y / 10)) % 2
    return cell ? [240, 240, 240] : [40, 60, 160]
  })

;(window as any).glassTest = {
  /** A white square's left edge, blurred: a pixel 1 and one 6 outside it. */
  blurred(strength: number) {
    const { gpu, view } = start()
    draw(
      view,
      sprite(solid(gpu, [255, 255, 255]), {
        x: 10,
        y: 10,
        width: 10,
        height: 10,
        filters: [blur({ strength })],
      }),
    )
    return [pixel(gpu.gl, 9, 15)[0], pixel(gpu.gl, 4, 15)[0]]
  },
  /**
   * A ramp past the left edge, pixelated (or a white square, blurred), drawn
   * alone and inside a parent whose filter changes nothing but has
   * `padding`: how many pixels of the two pictures differ.
   */
  nested(kind: 'pixelate' | 'blur', padding: number) {
    const { gpu, view } = start(64, 64)
    const [picture, filter] =
      kind === 'pixelate'
        ? [ramp(gpu, 'x'), pixelate({ size: 8 })] // each block takes the colour at its corner: a moved block shows
        : [solid(gpu, [255, 255, 255]), blur({ strength: 4 })]
    const square = () =>
      sprite(picture, { x: -7, y: 5, width: 30, height: 30, filters: [filter] })
    const read = () => {
      const out = new Uint8Array(64 * 64 * 4)
      gpu.gl.readPixels(0, 0, 64, 64, gpu.gl.RGBA, gpu.gl.UNSIGNED_BYTE, out)
      return out
    }
    draw(view, square())
    const alone = read()
    clear(gpu, [0, 0, 0, 1])
    const nothing = alpha({ alpha: 1 })
    nothing.padding = padding
    const parent = group({ filters: [nothing] })
    add(parent, square(), life)
    draw(view, parent)
    const inside = read()
    let differ = 0
    for (let i = 0; i < alone.length; i += 4)
      if (alone[i] !== inside[i]) differ++
    return differ
  },
  /** Pure red through a colour matrix helper. */
  matrixed(helper: 'grayscale' | 'negative') {
    const { gpu, view } = start()
    const film = colorMatrix()
    if (helper === 'grayscale') grayscale(film, { scale: 0.5 })
    else negative(film)
    draw(view, drawn(solid(gpu, [255, 0, 0]), [film]))
    return pixel(gpu.gl, 15, 15)
  },
  /** A ramp's middle row (or column), plain and through a flat map of `rgb` with scale 8. */
  displaced(rgb: number[], along: 'x' | 'y') {
    const { gpu, view } = start()
    const map = sprite(solid(gpu, rgb), { width: 20, height: 20 })
    draw(view, drawn(ramp(gpu, along), []))
    const plain = line(gpu.gl, along)
    draw(view, drawn(ramp(gpu, along), [displacement({ map, scale: 8 })]))
    return [plain, line(gpu.gl, along)]
  },
  /**
   * The same, the ramp in a group turned a quarter: the map lies in the
   * group's space, so its red pushes down the screen's column, not across.
   */
  displacedTurned() {
    const { gpu, view } = start()
    const turned = (filters: any[]) => {
      const g = group({ x: 15, y: 15, rotation: Math.PI / 2, filters })
      add(
        g,
        sprite(ramp(gpu, 'x'), { x: -10, y: -10, width: 20, height: 20 }),
        life,
      )
      return g
    }
    const map = sprite(solid(gpu, [255, 128, 128]), {
      x: -10,
      y: -10,
      width: 20,
      height: 20,
    })
    draw(view, turned([]))
    const plain = line(gpu.gl, 'y')
    draw(view, turned([displacement({ map, scale: 8 })]))
    return [plain, line(gpu.gl, 'y')]
  },
  /** `tint` by a CSS colour and by the same as 0xRRGGBB: the same matrix. */
  tintedBoth() {
    const [byName, byNumber] = [colorMatrix(), colorMatrix()]
    tint(byName, { color: 'tomato' })
    tint(byNumber, { color: 0xff6347 })
    return [byName.matrix, byNumber.matrix]
  },
  /** A ramp's middle row, plain and with grain of `amount`, at `seed`. */
  grained(amount: number, seed = 0.7) {
    const { gpu, view } = start()
    draw(view, drawn(ramp(gpu, 'x'), []))
    const plain = line(gpu.gl, 'x')
    draw(view, drawn(ramp(gpu, 'x'), [noise({ amount, seed })]))
    return [plain, line(gpu.gl, 'x')]
  },
  /** A white sprite's column through scanlines of `lineContrast`, straight. */
  scanned(lineContrast: number) {
    const { gpu, view } = start()
    const screen = crt({ ...quiet, lineWidth: 1, curvature: 0, lineContrast })
    draw(view, drawn(solid(gpu, [255, 255, 255]), [screen]))
    return column(gpu.gl)
  },
  /** A white sprite through the default vignette alone: its corner and its centre. */
  vignetted() {
    const { gpu, view } = start()
    draw(
      view,
      drawn(solid(gpu, [255, 255, 255]), [crt({ ...quiet, vignetting: 0.3 })]),
    )
    return [pixel(gpu.gl, 5, 5), pixel(gpu.gl, 15, 15)]
  },
  /** One colour through a CRT with curvature 0 and every effect off: the centre pixel. */
  crtCentre(rgb: number[]) {
    const { gpu, view } = start()
    draw(view, drawn(solid(gpu, rgb), [crt({ ...quiet, curvature: 0 })]))
    return pixel(gpu.gl, 15, 15)
  },
  /** A ramp's middle row, plain and through a CRT's grain of `noise` alone, at `seed`. */
  crtGrained({ noise, seed = 0.7 }: { noise: number; seed?: number }) {
    const { gpu, view } = start()
    draw(view, drawn(ramp(gpu, 'x'), []))
    const plain = line(gpu.gl, 'x')
    draw(view, drawn(ramp(gpu, 'x'), [crt({ ...quiet, noise, seed })]))
    return [plain, line(gpu.gl, 'x')]
  },
  /** A white sprite at alpha 0.5 on a see-through target, through a CRT's grain and vignette: the alpha of its centre and of its corner. */
  crtSeeThrough() {
    const { gpu, view } = start()
    clear(gpu, [0, 0, 0, 0])
    const half = sprite(solid(gpu, [255, 255, 255]), {
      x: 5,
      y: 5,
      width: 20,
      height: 20,
      alpha: 0.5,
      filters: [crt({ ...quiet, noise: 0.3, vignetting: 0.3 })],
    })
    draw(view, half)
    return [pixel(gpu.gl, 15, 15)[3], pixel(gpu.gl, 6, 6)[3]]
  },
  /**
   * For a person to look at: a 160 × 120 test card plain and through a
   * CRT, drawn at its own size and shown three times bigger, nearest, so
   * each scanline is one of the card's rows.
   */
  crtPicture() {
    const { gpu, view } = start(2 * 160 + 3 * 10, 120 + 2 * 10)
    const card = testCard(gpu)
    const screen = crt({
      curvature: 2,
      lineContrast: 0.5,
      noise: 0.1,
      seed: 0.5,
    })
    const stage = group()
    const at = (x: number, filters: any[]) =>
      sprite(card, { x, y: 10, width: 160, height: 120, filters })
    add(stage, at(10, []), life)
    add(stage, at(180, [screen]), life)
    draw(view, stage)
    const canvas = gpu.surface as HTMLCanvasElement
    canvas.style.cssText = `width:${canvas.width * 3}px;image-rendering:pixelated`
    document.body.append(canvas)
    return true
  },
  /** For a person to look at: plain, blur, grayscale, sepia, displacement, noise. */
  picture() {
    const { gpu, view } = start(6 * 70 + 10, 80)
    const stage = group()
    const colourful = image(gpu, 60, 60, (x, y) => [
      x * 4,
      y * 4,
      (x + y) % 20 < 10 ? 255 : 40,
    ])
    const waves = image(gpu, 60, 60, (x, y) => [
      128 + 127 * Math.sin(y / 3),
      128 + 127 * Math.sin(x / 4),
      0,
    ])
    const [grey, brown] = [colorMatrix(), colorMatrix()]
    grayscale(grey, { scale: 1 / 3 })
    sepia(brown)
    const ripple = displacement({ map: sprite(waves), scale: 12 })
    const filters = [
      [],
      [blur({ strength: 4 })],
      [grey],
      [brown],
      [ripple],
      [noise({ amount: 0.4, seed: 0.3 })],
    ]
    filters.forEach((f, i) =>
      add(
        stage,
        sprite(colourful, {
          x: 10 + i * 70,
          y: 10,
          width: 60,
          height: 60,
          filters: f,
        }),
        life,
      ),
    )
    draw(view, stage)
    document.body.append(gpu.surface as HTMLCanvasElement)
    return true
  },
}
