/** island's smooth graphics drawn with cable, pixels read back (y from the top). */
import * as cable from '../cable/index'
import { clear, framebuffer, readPixels } from '../cable/index'
import { add } from '../line/index'
import {
  circle,
  draw,
  erase,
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
import { smoothPartsOf } from './vector/smooth'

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
    moveTo(g, 16, -14)
    lineTo(g, 22, 0)
    lineTo(g, 16, 14)
    stroke(g, { width: 2, fill: 0x80ffff, dash: { dash: 3, gap: 2 } })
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

  /** Solid, dashed and solid smooth nodes in a render group (three runs) and drawn as they are, the group moved and turned. */
  dashedAmongSolidInRenderGroup() {
    const node = (x: number, dash?: { dash: number; gap: number }) => {
      const g = smoothGraphics({ x, y: 20 })
      circle(g, 0, 20, 14)
      stroke(g, { width: 3, fill: 0xff0000, ...(dash && { dash }) })
      return g
    }
    const pictures = [true, false].map((renderGroup) => {
      const { gpu, view } = start(120)
      const outer = group({ renderGroup, x: 4, y: 6, rotation: 0.05 })
      add(outer, node(20), life)
      add(outer, node(55, { dash: 4, gap: 3 }), life)
      const given = node(90)
      given.dash = { dash: 2, gap: 2 }
      add(outer, given, life)
      add(outer, node(55), life)
      draw(view, outer)
      return readPixels(gpu)
    })
    return {
      ...compare(pictures[0]!, pictures[1]!),
      lit: coverage(pictures[0]!).sum,
    }
  },

  /**
   * A dashed recording of a red line reading a freed texture, replayed
   * with dashes: it throws. Then the same line solid, from a smooth
   * batch with dashes (the same program): how many of its pixels along
   * y = 20 aren't full red.
   */
  solidAfterReplayThrew() {
    const { gpu } = start(128)
    const g = smoothGraphics()
    moveTo(g, 10, 20)
    lineTo(g, 110, 20)
    stroke(g, { width: 4, fill: 0xff0000 })
    const part = smoothPartsOf(g, 1, 0.5)[0]!
    const line: cable.SmoothShape = {
      ...part,
      tint: [1, 0, 0, 1],
      texture: null,
    }
    const own = new AbortController()
    const white = new ImageData(
      new Uint8ClampedArray([255, 255, 255, 255]),
      1,
      1,
    )
    const freed = cable.texture(gpu, white, { signal: own.signal })
    const recorded = cable.recordSmooth(gpu, [{ ...line, texture: freed }], {
      ...life,
      dashes: true,
    })
    own.abort()
    let threw = false
    try {
      cable.replay(gpu, recorded, { dash: { dash: 4, gap: 4, resolution: 1 } })
    } catch {
      threw = true
    }
    const smooth = cable.smoothBatch(gpu, {
      ...life,
      capacity: 64,
      dashes: true,
    })
    cable.addSmooth(smooth, [line])
    cable.flush(smooth)
    const pixels = readPixels(gpu)
    let notRed = 0
    for (let x = 20; x < 100; x++)
      if (pixels[(20 * 128 + x) * 4]! < 250) notRed++
    return { threw, notRed }
  },

  /** What cable says when dashes reach a smooth batch or recording made without them. */
  dashesWithoutDashes() {
    const { gpu } = start(10)
    const shape = {
      vertices: [
        0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 1, 0, 0, 0, 0, 0, 1, 0,
        1, 0, 2,
      ],
      travel: [0, 0, 0],
      indices: [0, 1, 2],
      dash: { dash: 1, gap: 1 },
      width: 1,
      pixelLine: false,
      miterLimit: 10,
      texture: null,
      tint: [1, 1, 1, 1] as [number, number, number, number],
      uv: [0, 0, 0, 0, 0, 0] as [
        number,
        number,
        number,
        number,
        number,
        number,
      ],
    }
    const errorOf = (run: () => void) => {
      try {
        run()
        return null
      } catch (error) {
        return (error as Error).message
      }
    }
    const solidBatch = cable.smoothBatch(gpu, { capacity: 16, ...life })
    const solidRecording = cable.recordSmooth(
      gpu,
      [{ ...shape, dash: null }],
      life,
    )
    const dashedRecording = cable.recordSmooth(gpu, [shape], {
      ...life,
      dashes: true,
    })
    const dash = { dash: 2, gap: 2, resolution: 1 }
    return {
      shapeIntoSolid: errorOf(() => cable.addSmooth(solidBatch, [shape])),
      dashIntoSolid: errorOf(() =>
        cable.addSmooth(solidBatch, [{ ...shape, dash: null }], { dash }),
      ),
      replaySolid: errorOf(() => cable.replay(gpu, solidRecording, { dash })),
      replayDashed: errorOf(() => cable.replay(gpu, dashedRecording, { dash })),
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

  /**
   * A horizontal line 4 wide from x 10 to 110 on row 20, dashes 10 long 5
   * apart, on a surface without antialias: the red of each pixel along
   * its middle row, and Pixi's DashLineShader's coverage at each pixel's
   * centre (its formula, worked out here), batched or kept.
   */
  dashedRow(batchMode: SmoothGraphics['batchMode'] = 'batch') {
    const { gpu, view } = start(128)
    const g = smoothGraphics({ batchMode })
    moveTo(g, 10, 20)
    lineTo(g, 110, 20)
    stroke(g, { width: 4, fill: 0xff0000, dash: { dash: 10, gap: 5 } })
    draw(view, g)
    const pixels = readPixels(gpu)
    const [dd, gg] = [10, 5]
    const red: number[] = []
    const expected: number[] = []
    for (let x = 0; x < 128; x++) {
      red.push(pixels[(20 * 128 + x) * 4]!)
      const along = x + 0.5 - 10
      const ends =
        Math.min(Math.max(x + 0.5 - 10 + 0.5, 0), 1) *
        Math.min(Math.max(110 - (x + 0.5) + 0.5, 0), 1) // the butt ends' pixel of coverage
      const t = ((along % (dd + gg)) + dd + gg) % (dd + gg)
      const dash =
        t < dd
          ? Math.min(0.5 * dd + 0.5 - Math.abs(t - 0.5 * dd), 1)
          : Math.max(Math.abs(t - 0.5 * gg - dd) - 0.5 * gg + 0.5, 0)
      expected.push(Math.round(255 * ends * dash))
    }
    return { red, expected }
  },

  /** A circle of radius 30 stroked 2 wide, dashes 6 long 6 apart: what it covers, against the solid one. */
  dashedCircle() {
    const lit = [null, { dash: 6, gap: 6 }].map((dash) => {
      const { gpu, view } = start(80)
      const g = smoothGraphics()
      circle(g, 40, 40, 30)
      stroke(g, { width: 2, fill: 0xff0000, ...(dash && { dash }) })
      draw(view, g)
      return coverage(readPixels(gpu)).sum
    })
    return { solid: lit[0]!, dashed: lit[1]! }
  },

  /** The same line drawn with dashes 4 and 4, then erased and drawn again with 8 and 2: what each covers, and whether the pictures differ. */
  dashChanged() {
    const { gpu, view } = start(80)
    const g = smoothGraphics()
    const pictures = [
      { dash: 4, gap: 4 },
      { dash: 8, gap: 2 },
    ].map((dash) => {
      erase(g)
      moveTo(g, 5, 40)
      lineTo(g, 75, 40)
      stroke(g, { width: 2, fill: 0xff0000, dash })
      clear(gpu, [0, 0, 0, 1])
      draw(view, g)
      return readPixels(gpu)
    })
    return {
      ...compare(pictures[0]!, pictures[1]!),
      lit: pictures.map((p) => coverage(p).sum),
    }
  },

  /** A pixel line dashed 4 and 4 in a node scaled 4: the lengths of its lit runs along it, in CSS pixels. */
  dashedPixelLine() {
    const { gpu, view } = start(100)
    const g = smoothGraphics({ x: 5, y: 10, scaleX: 4, scaleY: 4 })
    moveTo(g, 0, 5.125)
    lineTo(g, 20, 5.125)
    stroke(g, {
      width: 1,
      fill: 0xff0000,
      pixelLine: true,
      dash: { dash: 4, gap: 4 },
    })
    draw(view, g)
    const pixels = readPixels(gpu)
    const row = 30 // y 10 + 5.125 × 4 = 30.5: the middle of row 30
    const runs: number[] = []
    let run = 0
    for (let x = 0; x < 100; x++) {
      const on = pixels[(row * 100 + x) * 4]! > 127
      if (on) run++
      else if (run > 0) {
        runs.push(run)
        run = 0
      }
    }
    return runs
  },

  /** The same shapes dashed 3 and 2 (a pixel line among them), drawn at `resolution`, then given dashes 7 and 4 by its `dash` field, or erased and drawn again with them: whether the two pictures are the same, and how much they light. */
  dashFieldLikeRedrawn({
    batchMode = 'batch',
    resolution = 1,
  }: { batchMode?: SmoothGraphics['batchMode']; resolution?: number } = {}) {
    const shapes = (g: SmoothGraphics, dash: { dash: number; gap: number }) => {
      circle(g, 30, 30, 20)
      fill(g, 0x202020)
      stroke(g, { width: 3, fill: 0xff0000, dash })
      moveTo(g, 5, 60)
      lineTo(g, 40, 70)
      lineTo(g, 75, 55)
      stroke(g, { width: 2, fill: 0x00ff00, join: 'round', dash })
      moveTo(g, 5, 10)
      lineTo(g, 75, 12)
      stroke(g, { width: 1, fill: 0x0000ff, pixelLine: true, dash })
    }
    const pictures = ['field', 'redrawn'].map((how) => {
      const { gpu, view } = start(80)
      const g = smoothGraphics({ batchMode, rotation: 0.1 })
      shapes(g, { dash: 3, gap: 2 })
      draw(view, g, { resolution })
      if (how === 'field') g.dash = { dash: 7, gap: 4 }
      else {
        erase(g)
        shapes(g, { dash: 7, gap: 4 })
      }
      clear(gpu, [0, 0, 0, 1])
      draw(view, g, { resolution })
      return readPixels(gpu)
    })
    return {
      ...compare(pictures[0]!, pictures[1]!),
      lit: coverage(pictures[0]!).sum,
    }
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
