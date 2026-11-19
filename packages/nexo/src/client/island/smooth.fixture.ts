/** island's smooth graphics drawn with cable, pixels read back (y from the top). */
import * as cable from '../cable/index'
import { clear, framebuffer, readPixels } from '../cable/index'
import { add } from '../line/index'
import {
  circle,
  draw,
  fill,
  graphics,
  group,
  linearGradient,
  lineTo,
  moveTo,
  rect,
  renderer,
  roundRect,
  smoothGraphics,
  star,
  stroke,
  type Graphics,
  type SmoothGraphics,
} from './index'

const life = { signal: new AbortController().signal }

/** A size × size surface over black, not antialiased unless asked. */
function start(size: number, antialias = false) {
  const canvas = Object.assign(document.createElement('canvas'), {
    width: size,
    height: size,
  })
  const gpu = cable.cable(canvas, { ...life, antialias })
  clear(gpu, [0, 0, 0, 1])
  return { gpu, view: renderer(gpu, { ...life, backend: cable }), canvas }
}

/** Each pixel's red, 0 to 255, and what they add up to (in whole pixels) and how many are neither 0 nor 255. */
function coverage(pixels: Uint8Array) {
  let [sum, partial] = [0, 0]
  for (let i = 0; i < pixels.length; i += 4) {
    const red = pixels[i]!
    sum += red / 255
    if (red > 0 && red < 255) partial++
  }
  return { sum, partial }
}

/**
 * Smooth shapes of every kind (fills with curves and sharp corners,
 * miter, round and bevel joins, caps, a pixel line, a gradient), each
 * placed its own way (turned, scaled unevenly, skewed, see-through,
 * tinted), all in `batchMode`.
 */
function variety(batchMode: SmoothGraphics['batchMode']) {
  const root = group()
  const places = [
    { x: 30, y: 30, rotation: 0.3 },
    { x: 90, y: 30, scaleX: 1.6, scaleY: 0.7 },
    { x: 30, y: 90, skewX: 0.4, alpha: 0.6 },
    { x: 90, y: 90, rotation: -0.8, tint: 0x80ff80 },
  ]
  for (const place of places) {
    const g = smoothGraphics({ ...place, batchMode })
    roundRect(g, -12, -12, 24, 24, 5)
    fill(
      g,
      linearGradient({
        start: [0, 0],
        end: [1, 1],
        colorStops: [
          { offset: 0, color: 0xff0000 },
          { offset: 1, color: 0x0000ff },
        ],
      }),
    )
    star(g, 0, 0, 5, 9, 4)
    stroke(g, { width: 2, fill: 0xffffff, join: 'miter' })
    moveTo(g, -14, 16)
    lineTo(g, 0, 22)
    lineTo(g, 14, 16)
    stroke(g, { width: 3, fill: 0xffcc00, join: 'round', cap: 'round' })
    circle(g, 8, -8, 3)
    stroke(g, { width: 1, fill: 0x00ffff, pixelLine: true })
    moveTo(g, -14, -18)
    lineTo(g, -4, -14)
    lineTo(g, 6, -18)
    stroke(g, { width: 2, fill: 0xff00ff, join: 'bevel', cap: 'square' })
    add(root, g, life)
  }
  return root
}

/** Two pictures' pixels that differ, and by how much at most. */
function compare(a: Uint8Array, b: Uint8Array) {
  let [differ, most] = [0, 0]
  for (let i = 0; i < a.length; i++) {
    const d = Math.abs(a[i]! - b[i]!)
    if (d > 0) differ++
    most = Math.max(most, d)
  }
  return { differ, most }
}

/** A square 20.4 wide at (5.3, 5.3), turned a little, red over black, drawn by `make`. */
function square(make: () => Graphics | SmoothGraphics) {
  const g = make()
  Object.assign(g, { x: 30, y: 30, rotation: 0.3 })
  rect(g, -10.2, -10.2, 20.4, 20.4)
  fill(g, 0xff0000)
  return g
}

;(window as any).smoothTest = {
  /** The same shapes batched (moved on the CPU) and kept (moved on the GPU), on a surface without antialias: how far apart, and how much is lit. */
  batchedAndKept() {
    const pictures = (['batch', 'no-batch'] as const).map((mode) => {
      const { gpu, view } = start(120)
      draw(view, variety(mode))
      return readPixels(gpu)
    })
    return {
      ...compare(pictures[0]!, pictures[1]!),
      lit: coverage(pictures[0]!).sum,
    }
  },

  /** The same shapes in a render group (recorded in its space, replayed under it) and drawn as they are, the group moved and turned. */
  inRenderGroup() {
    const pictures = [true, false].map((renderGroup) => {
      const { gpu, view } = start(120)
      const outer = group({ renderGroup, x: 10, y: 5, rotation: 0.05 })
      add(outer, variety('auto'), life)
      draw(view, outer)
      return readPixels(gpu)
    })
    return {
      ...compare(pictures[0]!, pictures[1]!),
      lit: coverage(pictures[0]!).sum,
    }
  },

  /** On a surface without antialias: what a smooth square and a graphics one cover, and how many of their pixels are partly covered. */
  squareWithoutMsaa() {
    const out: Record<string, { sum: number; partial: number }> = {}
    for (const [name, make] of [
      ['smooth', () => smoothGraphics()],
      ['graphics', () => graphics()],
    ] as const) {
      const { gpu, view } = start(60)
      draw(view, square(make))
      out[name] = coverage(readPixels(gpu))
    }
    return { area: 20.4 * 20.4, ...out }
  },

  /** The same square drawn into a framebuffer made without antialias. */
  squareInFramebuffer() {
    const { gpu, view } = start(60, true)
    const target = framebuffer(gpu, { width: 60, height: 60 })
    clear(gpu, [0, 0, 0, 1], { target })
    draw(
      view,
      square(() => smoothGraphics()),
      { target },
    )
    return { area: 20.4 * 20.4, ...coverage(readPixels(gpu, { target })) }
  },

  /** A 1-pixel line turned 30°, 50 long: what it covers. */
  thinLine() {
    const { gpu, view } = start(80)
    const g = smoothGraphics({ x: 10, y: 20, rotation: Math.PI / 6 })
    moveTo(g, 0, 0)
    lineTo(g, 50, 0)
    stroke(g, { width: 1, fill: 0xff0000 })
    draw(view, g)
    return coverage(readPixels(gpu))
  },

  /** A horizontal pixel line 2 wide in a node scaled 4: the rows it lights, on whole pixels. */
  pixelLineRows() {
    const { gpu, view } = start(60)
    const g = smoothGraphics({ x: 5, y: 10, scaleX: 4, scaleY: 4 })
    moveTo(g, 0, 5)
    lineTo(g, 10, 5)
    stroke(g, { width: 2, fill: 0xff0000, pixelLine: true })
    draw(view, g)
    const pixels = readPixels(gpu)
    const column = 25 // the line's middle
    const rows: number[] = []
    for (let y = 0; y < 60; y++)
      if (pixels[(y * 60 + column) * 4]! > 0) rows.push(y)
    return rows
  },

  /** A linear gradient across a square, red to blue: its left and right ends. */
  gradient() {
    const { gpu, view } = start(40)
    const g = smoothGraphics()
    rect(g, 0, 0, 40, 40)
    fill(
      g,
      linearGradient({
        start: [0, 0],
        end: [1, 0],
        colorStops: [
          { offset: 0, color: 0xff0000 },
          { offset: 1, color: 0x0000ff },
        ],
      }),
    )
    draw(view, g)
    const pixels = readPixels(gpu)
    const at = (x: number) => [
      ...pixels.subarray((20 * 40 + x) * 4, (20 * 40 + x) * 4 + 4),
    ]
    return { left: at(1), right: at(38) }
  },

  /** Drawn (batched, or kept), the context lost and given back, drawn again: whether the two pictures are the same. */
  async afterContextLoss(batchMode: SmoothGraphics['batchMode'] = 'batch') {
    const { gpu, view, canvas } = start(60)
    const root = group()
    add(
      root,
      square(() => smoothGraphics({ batchMode })),
      life,
    )
    draw(view, root)
    const before = readPixels(gpu)
    const fired = (type: string) =>
      new Promise((done) =>
        canvas.addEventListener(type, () => setTimeout(done), { once: true }),
      )
    const lose = gpu.gl.getExtension('WEBGL_lose_context')!
    lose.loseContext()
    await fired('webglcontextlost')
    lose.restoreContext()
    await fired('webglcontextrestored')
    clear(gpu, [0, 0, 0, 1])
    draw(view, root)
    const after = readPixels(gpu)
    let differ = 0
    for (let i = 0; i < before.length; i++) if (before[i] !== after[i]) differ++
    return { differ, lit: coverage(before).sum }
  },
}
