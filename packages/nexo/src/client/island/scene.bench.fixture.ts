/** The scene benchmark's page: a scrolling world, a level prepared, a forest of equal shapes, a field of gradients. */
import * as cable from '../cable/index'
import { clear, texture } from '../cable/index'
import { blur, dropShadow, glow } from '../glass/index'
import { add } from '../line/index'
import {
  arc,
  bezierTo,
  bitmapFont,
  bitmapText,
  circle,
  closePath,
  draw,
  erase,
  fill,
  generateTexture,
  graphics,
  group,
  linearGradient,
  moveTo,
  poly,
  prepare,
  prepareInSteps,
  quadraticTo,
  radialGradient,
  renderer,
  resourcesOf,
  roundRect,
  sprite,
  stroke,
  text,
  type FillStyle,
  type Graphics,
} from './index'
import { DEFAULT_CURVE_TOLERANCE, meshesOf } from './vector/mesh'

const [WIDTH, HEIGHT] = [800, 600]

/** Median and 95th percentile of `times`, in ms. */
function spread(times: number[]) {
  const sorted = [...times].sort((a, b) => a - b)
  const at = (q: number) =>
    sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!
  return { median: at(0.5), p95: at(0.95) }
}

/** The same numbers on every run: a small seeded generator (mulberry32). */
function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A canvas on the page, its GPU and a renderer; `island` keeps cable but sends nothing to the GPU. */
function start(backend: 'cable' | 'island' = 'cable') {
  const controller = new AbortController()
  const life = { signal: controller.signal }
  const canvas = document.createElement('canvas')
  Object.assign(canvas, { width: WIDTH, height: HEIGHT })
  document.body.replaceChildren(canvas)
  const gpu = cable.cable(canvas, life)
  const given =
    backend === 'cable'
      ? cable
      : { ...cable, addQuad: () => {}, addTriangles: () => {}, flush: () => {} }
  const view = renderer(gpu, { ...life, backend: given as typeof cable })
  return { gpu, view, life, end: () => controller.abort() }
}

/**
 * The GPU's own time for the work sent between `begin` and `end`, once a
 * frame, through EXT_disjoint_timer_query_webgl2: the CPU's clock only
 * sees WebGL hand its work over. One query around each draw, clear and
 * blit, summed per frame: one around the whole frame would run from its
 * first command to its last, and a renderer that flushes while its JS
 * still walks the scene would show that JS as GPU time. Uploads alone
 * aren't counted. Read once all are done, before the context ends. Where
 * there is no extension, or the GPU's clock jumped while measuring (a
 * disjoint: another program, a change of power), it says so instead of
 * counting zeros.
 */
function gpuClock(gl: WebGL2RenderingContext) {
  const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2')
  if (timer) gl.getParameter(timer.GPU_DISJOINT_EXT) // a jump before the first frame isn't this run's
  const frames: WebGLQuery[][] = []
  let measuring = false
  if (timer)
    for (const name of [
      'drawArrays',
      'drawElements',
      'drawArraysInstanced',
      'drawElementsInstanced',
      'drawRangeElements',
      'clear',
      'clearBufferfv',
      'clearBufferiv',
      'clearBufferuiv',
      'clearBufferfi',
      'blitFramebuffer',
    ] as const) {
      const own = gl[name] as (...args: unknown[]) => void
      ;(gl as any)[name] = (...args: unknown[]) => {
        if (!measuring) return own.apply(gl, args)
        const query = gl.createQuery()!
        gl.beginQuery(timer.TIME_ELAPSED_EXT, query)
        frames.at(-1)!.push(query)
        try {
          own.apply(gl, args)
        } finally {
          gl.endQuery(timer.TIME_ELAPSED_EXT)
        }
      }
    }
  return {
    begin() {
      frames.push([])
      measuring = true
    },
    end() {
      measuring = false
    },
    /** Each frame's GPU time in ms, or why there is none. */
    async read(): Promise<number[] | string> {
      if (!timer) return 'no EXT_disjoint_timer_query_webgl2 here'
      const last = frames.flat().at(-1)
      if (!last) return 'no draw was sent while measuring'
      for (let frame = 0; ; frame++) {
        if (gl.getQueryParameter(last, gl.QUERY_RESULT_AVAILABLE)) break
        if (frame === 120) return 'the GPU gave no time within 120 frames'
        await new Promise(requestAnimationFrame)
      }
      if (gl.getParameter(timer.GPU_DISJOINT_EXT))
        return "the GPU's clock jumped while measuring (disjoint): run again"
      const ms = frames.map((queries) =>
        queries.reduce<number>(
          (sum, q) => sum + gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6,
          0,
        ),
      )
      for (const q of frames.flat()) gl.deleteQuery(q)
      return ms
    },
  }
}

/** Median and 95th percentile of each frame's GPU ms past the first `warm`, or why there are none. */
const gpuSpread = (ms: number[] | string, warm: number) =>
  typeof ms === 'string' ? ms : spread(ms.slice(warm))

/** A tree: three circles of leaves over a trunk, filled. */
function tree(g: Graphics) {
  poly(g, [-2, 0, 2, 0, 3, 9, -3, 9])
  fill(g, 0x7a4a24)
  circle(g, 0, -6, 6)
  circle(g, -5, -1, 5)
  circle(g, 5, -1, 5)
  fill(g, 0x2f8f3a)
}

;(window as any).sceneBench = {
  /**
   * A 100 × 100 world of 32-pixel tiles from one 256 × 256 atlas, in one
   * group that scrolls every frame, for `frames` animation frames.
   * `culled`: each tile `cullable`. `backend`: as the particle benchmark's.
   */
  async scroll(frames: number, culled: boolean, backend: 'cable' | 'island') {
    const { gpu, view, life, end } = start(backend)
    const atlas = new ImageData(256, 256)
    {
      // 64 frames of 32 × 32, each a colour of its own
      const random = seeded(1)
      const colors = Array.from({ length: 64 }, () =>
        [0, 1, 2].map(() => (random() * 255) | 0),
      )
      for (let y = 0; y < 256; y++)
        for (let x = 0; x < 256; x++) {
          const [r, g, b] = colors[(y >> 5) * 8 + (x >> 5)]!
          atlas.data.set([r!, g!, b!, 255], (y * 256 + x) * 4)
        }
    }
    const sheet = texture(gpu, atlas)
    const world = group()
    const random = seeded(2)
    for (let row = 0; row < 100; row++)
      for (let column = 0; column < 100; column++) {
        const at = (random() * 64) | 0
        const frame = [(at % 8) * 32, (at >> 3) * 32, 32, 32] as const
        const tile = sprite(sheet, {
          frame,
          x: column * 32,
          y: row * 32,
          cullable: culled,
        })
        add(world, tile, life)
      }
    const drawn: number[] = []
    const clock = gpuClock(gpu.gl)
    for (let frame = 0; frame < frames; frame++) {
      await new Promise(requestAnimationFrame)
      world.x = -((frame * 7) % (3200 - WIDTH))
      world.y = -((frame * 5) % (3200 - HEIGHT))
      const start = performance.now()
      clock.begin()
      clear(gpu, [0, 0, 0, 1])
      draw(view, world)
      clock.end()
      drawn.push(performance.now() - start)
    }
    const gpuMs = await clock.read()
    end()
    // the first frames compile and warm up
    return { ...spread(drawn.slice(10)), gpu: gpuSpread(gpuMs, 10) }
  },

  /**
   * A level: 300 texts, 50 graphics with curves (10 of them with a
   * gradient), 20 bitmap texts, and blur, glow and drop shadow on three
   * of its groups, all new on a new renderer. With `prepared`, prepare
   * runs before the first draw. Times in ms.
   */
  level(how: 'none' | 'prepare' | 'steps') {
    const { gpu, view, life, end } = start()
    const random = seeded(3)
    const words =
      'ancient arcade cartridge pixel sprite museum console vector score level boss joystick cabinet chip sound'.split(
        ' ',
      )
    const fontStart = performance.now()
    const font = bitmapFont({
      fontFamily: 'sans-serif',
      characters:
        'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 .:-',
      ...life,
    })
    const fontMs = performance.now() - fontStart
    const level = group()
    const [texts, shapes, bitmaps] = [
      group({ filters: [blur({ strength: 4 })] }),
      group({ filters: [glow({ distance: 8, color: 'gold' })] }),
      group({ filters: [dropShadow({ offset: [3, 3] })] }),
    ]
    for (const g of [texts, shapes, bitmaps]) add(level, g, life)
    for (let i = 0; i < 300; i++) {
      const content = `${i} ${Array.from({ length: 2 + ((random() * 4) | 0) }, () => words[(random() * words.length) | 0]).join(' ')}`
      const node = text(content, {
        fontFamily: 'sans-serif',
        fontSize: 12 + ((random() * 16) | 0),
        fill: `hsl(${(random() * 360) | 0} 70% 70%)`,
        x: random() * (WIDTH - 100),
        y: random() * (HEIGHT - 20),
      })
      add(i < 30 ? texts : level, node, life)
    }
    for (let i = 0; i < 50; i++) {
      const g = graphics({ x: random() * WIDTH, y: random() * HEIGHT })
      moveTo(g, 0, 0)
      bezierTo(g, 20, -40, 60, 40, 80, 0)
      quadraticTo(g, 60, 50, 30, 40)
      arc(g, 15, 30, 15, 0, Math.PI)
      closePath(g)
      fill(
        g,
        i < 10
          ? linearGradient({
              start: [0, 0],
              end: [1, 0],
              colorStops: [
                { offset: 0, color: 'red' },
                { offset: 1, color: 'lime' },
              ],
            })
          : (random() * 0xffffff) | 0,
      )
      circle(g, 40, -10, 6 + random() * 10)
      roundRect(g, -10, 45, 50, 20, 8)
      stroke(g, { width: 3, fill: 'white' })
      add(i < 10 ? shapes : level, g, life)
    }
    for (let i = 0; i < 20; i++) {
      const node = bitmapText(font, `SCORE ${(random() * 99999) | 0}`, {
        fontSize: 16 + ((random() * 24) | 0),
        fill: 'white',
        x: random() * (WIDTH - 150),
        y: random() * (HEIGHT - 40),
      })
      add(i < 5 ? bitmaps : level, node, life)
    }
    let prepareMs = 0
    const steps = { frames: 0, longest: 0 } // prepareInSteps' 8 ms steps, a frame each
    if (how === 'prepare') {
      const before = performance.now()
      prepare(view, level)
      prepareMs = performance.now() - before
    }
    if (how === 'steps') {
      const job = prepareInSteps(view, level)
      while (!job.done) {
        const before = performance.now()
        job.step({ ms: 8 })
        steps.frames++
        steps.longest = Math.max(steps.longest, performance.now() - before)
      }
    }
    const times = [0, 0].map(() => {
      const before = performance.now()
      clear(gpu, [0, 0, 0, 1])
      draw(view, level)
      return performance.now() - before
    })
    end()
    return {
      fontMs,
      prepareMs,
      steps,
      firstDraw: times[0]!,
      secondDraw: times[1]!,
    }
  },

  /**
   * 1000 trees in an 800 × 600 canvas, for `frames` animation frames.
   * `graphics`: each tree a graphics of its own, drawing the same shape;
   * `texture`: one tree drawn once with generateTexture, 1000 sprites of it.
   */
  async forest(frames: number, as: 'graphics' | 'texture') {
    const { gpu, view, life, end } = start()
    const woods = group()
    const makeStart = performance.now()
    let picture = null
    if (as === 'texture') {
      const one = graphics()
      tree(one)
      picture = generateTexture(view, one, life).texture
    }
    const makeMs = performance.now() - makeStart
    for (let i = 0; i < 1000; i++) {
      const [x, y] = [10 + (i % 40) * 20, 12 + Math.floor(i / 40) * 24]
      if (picture) add(woods, sprite(picture, { x: x - 10, y: y - 12 }), life)
      else {
        const g = graphics({ x, y })
        tree(g)
        add(woods, g, life)
      }
    }
    const drawn: number[] = []
    const clock = gpuClock(gpu.gl)
    for (let frame = 0; frame < frames; frame++) {
      await new Promise(requestAnimationFrame)
      const start = performance.now()
      clock.begin()
      clear(gpu, [0, 0, 0, 1])
      draw(view, woods)
      clock.end()
      drawn.push(performance.now() - start)
    }
    const gpuMs = await clock.read()
    end()
    return {
      makeMs,
      firstDraw: drawn[0]!,
      steady: spread(drawn.slice(10)),
      gpu: gpuSpread(gpuMs, 10),
    }
  },

  /** Triangulating alone, no draw: 1000 new trees. */
  triangulate() {
    const trees = Array.from({ length: 1000 }, () => {
      const g = graphics()
      tree(g)
      return g
    })
    const before = performance.now()
    for (const g of trees) meshesOf(g, 1, DEFAULT_CURVE_TOLERANCE)
    return performance.now() - before
  },

  /**
   * 1000 rounded squares in an 800 × 600 canvas, each filled with a
   * gradient, for `frames` animation frames. `animated`: each frame,
   * every square is filled anew with a gradient moved and grown (a radial
   * one's centre moves and its circles grow and shrink; a linear one's
   * line slides and turns), as a game animates a gradient today;
   * otherwise one gradient for all, filled once. Times in ms, and what
   * the renderer holds at the end.
   */
  async gradients(
    frames: number,
    kind: 'linear' | 'radial',
    animated: boolean,
  ) {
    const { gpu, view, life, end } = start()
    const colorStops = [
      { offset: 0, color: 'gold' },
      { offset: 0.5, color: 'crimson' },
      { offset: 1, color: 'midnightblue' },
    ]
    const gradientAt = (time: number): FillStyle => {
      const [x, grow] = [
        0.5 + 0.3 * Math.sin(time),
        1 + 0.5 * Math.sin(time * 1.3),
      ]
      return kind === 'radial'
        ? radialGradient({
            center: [x, 0.5],
            innerRadius: 0.05 * grow,
            outerCenter: [x, 0.5],
            outerRadius: 0.5 * grow,
            colorStops,
          })
        : linearGradient({
            start: [x - 0.5, 0],
            end: [x + 0.5, 0.3 * Math.cos(time)],
            colorStops,
          })
    }
    const square = (g: Graphics, paint: FillStyle) => {
      roundRect(g, -8, -8, 16, 16, 4)
      fill(g, paint)
    }
    const field = group()
    const shapes: Graphics[] = []
    for (let i = 0; i < 1000; i++) {
      const g = graphics({
        x: 10 + (i % 40) * 20,
        y: 12 + Math.floor(i / 40) * 24,
      })
      square(g, gradientAt(0))
      add(field, g, life)
      shapes.push(g)
    }
    const drawn: number[] = []
    const clock = gpuClock(gpu.gl)
    for (let frame = 0; frame < frames; frame++) {
      await new Promise(requestAnimationFrame)
      const start = performance.now()
      clock.begin()
      if (animated)
        for (let i = 0; i < shapes.length; i++) {
          // each square a step apart, so no two in a row look alike
          erase(shapes[i]!)
          square(shapes[i]!, gradientAt(frame * 0.05 + i * 0.01))
        }
      clear(gpu, [0, 0, 0, 1])
      draw(view, field)
      clock.end()
      drawn.push(performance.now() - start)
    }
    const held = resourcesOf(view)
    const gpuMs = await clock.read()
    end()
    return {
      firstDraw: drawn[0]!,
      steady: spread(drawn.slice(10)),
      gpu: gpuSpread(gpuMs, 10),
      held,
    }
  },
}
