/** Batch b of pixi-filters' ports drawn by island with cable, pixels read back (y from the top). */
import * as cable from '../cable/index'
import { clear, texture } from '../cable/index'
import { draw, group, renderer, sprite } from '../island/index'
import { add } from '../line/index'
import { crossHatch } from './cross-hatch'
import { dot } from './dot'
import { dropShadow } from './drop-shadow'
import { emboss } from './emboss'
import { glitch } from './glitch'
import { glow } from './glow'
import { godray } from './godray'
import { luma } from './luma'
import { hslAdjustment } from './hsl-adjustment'
import { kawaseBlur } from './kawase-blur'
import { motionBlur } from './motion-blur'
import { multiColorReplace } from './multi-color-replace'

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

/** Pixels from a function of x and y, `[r, g, b]` opaque or `[r, g, b, a]` premultiplied. */
function image(
  gpu: any,
  width: number,
  height: number,
  rgba: (x: number, y: number) => number[],
) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    const [r, g, b, a = 255] = rgba(i % width, Math.floor(i / width))
    data.set([r!, g!, b!, a], i * 4)
  }
  return texture(gpu, new ImageData(data, width, height), {
    scaleMode: 'nearest',
  })
}

const solid = (gpu: any, rgb: number[]) => image(gpu, 1, 1, () => rgb)

/** A 20 × 20 sprite at 5, 5 through `filters`. */
const drawn = (texture: any, filters: any[]) =>
  sprite(texture, { x: 5, y: 5, width: 20, height: 20, filters })

/** A 10 × 10 sprite at 10, 10 through `filters`: room around it for what spreads. */
const small = (texture: any, filters: any[]) =>
  sprite(texture, { x: 10, y: 10, width: 10, height: 10, filters })

/** Steps of 12 along x, so a move of 4 pixels shows as a step of 48. */
const ramp = (gpu: any) =>
  image(gpu, 20, 20, (x) => [x * 12, 255 - x * 12, 128])

/** The sprite's middle row, red only. */
const row = (gl: WebGL2RenderingContext) =>
  Array.from({ length: 12 }, (_, i) => pixel(gl, 9 + i, 15)[0]!)

/** The whole sprite's pixels, row by row from the top. */
const all = (gl: WebGL2RenderingContext) =>
  Array.from({ length: 20 }, (_, y) =>
    Array.from({ length: 20 }, (_, x) => pixel(gl, 5 + x, 5 + y)),
  )

/** The filter of `name` set as a test asks, by plain values. */
const FILTERS: Record<string, (o: any) => any> = {
  crossHatch: () => crossHatch(),
  dot: (o) => dot(o),
  emboss: (o) => emboss(o),
  glow: (o) => glow(o),
  godray: (o) => godray(o),
  luma: () => luma(),
  hslAdjustment: (o) => hslAdjustment(o),
  kawaseBlur: (o) => kawaseBlur(o),
  motionBlur: (o) => motionBlur(o),
  multiColorReplace: (o) => multiColorReplace(o),
}

/** 60 × 60, for a person to look at: red, a gradient, a checkerboard and a yellow disc on nothing. */
const colourful = (gpu: any) =>
  image(gpu, 60, 60, (x, y) => {
    if (x < 30 && y < 30) return [230, 30, 40]
    if (y < 30) return [(x - 30) * 8, y * 8, 255]
    if (x < 30)
      return (Math.floor(x / 5) + Math.floor(y / 5)) % 2
        ? [250, 250, 250]
        : [30, 90, 200]
    const inside = Math.hypot(x - 45, y - 45) < 13
    return inside ? [255, 220, 0, 255] : [0, 0, 0, 0]
  })

;(window as any).glassTest = {
  /** One colour, 20 × 20, through the filter of `name` with `options`: the centre pixel. */
  centre(name: string, options: object, rgb: number[]) {
    const { gpu, view } = start()
    draw(view, drawn(solid(gpu, rgb), [FILTERS[name]!(options)]))
    return pixel(gpu.gl, 15, 15)
  },
  /**
   * A dark 20 × 20 sprite through crossHatch at `x`, `y` (inside a
   * filtered group with `nested`): the red of the screen's pixels from
   * 8, 8 to 20, 20, which every place tried covers.
   */
  hatchedAt(x: number, y: number, nested = false) {
    const { gpu, view } = start()
    const node = sprite(solid(gpu, [20, 20, 20]), {
      ...{ x, y, width: 20, height: 20, filters: [crossHatch()] },
    })
    if (nested) {
      const outer = group({ filters: [luma()], x: 1, y: 1 })
      Object.assign(node, { x: x - 1, y: y - 1 })
      add(outer, node, life)
      draw(view, outer)
    } else draw(view, node)
    return Array.from({ length: 13 }, (_, j) =>
      Array.from({ length: 13 }, (_, i) => pixel(gpu.gl, 8 + i, 8 + j)[0]),
    )
  },
  /** One colour through the filter: every pixel of the sprite. */
  every(name: string, options: object, rgb: number[]) {
    const { gpu, view } = start()
    draw(view, drawn(solid(gpu, rgb), [FILTERS[name]!(options)]))
    return all(gpu.gl)
  },
  /** A white 10 × 10 square at 10, 10 through the filter: the pixels at `points`. */
  square(name: string, options: object, points: [number, number][]) {
    const { gpu, view } = start()
    draw(view, small(solid(gpu, [255, 255, 255]), [FILTERS[name]!(options)]))
    return points.map(([x, y]) => pixel(gpu.gl, x, y))
  },
  /** The same white square as a red drop shadow alone, moved by `offset`: the pixels at `points`. */
  shadowed(offset: [number, number], points: [number, number][]) {
    const { gpu, view } = start()
    const shadow = dropShadow({
      shadowOnly: true,
      offset,
      kernels: [0],
      color: 'red',
      alpha: 1,
    })
    draw(view, small(solid(gpu, [255, 255, 255]), [shadow]))
    return points.map(([x, y]) => pixel(gpu.gl, x, y))
  },
  /** A ramp's middle row, plain and through one glitch slice moving `move` of 4 pixels. */
  glitched(move: number) {
    const { gpu, view } = start()
    draw(view, drawn(ramp(gpu), []))
    const plain = row(gpu.gl)
    const broken = glitch({ slices: 1, offset: 4, fillMode: 'clamp' })
    Object.assign(broken, { sizes: [1], offsets: [move] })
    draw(view, drawn(ramp(gpu), [broken]))
    return [plain, row(gpu.gl)]
  },
  /**
   * A 40 × 20 ramp down (steps of 12) through one glitch slice moving a
   * full 4 pixels at `direction`: the column at its middle, red only,
   * plain and moved.
   */
  glitchedWide(direction: number) {
    const { gpu, view } = start(50, 30)
    const down = image(gpu, 40, 20, (_x, y) => [y * 12, 0, 128])
    const wide = (filters: any[]) =>
      sprite(down, { x: 5, y: 5, width: 40, height: 20, filters })
    const column = () =>
      Array.from({ length: 20 }, (_, i) => pixel(gpu.gl, 25, 5 + i)[0]!)
    draw(view, wide([]))
    const plain = column()
    const broken = glitch({
      slices: 1,
      offset: 4,
      direction,
      fillMode: 'clamp',
    })
    Object.assign(broken, { sizes: [1], offsets: [1] })
    draw(view, wide([broken]))
    return [plain, column()]
  },
  /** The ramp's whole middle row, red only, plain and through one slice moving a full 4 pixels left, the gap filled by `fillMode`. */
  glitchedGap(fillMode: string) {
    const { gpu, view } = start()
    const whole = () =>
      Array.from({ length: 20 }, (_, i) => pixel(gpu.gl, 5 + i, 15)[0]!)
    draw(view, drawn(ramp(gpu), []))
    const plain = whole()
    const broken = glitch({ slices: 1, offset: 4, fillMode: fillMode as any })
    Object.assign(broken, { sizes: [1], offsets: [1] })
    clear(gpu, [0, 0, 0, 1]) // the gap shows only what the filter draws there
    draw(view, drawn(ramp(gpu), [broken]))
    return [plain, whole()]
  },
  /** For a person to look at: the colourful image plain and through every filter of the batch. */
  picture() {
    const cell = 80
    const { gpu, view } = start(7 * cell + 10, 2 * cell + 10)
    const art = colourful(gpu)
    const broken = glitch({ slices: 6, offset: 12, red: [3, 0], blue: [-3, 0] })
    Object.assign(broken, {
      sizes: [0.2, 0.1, 0.25, 0.15, 0.2, 0.1],
      offsets: [0.5, -0.8, 0.2, 1, -0.4, 0.7],
    })
    const shadow = dropShadow({
      shadowOnly: true,
      offset: [5, 5],
      blur: 3,
      color: 'white',
    })
    const swap = multiColorReplace({
      replacements: [
        [0xe61e28, 'royalblue'],
        [0xffdc00, 'magenta'],
      ],
      tolerance: 0.2,
    })
    const each: any[][] = [
      [],
      [crossHatch()],
      [dot({ scale: 1.2 })],
      [shadow],
      [emboss()],
      [broken],
      [glow({ color: 'cyan', distance: 8 })],
      [godray({ gain: 0.6, time: 1 })],
      [luma()],
      [hslAdjustment({ hue: (2 * Math.PI) / 3, saturation: 0.3 })],
      [kawaseBlur({ strength: 6 })],
      [motionBlur({ velocity: [12, 4], kernelSize: 9 })],
      [swap],
    ]
    const stage = group()
    each.forEach((filters, i) => {
      const at = { x: 15 + (i % 7) * cell, y: 15 + Math.floor(i / 7) * cell }
      add(stage, sprite(art, { ...at, width: 60, height: 60, filters }), life)
      if (filters[0] === shadow)
        add(stage, sprite(art, { ...at, width: 60, height: 60 }), life)
    })
    draw(view, stage)
    document.body.append(gpu.surface as HTMLCanvasElement)
    return true
  },
}
