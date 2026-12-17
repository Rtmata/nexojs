/** Batch c of glass's filters drawn by island with cable, pixels read back (y from the top). */
import * as cable from '../cable/index'
import { clear, texture } from '../cable/index'
import { draw, group, renderer, sprite } from '../island/index'
import { add } from '../line/index'
import { fxaa } from './fxaa'
import { oldFilm } from './old-film'
import { outline } from './outline'
import { pixelate } from './pixelate'
import { radialBlur } from './radial-blur'
import { reflection } from './reflection'
import { rgbSplit } from './rgb-split'
import { shockwave } from './shockwave'
import { simpleLightmap } from './simple-lightmap'
import { simplexNoise } from './simplex-noise'
import { tiltShift } from './tilt-shift'
import { twist } from './twist'
import { zoomBlur } from './zoom-blur'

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

/** Every pixel of the sprite, red only, row by row from the top. */
const sprite20 = (gl: WebGL2RenderingContext) =>
  Array.from(
    { length: 400 },
    (_, i) => pixel(gl, 5 + (i % 20), 5 + Math.floor(i / 20))[0],
  )

/** The ramp along `along` drawn plain and through `filter`: both rows (or columns). */
function rampedThrough(along: 'x' | 'y', make: (gpu: any) => any) {
  const { gpu, view } = start()
  draw(view, drawn(ramp(gpu, along), []))
  const plain = line(gpu.gl, along)
  draw(view, drawn(ramp(gpu, along), [make(gpu)]))
  return [plain, line(gpu.gl, along)]
}

/** The whole sprite of a ramp along x and y at once, plain and through `filter`. */
function wholeThrough(make: (gpu: any) => any) {
  const { gpu, view } = start()
  const both = image(gpu, 20, 20, (x, y) => [x * 6 + y * 6, 128, 64])
  draw(view, drawn(both, []))
  const plain = sprite20(gpu.gl)
  draw(view, drawn(both, [make(gpu)]))
  return [plain, sprite20(gpu.gl)]
}

/** The filters of batch c, each built from the fixture's GPU (a lightmap needs a texture). */
const FILTERS: Record<string, (gpu: any, settings: any) => any> = {
  oldFilm: (_, s) => oldFilm(s),
  outline: (_, s) => outline(s),
  pixelate: (_, s) => pixelate(s),
  radialBlur: (_, s) => radialBlur(s),
  reflection: (_, s) => reflection(s),
  rgbSplit: (_, s) => rgbSplit(s),
  shockwave: (_, s) => shockwave(s),
  simplexNoise: (_, s) => simplexNoise(s),
  tiltShift: (_, s) => tiltShift(s),
  twist: (_, s) => twist(s),
  zoomBlur: (_, s) => zoomBlur(s),
  fxaa: (_, s) => fxaa(s),
}

/** 80 × 80 and colourful: a gradient, diagonal stripes and a ring, every edge hard. */
const colourful = (gpu: any) =>
  image(gpu, 80, 80, (x, y) => {
    const ring = Math.abs(Math.hypot(x - 40, y - 40) - 22) < 4
    if (ring) return [255, 230, 40]
    const stripe = (x + y) % 16 < 8
    return [x * 3, y * 3, stripe ? 255 : 60]
  })

;(window as any).glassTest = {
  /** The ramp's middle row (or column) plain and through a filter by name, with `settings`. */
  ramped(name: string, settings: any, along: 'x' | 'y' = 'x') {
    return rampedThrough(along, (gpu) => FILTERS[name]!(gpu, settings))
  },
  /** A ramp across and down, every sprite pixel's red, plain and through a filter by name. */
  whole(name: string, settings: any) {
    return wholeThrough((gpu) => FILTERS[name]!(gpu, settings))
  },
  /** A see-through sprite on a grey target through old film's grain alone: every sprite pixel's red. */
  filmOnNothing() {
    const { gpu, view } = start()
    clear(gpu, [0.5, 0.5, 0.5, 1])
    const nothing = texture(gpu, new ImageData(20, 20), {
      scaleMode: 'nearest',
    })
    const grain = { sepia: 0, scratch: 0, vignetting: 0, noise: 0.5, seed: 0.7 }
    draw(view, drawn(nothing, [oldFilm(grain)]))
    return sprite20(gpu.gl)
  },
  /** One colour through a filter by name: the sprite's centre, and the pixel 1 above its top. */
  flat(name: string, settings: any, rgb: number[]) {
    const { gpu, view } = start()
    draw(view, drawn(solid(gpu, rgb), [FILTERS[name]!(gpu, settings)]))
    return [pixel(gpu.gl, 15, 15), pixel(gpu.gl, 15, 4)]
  },
  /** A column of a grey sprite through a filter by name, red only, top to bottom. */
  greyColumn(name: string, settings: any) {
    const { gpu, view } = start()
    draw(
      view,
      drawn(solid(gpu, [100, 100, 100]), [FILTERS[name]!(gpu, settings)]),
    )
    return column(gpu.gl)
  },
  /** A column of the ramp down through a filter by name, red only, top to bottom. */
  rampColumn(name: string, settings: any) {
    const { gpu, view } = start()
    draw(view, drawn(ramp(gpu, 'y'), [FILTERS[name]!(gpu, settings)]))
    return column(gpu.gl)
  },
  /** White through a lightmap dark on top, lit below (or all white): the top and bottom pixels. */
  lit(darkTop: boolean) {
    const { gpu, view } = start()
    const lightMap = image(gpu, 2, 2, (_, y) =>
      darkTop && y === 0 ? [0, 0, 0] : [255, 255, 255],
    )
    const night = simpleLightmap({ lightMap })
    draw(view, drawn(solid(gpu, [255, 255, 255]), [night]))
    return [pixel(gpu.gl, 15, 7), pixel(gpu.gl, 15, 22)]
  },
  /** Vertical stripes, 2 wide, through a tilt shift sharp along the top: a row near the top and one near the bottom. */
  tilted(blur: number) {
    const { gpu, view } = start()
    const stripes = image(gpu, 20, 20, (x) =>
      x % 4 < 2 ? [255, 255, 255] : [0, 0, 0],
    )
    const model = tiltShift({
      start: [0, 0],
      end: [20, 0],
      blur,
      gradientBlur: 10,
    })
    const row = (y: number) =>
      Array.from({ length: 8 }, (_, i) => pixel(gpu.gl, 11 + i, y)[0])
    draw(view, drawn(stripes, []))
    const plain = [row(5), row(23)]
    // the filtered stripes alone: near the area's bottom the blur reads the empty texture past it, as Pixi's, and lets through what is under it
    clear(gpu, [0, 0, 0, 1])
    draw(view, drawn(stripes, [model]))
    return [plain, [row(5), row(23)]]
  },
  /** A hard diagonal, white above, through FXAA or not: every red value of the sprite. */
  diagonal(smoothed: boolean) {
    const { gpu, view } = start()
    const edge = image(gpu, 20, 20, (x, y) =>
      2 * x > y ? [255, 255, 255] : [0, 0, 0],
    )
    draw(view, drawn(edge, smoothed ? [fxaa()] : []))
    return sprite20(gpu.gl)
  },
  /** For a person to look at: the colourful image plain and through every filter of batch c. */
  picture() {
    const cell = 90
    const { gpu, view } = start(7 * cell + 10, 2 * cell + 10)
    const stage = group()
    const card = colourful(gpu)
    const glow = image(gpu, 40, 40, (x, y) => {
      const l = Math.max(0, 255 - Math.hypot(x - 14, y - 14) * 12)
      return [l, l * 0.9, l * 0.6]
    })
    const middle: [number, number] = [40, 40]
    const filters = [
      [],
      [oldFilm({ seed: 0.2, noise: 0.2 })],
      [outline({ thickness: 4, color: 'gold' })],
      [pixelate({ size: 8 })],
      [radialBlur({ angle: Math.PI / 6, center: middle, kernelSize: 15 })],
      [reflection({ amplitude: [0, 3], waveLength: [10, 30] })],
      [rgbSplit({ red: [-4, 0], green: [0, 4], blue: [0, 0] })],
      [
        shockwave({
          center: middle,
          speed: 1,
          time: 26,
          amplitude: 12,
          wavelength: 24,
          brightness: 1.6,
        }),
      ],
      [simpleLightmap({ lightMap: glow, color: 0x202040 })],
      [simplexNoise({ noiseScale: 6, strength: 0.6 })],
      [
        tiltShift({
          start: [0, 40],
          end: [80, 40],
          blur: 12,
          gradientBlur: 30,
        }),
      ],
      [twist({ center: middle, radius: 36, angle: 3, padding: 0 })],
      [zoomBlur({ center: middle, strength: 0.25, innerRadius: 8 })],
      [fxaa()],
    ]
    filters.forEach((f, i) =>
      add(
        stage,
        sprite(card, {
          x: 10 + (i % 7) * cell,
          y: 10 + Math.floor(i / 7) * cell,
          width: 80,
          height: 80,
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
