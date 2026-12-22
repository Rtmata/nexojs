/** island's graphics drawn with cable, pixels read back (y from the top). */
import * as cable from '../cable/index'
import { clear, texture } from '../cable/index'
import {
  arc,
  bezierTo,
  circle,
  cut,
  draw,
  ellipse,
  erase,
  fill,
  graphics,
  group,
  image,
  linearGradient,
  lineTo,
  localBoundsOf,
  moveTo,
  pattern,
  poly,
  quadraticTo,
  radialGradient,
  rect,
  renderer,
  resourcesOf,
  roundRect,
  sprite,
  stroke,
  svg,
  svgOf,
} from './index'
import { blur } from '../glass/index'
import { add } from '../line/index'
import type { ColorSource } from '../line/nodes'

const life = { signal: new AbortController().signal }

function start(size = 20, antialias = false) {
  const canvas = document.createElement('canvas')
  Object.assign(canvas, { width: size, height: size })
  const gpu = cable.cable(canvas, {
    signal: new AbortController().signal,
    antialias,
  })
  clear(gpu, [0, 0, 0, 1])
  return { gpu, view: renderer(gpu, { ...life, backend: cable }) }
}

function pixel(gl: WebGL2RenderingContext, x: number, y: number, height = 20) {
  const out = new Uint8Array(4)
  gl.readPixels(x, height - 1 - y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out)
  return [...out]
}

const red = [1, 0, 0, 1] as const

/**
 * A 60 × 60 svg file drawn by svg and by the browser, over the same
 * black: how far apart the two pictures are, channel by channel, and
 * what svg reported.
 */
async function asBrowser(file: string) {
  const { gpu, view } = start(60)
  const reported: string[] = []
  const original = window.reportError
  window.reportError = (error) => reported.push((error as Error).message)
  const g = graphics()
  svg(g, file)
  window.reportError = original
  draw(view, g)
  const drawn = cable.readPixels(gpu)
  // the browser's own picture of the file, over the same black
  const image = new Image()
  image.src = URL.createObjectURL(new Blob([file], { type: 'image/svg+xml' }))
  await image.decode()
  const canvas = document.createElement('canvas')
  Object.assign(canvas, { width: 60, height: 60 })
  const ctx = canvas.getContext('2d')!
  ctx.fillRect(0, 0, 60, 60)
  ctx.drawImage(image, 0, 0)
  const browser = ctx.getImageData(0, 0, 60, 60).data
  let [most, sum] = [0, 0]
  for (let i = 0; i < drawn.length; i++) {
    const apart = Math.abs(drawn[i]! - browser[i]!)
    most = Math.max(most, apart)
    sum += apart
  }
  return { most, mean: sum / drawn.length, reported }
}

/** The surface raw GL lines and island's pixel lines are drawn on, in pixels. */
const [LINES_WIDTH, LINES_HEIGHT] = [400, 300]

/**
 * Segments (x0, y0, x1, y1, in pixels from the top left) drawn as raw GL
 * LINES, white over black, on a smooth surface: its pixels as readPixels
 * gives them, rows from the bottom.
 */
function glLines(segments: readonly number[]): Uint8Array {
  const raw = document.createElement('canvas')
  Object.assign(raw, { width: LINES_WIDTH, height: LINES_HEIGHT })
  const gl = raw.getContext('webgl2', { antialias: true })!
  const shader = (type: number, source: string) => {
    const made = gl.createShader(type)!
    gl.shaderSource(made, source)
    gl.compileShader(made)
    return made
  }
  const program = gl.createProgram()!
  gl.attachShader(
    program,
    shader(
      gl.VERTEX_SHADER,
      `#version 300 es
in vec2 p; uniform vec2 size;
void main() { gl_Position = vec4(p / size * vec2(2, -2) + vec2(-1, 1), 0, 1); }`,
    ),
  )
  gl.attachShader(
    program,
    shader(
      gl.FRAGMENT_SHADER,
      `#version 300 es
precision mediump float; out vec4 color;
void main() { color = vec4(1); }`,
    ),
  )
  gl.linkProgram(program)
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(segments), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.bindAttribLocation(program, 0, 'p')
  gl.vertexAttribPointer(
    gl.getAttribLocation(program, 'p'),
    2,
    gl.FLOAT,
    false,
    0,
    0,
  )
  gl.uniform2f(
    gl.getUniformLocation(program, 'size'),
    LINES_WIDTH,
    LINES_HEIGHT,
  )
  gl.clearColor(0, 0, 0, 1)
  gl.clear(gl.COLOR_BUFFER_BIT)
  gl.drawArrays(gl.LINES, 0, segments.length / 2)
  const lines = new Uint8Array(LINES_WIDTH * LINES_HEIGHT * 4)
  gl.readPixels(
    0,
    0,
    LINES_WIDTH,
    LINES_HEIGHT,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    lines,
  )
  return lines
}

/**
 * Pixi's pixel-line grid (11 + 11 lines, 10 apart) at `scale`, its
 * corner at (ox, oy), drawn as a smooth surface draws it with raw GL
 * lines (what Pixi's pixel lines are) and with island's pixel line: how
 * many pixels differ, and by how much at most.
 */
function pixelLineAgainstGl(scale: number, ox: number, oy: number) {
  const [width, height] = [LINES_WIDTH, LINES_HEIGHT]
  const ends: number[] = []
  for (let i = 0; i < 11; i++)
    ends.push(i * 10, 0, i * 10, 100, 0, i * 10, 100, i * 10)
  const lines = glLines(ends.map((v, i) => (i % 2 ? oy : ox) + v * scale))
  // island: the same grid as one pixel line, the node placed and grown
  const canvas = document.createElement('canvas')
  Object.assign(canvas, { width, height })
  const gpu = cable.cable(canvas, { signal: life.signal, antialias: true })
  clear(gpu, [0, 0, 0, 1])
  const view = renderer(gpu, { ...life, backend: cable })
  const g = graphics({ x: ox, y: oy, scaleX: scale, scaleY: scale })
  for (let i = 0; i < ends.length; i += 4) {
    moveTo(g, ends[i]!, ends[i + 1]!)
    lineTo(g, ends[i + 2]!, ends[i + 3]!)
  }
  stroke(g, { width: 1, fill: [1, 1, 1, 1], pixelLine: true })
  draw(view, g)
  const drawn = new Uint8Array(width * height * 4)
  gpu.gl.readPixels(
    0,
    0,
    width,
    height,
    gpu.gl.RGBA,
    gpu.gl.UNSIGNED_BYTE,
    drawn,
  )
  let [differ, most, lit] = [0, 0, 0]
  for (let i = 0; i < drawn.length; i += 4) {
    if (lines[i]! > 0) lit++
    const apart = Math.abs(drawn[i]! - lines[i]!)
    if (apart > 0) differ++
    most = Math.max(most, apart)
  }
  return { differ, most, lit }
}

;(window as any).graphicsTest = {
  /**
   * Whether this GL's smooth lines light the row under a 64-pixel tile's
   * edge. Mesa's software renderer (llvmpipe), which draws in such tiles,
   * leaves it dark: lines 64.3, 128.3, 192.3 and 256.3 pixels from the
   * bottom light none of the row under them, where lines 32.3, 96.3,
   * 160.3 and 224.3 light a quarter of it, as a GPU lights all eight
   * (measured). There its lines are no oracle for a pixel line.
   */
  glLinesLightTileEdges() {
    // 235.7 from the top is 64.3 from the bottom: its edge reaches 0.2 into row 63
    const lines = glLines([20, 235.7, 270, 235.7])
    return lines[(63 * LINES_WIDTH + 100) * 4]! > 0
  },
  /**
   * Pixi's pixel-line grid at scales its example sweeps, on and off
   * whole pixels, every line inside the surface (a GL line whose centre
   * is outside is clipped away whole).
   */
  pixelLineAsGlLines() {
    const cases = [
      [1, 150, 100],
      [1.37, 150.3, 100.7],
      [2.5, 20, 10],
      [2.5, 20.3, 10.7],
      [2.9, 10.5, 5.5],
    ] as const
    return cases.map(([scale, ox, oy]) => ({
      scale,
      ox,
      oy,
      ...pixelLineAgainstGl(scale, ox, oy),
    }))
  },
  filledRect() {
    const { gpu, view } = start()
    const stage = group()
    const g = graphics()
    rect(g, 5, 5, 10, 10)
    fill(g, 'red') // a CSS colour: the same as [1, 0, 0, 1]
    add(stage, g, life)
    draw(view, stage)
    return { inside: pixel(gpu.gl, 10, 10), outside: pixel(gpu.gl, 2, 2) }
  },
  donut() {
    const { gpu, view } = start()
    const stage = group()
    const g = graphics()
    circle(g, 10, 10, 9)
    fill(g, red)
    circle(g, 10, 10, 4)
    cut(g)
    add(stage, g, life)
    draw(view, stage)
    return { hole: pixel(gpu.gl, 10, 10), ring: pixel(gpu.gl, 16, 10) }
  },
  strokeLine() {
    const { gpu, view } = start()
    const stage = group()
    const g = graphics()
    moveTo(g, 2, 10)
    lineTo(g, 18, 10)
    stroke(g, { width: 4, fill: [1, 1, 1, 1] })
    add(stage, g, life)
    draw(view, stage)
    return { line: pixel(gpu.gl, 10, 10), off: pixel(gpu.gl, 10, 3) }
  },
  /** A red sprite under a blue shape with a higher zIndex: blue on top, one draw call for both. */
  sharedBatch() {
    const { gpu, view } = start()
    let calls = 0
    const original = gpu.gl.drawElements.bind(gpu.gl)
    gpu.gl.drawElements = (...args) => (calls++, original(...args))
    const stage = group()
    const redTexture = texture(
      gpu,
      new ImageData(new Uint8ClampedArray([255, 0, 0, 255]), 1, 1),
    )
    add(stage, sprite(redTexture, { width: 20, height: 20 }), life)
    const g = graphics({ zIndex: 1 })
    rect(g, 0, 0, 20, 20)
    fill(g, 0x0000ff)
    add(stage, g, life)
    draw(view, stage)
    return { top: pixel(gpu.gl, 10, 10), calls }
  },
  /** Two rectangles filled red to blue by two equal gradients (their colours written two ways), drawn as two roots and again: painted once. */
  linearFill() {
    const { gpu } = start()
    let paintings = 0
    const backend = {
      ...cable,
      texture: (...args: Parameters<typeof cable.texture>) => (
        paintings++,
        cable.texture(...args)
      ),
    }
    const view = renderer(gpu, { ...life, backend })
    const across = (red: ColorSource, blue: ColorSource) =>
      linearGradient({
        start: [0, 0],
        end: [1, 0],
        colorStops: [
          { offset: 0, color: red },
          { offset: 1, color: blue },
        ],
      })
    const [a, b] = [graphics(), graphics()]
    rect(a, 0, 0, 20, 10)
    fill(a, across([1, 0, 0], 0x0000ff))
    rect(b, 0, 10, 20, 10)
    fill(b, across('red', '#00f')) // another object, the same colours written otherwise
    draw(view, a)
    draw(view, b)
    draw(view, a)
    const at = (x: number, y: number) => pixel(gpu.gl, x, y)
    return {
      paintings,
      left: at(0, 5),
      middle: at(10, 15),
      right: at(19, 15),
    }
  },
  /** A white centre fading to black at the outer circle, over a whole square. */
  /**
   * Shapes written by `svgOf` and read back by `svg`, placed at the
   * viewBox's corner: holes, curves, arcs, see-through colour, strokes
   * with joins and caps, a local gradient under a matrix and a global
   * radial one, each drawn on a 60 × 60 canvas. How many channels differ
   * by more than 8, and the most.
   */
  svgRoundTrip() {
    const shapes = (arcs: boolean) => {
      const g = graphics()
      rect(g, 4, 4, 30, 24)
      fill(
        g,
        linearGradient({
          start: [0, 0],
          end: [1, 0],
          matrix: [0.5, 0.5, -0.5, 0.5, 0.25, 0.1],
          colorStops: [
            { offset: 0, color: [1, 0, 0, 1] },
            { offset: 1, color: [0, 0, 1, 0.6] },
          ],
          wrapMode: 'repeat',
        }),
      )
      rect(g, 10, 10, 8, 8)
      cut(g)
      if (arcs) circle(g, 44, 16, 11)
      else poly(g, [33, 5, 55, 5, 55, 27, 33, 27])
      fill(
        g,
        radialGradient({
          center: [40, 12],
          innerRadius: 2,
          outerCenter: [44, 16],
          outerRadius: 11,
          textureSpace: 'global',
          colorStops: [
            { offset: 0, color: [1, 1, 0, 1] },
            { offset: 1, color: [0, 0.5, 0, 1] },
          ],
        }),
      )
      moveTo(g, 6, 50)
      quadraticTo(g, 20, 30, 30, 50)
      bezierTo(g, 34, 56, 44, 40, 54, 52)
      stroke(g, { width: 4, fill: [1, 1, 1, 0.7], join: 'round', cap: 'round' })
      moveTo(g, 6, 36)
      lineTo(g, 26, 36)
      lineTo(g, 12, 44)
      stroke(g, { width: 3, fill: 0x00ffff, miterLimit: 3 })
      if (arcs) ellipse(g, 46, 44, 8, 4)
      else poly(g, [38, 40, 54, 40, 54, 48, 38, 48])
      fill(g, [1, 0, 1, 0.5])
      return g
    }
    const picture = (node: ReturnType<typeof graphics>) => {
      const { gpu, view } = start(60)
      draw(view, node)
      const out = new Uint8Array(60 * 60 * 4)
      gpu.gl.readPixels(0, 0, 60, 60, gpu.gl.RGBA, gpu.gl.UNSIGNED_BYTE, out)
      return out
    }
    const compare = (arcs: boolean) => {
      const g = shapes(arcs)
      const back = graphics()
      svg(back, svgOf(g, { precision: 4 }))
      const { x, y } = localBoundsOf(g)
      Object.assign(back, { x, y })
      const [a, b] = [picture(g), picture(back)]
      let apart = 0
      for (let i = 0; i < a.length; i++)
        if (Math.abs(a[i]! - b[i]!) > 8) apart++
      const lit = [...a].filter((v, i) => i % 4 !== 3 && v > 0).length
      return { apart, lit }
    }
    return { straight: compare(false), arcs: compare(true) }
  },
  /**
   * A 2 × 2 texture (red, green, blue, white) drawn by `image` at
   * (2, 3), 12 × 8 and tinted, and by a sprite with the same place and
   * tint: every pixel of the two canvases.
   */
  imageAsSprite() {
    const pixels = new Uint8ClampedArray([
      255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255,
    ])
    const picture = (how: 'image' | 'sprite') => {
      const { gpu, view } = start()
      const tex = texture(gpu, new ImageData(pixels, 2, 2), {
        scaleMode: 'nearest',
      })
      const place = { x: 2, y: 3, width: 12, height: 8 }
      if (how === 'sprite') {
        draw(view, sprite(tex, { ...place, tint: 0xffcc88 }))
      } else {
        const g = graphics()
        image(g, tex, { ...place, tint: 0xffcc88 })
        draw(view, g)
      }
      const out = new Uint8Array(20 * 20 * 4)
      gpu.gl.readPixels(0, 0, 20, 20, gpu.gl.RGBA, gpu.gl.UNSIGNED_BYTE, out)
      return [...out]
    }
    const [a, b] = [picture('image'), picture('sprite')]
    return {
      differ: a.filter((v, i) => v !== b[i]).length,
      corner: a.slice((16 * 20 + 2) * 4, (16 * 20 + 2) * 4 + 4),
    }
  },
  /**
   * A gradient from pink at 0.32 to the same pink at 0, top to bottom,
   * over black: the red down the middle column.
   */
  fadeToClear() {
    const { gpu, view } = start()
    const g = graphics()
    rect(g, 0, 0, 20, 20)
    fill(
      g,
      linearGradient({
        start: [0, 0],
        end: [0, 1],
        colorStops: [
          { offset: 0, color: 'rgba(255, 94, 168, 0.32)' },
          { offset: 1, color: 'rgba(255, 94, 168, 0)' },
        ],
      }),
    )
    draw(view, g)
    return [2, 10, 18].map((y) => pixel(gpu.gl, 10, y)[0]!)
  },
  radialFill() {
    const { gpu, view } = start()
    const g = graphics()
    rect(g, 0, 0, 20, 20)
    fill(
      g,
      radialGradient({
        center: [0.5, 0.5],
        innerRadius: 0,
        outerCenter: [0.5, 0.5],
        outerRadius: 0.5,
        colorStops: [
          { offset: 0, color: [1, 1, 1] },
          { offset: 1, color: [0, 0, 0] },
        ],
      }),
    )
    draw(view, g)
    return { centre: pixel(gpu.gl, 10, 10)[0], corner: pixel(gpu.gl, 0, 0)[0] }
  },
  /**
   * A 2 × 1 red-then-blue texture that repeats across only: as a pattern
   * over a 6 × 4 rectangle, as a global texture fill twice its size, and
   * as a local one stretched over an 8 × 2 rectangle.
   */
  patternFill() {
    const { gpu, view } = start()
    const pixels = new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255])
    const stripes = texture(gpu, new ImageData(pixels, 2, 1), {
      scaleMode: 'nearest',
      wrapS: 'repeat',
    })
    const tiled = graphics()
    rect(tiled, 0, 0, 6, 4)
    fill(tiled, pattern(stripes, { repetition: 'repeat-x' }))
    const placed = graphics()
    rect(placed, 0, 10, 8, 2)
    fill(placed, {
      texture: stripes,
      matrix: [2, 0, 0, 2, 0, 10],
      textureSpace: 'global',
    })
    const stretched = graphics()
    rect(stretched, 0, 14, 8, 2)
    fill(stretched, { texture: stripes })
    draw(view, tiled)
    draw(view, placed)
    draw(view, stretched)
    const reds = (y: number, n: number) =>
      Array.from({ length: n }, (_, x) => pixel(gpu.gl, x, y)[0])
    return {
      wraps: [stripes.wrapS, stripes.wrapT],
      tiled: reds(2, 6),
      placed: reds(11, 8),
      stretched: reds(15, 8),
    }
  },
  /** An SVG file: a gradient from its defs, a group's fill, a path with a hole, opacity, a line; text reported. */
  svgFile() {
    const { gpu, view } = start()
    const reported: string[] = []
    const original = window.reportError
    window.reportError = (error) => reported.push((error as Error).message)
    const g = graphics()
    svg(
      g,
      `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20">
        <defs>
          <linearGradient id="fade">
            <stop offset="0" stop-color="red"/>
            <stop offset="100%" style="stop-color: blue"/>
          </linearGradient>
        </defs>
        <rect width="20" height="5" fill="url(#fade)"/>
        <g fill="lime"><path d="M0 6h10v10h-10z M3 9h4v4h-4z"/></g>
        <circle cx="15" cy="11" r="3" fill="#ffffff" fill-opacity="0.5"/>
        <line x1="0" y1="18" x2="20" y2="18" stroke="yellow" stroke-width="2"/>
        <text x="0" y="0">hi</text>
      </svg>`,
    )
    window.reportError = original
    draw(view, g)
    const at = (x: number, y: number) => pixel(gpu.gl, x, y)
    return {
      left: at(0, 2),
      right: at(19, 2),
      ring: at(1, 11),
      hole: at(5, 11),
      circle: at(15, 11),
      line: at(10, 18),
      reported,
    }
  },
  /**
   * A gradient over its shape's box (objectBoundingBox) on a path of two
   * squares apart, stroked above and filled below: it spans the whole
   * path, from the left square's left to the right one's right, as a
   * browser paints it, not each square on its own.
   */
  svgBoxGradient() {
    const { gpu, view } = start()
    const g = graphics()
    svg(
      g,
      `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20">
        <defs>
          <linearGradient id="fade">
            <stop offset="0" stop-color="red"/>
            <stop offset="1" stop-color="blue"/>
          </linearGradient>
        </defs>
        <path d="M1 1h4v4h-4z M15 1h4v4h-4z" fill="none" stroke="url(#fade)" stroke-width="2"/>
        <path d="M0 10h4v4h-4z M16 10h4v4h-4z" fill="url(#fade)"/>
      </svg>`,
    )
    draw(view, g)
    const at = (x: number, y: number) => pixel(gpu.gl, x, y)
    // how each is placed: a diagonal over two bars 20 × 10 apart, a radial on a circle's stroke, and one on an oval's
    const reported: string[] = []
    const original = window.reportError
    window.reportError = (error) => reported.push((error as Error).message)
    const placed = graphics()
    svg(
      placed,
      `<svg xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="diagonal" x2="1" y2="1">
            <stop offset="0" stop-color="red"/>
          </linearGradient>
          <radialGradient id="glow">
            <stop offset="0" stop-color="red"/>
          </radialGradient>
        </defs>
        <path d="M0 0h4v10h-4z M16 0h4v10h-4z" fill="url(#diagonal)"/>
        <circle cx="5" cy="5" r="5" fill="none" stroke="url(#glow)"/>
        <ellipse cx="10" cy="5" rx="10" ry="5" fill="none" stroke="url(#glow)"/>
      </svg>`,
    )
    window.reportError = original
    const paints = placed.drawn.map(({ paint }) => paint)
    return {
      paints,
      reported,
      strokeLeft: at(5, 3),
      strokeRight: at(15, 3),
      fillLeft: at(1, 12),
      fillRight: at(18, 12),
    }
  },
  /**
   * A linear gradient whose line has no length, over the box and in the
   * file's units: painted with its last stop's colour, as SVG says.
   */
  svgZeroLengthGradient() {
    const { gpu, view } = start()
    const g = graphics()
    svg(
      g,
      `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20">
        <defs>
          <linearGradient id="dot" x2="0">
            <stop offset="0" stop-color="red"/>
            <stop offset="1" stop-color="blue" stop-opacity="0.5"/>
          </linearGradient>
          <linearGradient id="spot" gradientUnits="userSpaceOnUse" x1="3" y1="3" x2="3" y2="3">
            <stop offset="0" stop-color="red"/>
            <stop offset="1" stop-color="lime"/>
          </linearGradient>
        </defs>
        <rect width="20" height="10" fill="url(#dot)"/>
        <rect y="10" width="20" height="10" fill="url(#spot)"/>
      </svg>`,
    )
    draw(view, g)
    const at = (x: number, y: number) => pixel(gpu.gl, x, y)
    return {
      drawn: g.drawn.map(({ color, paint }) => ({ color: [...color], paint })),
      box: at(10, 5),
      file: at(10, 15),
    }
  },
  /**
   * Gradients SVG places with a matrix, drawn by svg and by the browser
   * from the same file on 60 × 60: a radial one over a box three times as
   * wide as high (an ellipse), a linear one turned by its
   * gradientTransform, and a radial one in the file's units stretched by
   * its own. How far apart the two pictures are, channel by channel.
   */
  async svgGradientsAsBrowser() {
    const file = `<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60">
      <defs>
        <radialGradient id="oval">
          <stop offset="0" stop-color="red"/>
          <stop offset="1" stop-color="blue"/>
        </radialGradient>
        <linearGradient id="turned" gradientTransform="rotate(45 0.5 0.5)">
          <stop offset="0" stop-color="yellow"/>
          <stop offset="1" stop-color="teal"/>
        </linearGradient>
        <radialGradient id="wide" gradientUnits="userSpaceOnUse" cx="30" cy="50" r="8" gradientTransform="translate(30 50) scale(3 1) translate(-30 -50)">
          <stop offset="0" stop-color="white"/>
          <stop offset="1" stop-color="purple"/>
        </radialGradient>
      </defs>
      <rect width="60" height="20" fill="url(#oval)"/>
      <rect y="20" width="60" height="20" fill="url(#turned)"/>
      <rect y="40" width="60" height="20" fill="url(#wide)"/>
    </svg>`
    return asBrowser(file)
  },
  /**
   * Paths whose fill-rule decides what is inside, drawn by svg and by the
   * browser on 60 × 60, each file alone: a hole that winds the way its
   * outline does under nonzero; two squares that overlap, see-through,
   * under nonzero and under evenodd; one outline that crosses itself
   * under evenodd; two squares that cross with a hole apart from both.
   * How far apart each pair of pictures is, and what svg
   * reported.
   */
  async svgFillRulesAsBrowser() {
    const file = (rule: string, d: string) =>
      `<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60"><path d="${d}" fill="#e8455a" fill-opacity="0.6" fill-rule="${rule}"/></svg>`
    const overlap = 'M5 10H35V40H5Z M25 20H55V50H25Z'
    return Promise.all(
      [
        file('nonzero', 'M5 5H55V55H5Z M20 20H40V40H20Z'),
        file('nonzero', overlap),
        file('evenodd', overlap),
        file('evenodd', 'M10 30H40V50H25V10H50V40H10Z'),
        // two squares that cross, and a hole the other way round inside the first, apart from both
        file('nonzero', 'M0 0H40V40H0Z M20 20H60V60H20Z M4 4V12H12V4Z'),
      ].map(asBrowser),
    )
  },
  /**
   * Gradients that say part of what they are through `href`, and a radial
   * one of radius 0, drawn by svg and by the browser from the same file
   * on 60 × 60: how far apart the two pictures are, channel by channel.
   * A linear one takes its units, line, transform and spread from the one
   * it names; a radial one takes its units, transform and circles from
   * another radial one, its stops from a third; a radial one that names a
   * linear one takes its units; a radius of 0 paints the last stop's
   * colour.
   */
  async svgGradientsInherited() {
    const file = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="60" height="60">
      <defs>
        <linearGradient id="stops">
          <stop offset="0" stop-color="yellow"/>
          <stop offset="1" stop-color="teal"/>
        </linearGradient>
        <linearGradient id="line" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="20" y2="0" spreadMethod="reflect" gradientTransform="rotate(30 30 7)" href="#stops"/>
        <linearGradient id="lineAgain" xlink:href="#line"/>
        <radialGradient id="circles" gradientUnits="userSpaceOnUse" cx="30" cy="22" r="8" fx="26" gradientTransform="translate(30 22) scale(3 1) translate(-30 -22)" href="#stops"/>
        <radialGradient id="glow" href="#circles"/>
        <linearGradient id="units" gradientUnits="userSpaceOnUse"/>
        <radialGradient id="unitsOnly" href="#units" cx="30" cy="37" r="10">
          <stop offset="0" stop-color="white"/>
          <stop offset="1" stop-color="purple"/>
        </radialGradient>
        <radialGradient id="none" r="0">
          <stop offset="0" stop-color="white"/>
          <stop offset="1" stop-color="red"/>
        </radialGradient>
      </defs>
      <rect width="60" height="15" fill="url(#lineAgain)"/>
      <rect y="15" width="60" height="15" fill="url(#glow)"/>
      <rect x="20" y="30" width="20" height="15" fill="url(#unitsOnly)"/>
      <rect y="45" width="60" height="15" fill="url(#none)"/>
    </svg>`
    return asBrowser(file)
  },
  /**
   * Radial gradients drawn by svg and by the browser from the same file
   * on 60 × 60, past a circle holding the other: a cone (the focal
   * point outside the circle), a focal circle larger than the circle,
   * one that repeats and one that reflects, and a focal circle equal to
   * the circle (one colour, which every browser paints).
   */
  async svgConesAsBrowser() {
    const file = `<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60">
      <defs>
        <radialGradient id="cone" fx="1.3" fr="0.1" r="0.3">
          <stop offset="0" stop-color="red"/>
          <stop offset="1" stop-color="blue"/>
        </radialGradient>
        <radialGradient id="larger" fx="0.6" fr="0.5" r="0.2">
          <stop offset="0" stop-color="yellow"/>
          <stop offset="1" stop-color="teal"/>
        </radialGradient>
        <radialGradient id="repeats" r="0.2" spreadMethod="repeat">
          <stop offset="0" stop-color="white"/>
          <stop offset="1" stop-color="purple"/>
        </radialGradient>
        <radialGradient id="reflects" r="0.2" fx="0.4" spreadMethod="reflect">
          <stop offset="0" stop-color="white"/>
          <stop offset="1" stop-color="purple"/>
        </radialGradient>
        <radialGradient id="equal" fr="0.5">
          <stop offset="0" stop-color="lime"/>
          <stop offset="1" stop-color="lime"/>
        </radialGradient>
      </defs>
      <rect width="60" height="12" fill="url(#cone)"/>
      <rect y="12" width="60" height="12" fill="url(#larger)"/>
      <rect y="24" width="60" height="12" fill="url(#repeats)"/>
      <rect y="36" width="60" height="12" fill="url(#reflects)"/>
      <rect y="48" width="60" height="12" fill="url(#equal)"/>
    </svg>`
    return asBrowser(file)
  },
  /**
   * A focal circle equal to the circle, with each spread, over a 20 × 20
   * rect: the colour inside the circle and outside it, and what svg
   * reported.
   */
  svgEqualCircles() {
    const { gpu, view } = start()
    const reported: string[] = []
    const original = window.reportError
    window.reportError = (error) => reported.push((error as Error).message)
    const drawn = []
    for (const spread of ['pad', 'repeat', 'reflect']) {
      const g = graphics()
      svg(
        g,
        `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20">
          <defs>
            <radialGradient id="equal" fr="0.3" r="0.3" spreadMethod="${spread}">
              <stop offset="0" stop-color="lime"/>
              <stop offset="0.5" stop-color="red"/>
              <stop offset="1" stop-color="blue"/>
            </radialGradient>
          </defs>
          <rect width="20" height="20" fill="url(#equal)"/>
        </svg>`,
      )
      draw(view, g)
      drawn.push({
        inside: pixel(gpu.gl, 10, 10),
        outside: pixel(gpu.gl, 19, 19),
      })
    }
    window.reportError = original
    return { drawn, reported }
  },
  /**
   * A focal circle equal to the circle that repeats and one that
   * reflects, drawn by svg and by the browser from the same file on
   * 60 × 60: how far apart the two pictures are, channel by channel.
   * Their stops start past 0, end before 1 and one is half see-through,
   * so the average is taken as a browser takes it: by the length each
   * colour runs, the ends' colours held to 0 and 1, alpha not multiplied in.
   */
  async svgEqualCirclesAsBrowser() {
    const stops = `<stop offset="0.2" stop-color="lime"/>
          <stop offset="0.5" stop-color="red" stop-opacity="0.5"/>
          <stop offset="0.7" stop-color="blue"/>`
    const file = `<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60">
      <defs>
        <radialGradient id="repeats" fr="0.3" r="0.3" spreadMethod="repeat">${stops}</radialGradient>
        <radialGradient id="reflects" fx="0.4" cx="0.4" fr="0.2" r="0.2" spreadMethod="reflect">${stops}</radialGradient>
      </defs>
      <rect width="60" height="30" fill="url(#repeats)"/>
      <rect y="30" width="60" height="30" fill="url(#reflects)"/>
    </svg>`
    return asBrowser(file)
  },
  /** A gradient with no stops paints nothing, as SVG says: fill and stroke, unreported. */
  svgNoStops() {
    const { gpu, view } = start()
    const reported: string[] = []
    const original = window.reportError
    window.reportError = (error) => reported.push((error as Error).message)
    const g = graphics()
    svg(
      g,
      `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20">
        <defs>
          <linearGradient id="empty"/>
          <radialGradient id="hollow" gradientUnits="userSpaceOnUse"></radialGradient>
        </defs>
        <rect width="20" height="10" fill="url(#empty)"/>
        <rect y="10" width="20" height="10" fill="url(#hollow)" stroke="url(#empty)"/>
      </svg>`,
    )
    window.reportError = original
    draw(view, g)
    const at = (x: number, y: number) => pixel(gpu.gl, x, y)
    return {
      drawn: g.drawn.length,
      top: at(10, 5),
      bottom: at(10, 15),
      reported,
    }
  },
  /**
   * Strokes' ends, corners and miter limit as the file sets them, from
   * a group too: a square end reaches past the line; SVG's own when
   * unset (butt, miter, 4); a join stroke can't draw reported.
   */
  svgStrokeEnds() {
    const { gpu, view } = start()
    const reported: string[] = []
    const original = window.reportError
    window.reportError = (error) => reported.push((error as Error).message)
    const g = graphics()
    svg(
      g,
      `<svg xmlns="http://www.w3.org/2000/svg">
        <g stroke-linecap="square" stroke-linejoin="round" stroke-miterlimit="2">
          <line x1="4" y1="10" x2="16" y2="10" stroke="red" stroke-width="4"/>
        </g>
        <polyline points="0 0 4 0 4 4" fill="none" stroke="red"/>
        <polyline points="0 0 4 0 4 4" fill="none" stroke="red" stroke-linejoin="arcs"/>
      </svg>`,
    )
    window.reportError = original
    draw(view, g)
    const styles = g.drawn.flatMap((d) =>
      d.kind === 'stroke' ? [d.style] : [],
    )
    return {
      styles,
      squareEnd: pixel(gpu.gl, 3, 10),
      past: pixel(gpu.gl, 1, 10),
      reported,
    }
  },
  /**
   * viewBoxes fitted as a browser fits them: stretched to twice, and
   * centred in a wider viewport; an even-odd path with a hole that winds
   * as its outline, and a rect whose corners differ, reported; a circle
   * past its file's edge reported once (a stroke on the edge, half
   * outside, too: one report for the file).
   */
  svgViewBox() {
    const { gpu, view } = start()
    const reported: string[] = []
    const original = window.reportError
    window.reportError = (error) => reported.push((error as Error).message)
    const [twice, centred, plain] = [graphics(), graphics(), graphics()]
    svg(
      twice,
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" width="20" height="20">
        <rect x="5" width="5" height="5" fill="red"/>
      </svg>`,
    )
    svg(
      centred,
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="10 0 10 10" width="20" height="10">
        <rect x="10" y="0" width="10" height="10" fill="blue"/>
      </svg>`,
    )
    svg(
      plain,
      `<svg xmlns="http://www.w3.org/2000/svg">
        <path fill="lime" fill-rule="evenodd" d="M0 0h4v4h-4z M1 1h2v2h-2z"/>
        <rect x="0" y="0" width="4" height="4" rx="1" ry="2" fill="none"/>
      </svg>`,
    )
    svg(
      graphics(),
      `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="8">
        <rect width="10" height="8" fill="none" stroke="red" stroke-width="2"/>
        <circle cx="9" cy="4" r="3"/>
      </svg>`,
    )
    window.reportError = original
    draw(view, centred)
    draw(view, twice)
    const at = (x: number, y: number) => pixel(gpu.gl, x, y)
    return {
      red: at(15, 5), // the rect at 5 in its viewBox, twice: 10 to 20
      blue: at(7, 5), // a 10-wide viewBox in a 20-wide viewport: 5 to 15
      beside: at(3, 5),
      reported,
    }
  },
  /**
   * Transforms, composed down the tree and with the viewBox (twice): a
   * group's move around a rect's scale, a slant, an ellipse turned on
   * end, gradients in the file's units and over the box moved, slanted
   * and turned with their shapes; one that isn't a transform list
   * reported and drawn without it.
   */
  svgTransforms() {
    const { gpu, view } = start()
    const reported: string[] = []
    const original = window.reportError
    window.reportError = (error) => reported.push((error as Error).message)
    const g = graphics()
    svg(
      g,
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" width="20" height="20">
        <defs>
          <linearGradient id="across" gradientUnits="userSpaceOnUse" x1="-6" x2="-4">
            <stop offset="0" stop-color="red"/>
            <stop offset="1" stop-color="blue"/>
          </linearGradient>
          <radialGradient id="glow" gradientUnits="userSpaceOnUse" r="1">
            <stop offset="0" stop-color="red"/>
          </radialGradient>
          <linearGradient id="box">
            <stop offset="0" stop-color="red"/>
          </linearGradient>
        </defs>
        <rect transform="translate(6 8)" x="-6" width="2" height="2" fill="url(#across)"/>
        <rect transform="skewX(10)" x="7" y="8" width="1" height="1" fill="url(#glow)"/>
        <rect transform="rotate(10 8 8)" x="8" y="6" width="1" height="1" fill="url(#box)"/>
        <g transform="translate(5 0)">
          <rect transform="scale(0.5)" width="10" height="10" fill="red"/>
        </g>
        <rect transform="skewX(45)" x="-4" y="5" width="2" height="4" fill="blue"/>
        <ellipse transform="rotate(90 2.5 2.5)" cx="2.5" cy="2.5" rx="2.4" ry="0.6" fill="lime"/>
        <rect transform="rotate(45deg)" x="9" y="9" width="1" height="1" fill="white"/>
      </svg>`,
    )
    window.reportError = original
    draw(view, g)
    const at = (x: number, y: number) => pixel(gpu.gl, x, y)
    return {
      moved: at(15, 5), // the rect, halved to 5 then moved to 5 in the viewBox: 10 to 20
      notMoved: at(9, 1), // 4.75 across: left of the moved rect, right of the ellipse
      slanted: at(9, 14), // 7.25 down, the slant runs from 3.25 to 5.25: 6.5 to 10.5
      unslanted: at(2, 14),
      upright: at(5, 1), // the ellipse on end: 0.1 to 4.9 down at 2.5 across
      across: at(1, 5),
      unturned: at(19, 19), // the rect whose transform isn't read, where it says
      gradientStart: at(0, 18), // the gradient moved with its rect: red at its left, blue at its right
      gradientEnd: at(3, 18),
      reported,
    }
  },
  /**
   * Paths with no commands (`d=""`), first in a file and after a stroked
   * rect: each file drawn (or what it threw), and pixels of the shapes
   * around them.
   */
  svgEmptyPaths() {
    const drawn = (file: string) => {
      const { gpu, view } = start()
      const g = graphics()
      try {
        svg(g, file)
      } catch (error) {
        return (error as Error).message
      }
      draw(view, g)
      return [pixel(gpu.gl, 5, 5), pixel(gpu.gl, 15, 15)]
    }
    const open =
      '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20">'
    return {
      first: drawn(
        `${open}<path d="" fill="lime"/><rect width="10" height="10" fill="red"/><rect x="10" y="10" width="10" height="10" fill="white"/></svg>`,
      ),
      afterStroke: drawn(
        `${open}<rect width="10" height="10" fill="red" stroke="blue" stroke-width="0.5"/><path d="" fill="lime"/><rect x="10" y="10" width="10" height="10" fill="white"/></svg>`,
      ),
    }
  },
  /**
   * Lengths and opacities written in ways svg doesn't read as numbers: a
   * rect of 100%, a stroke-width of inherit, an opacity of 50% (a
   * fraction, as CSS reads it). What is reported, and the pixels.
   */
  svgUnreadNumbers() {
    const { gpu, view } = start()
    const reported: string[] = []
    const original = window.reportError
    window.reportError = (error) => reported.push((error as Error).message)
    const g = graphics()
    svg(
      g,
      `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20">
        <rect width="100%" height="100%" fill="red"/>
        <rect x="10" width="10" height="10" fill="white" opacity="50%"/>
        <rect x="2" y="12" width="6" height="6" fill="lime" stroke="blue" stroke-width="inherit"/>
      </svg>`,
    )
    window.reportError = original
    draw(view, g)
    const at = (x: number, y: number) => pixel(gpu.gl, x, y)
    return { empty: at(5, 5), half: at(15, 5), lime: at(5, 15), reported }
  },
  /**
   * The same scene drawn with every graphics batched, then kept on the
   * GPU: sprites under and over the shapes, a gradient, a stroke, a
   * turned, scaled, tinted and faded parent, a shape mask, an `add` blend
   * a cached group and a blur filter, on 64 × 64 antialiased. The pixels that differ,
   * and how many recordings each made.
   */
  keptAsBatched() {
    const canvas = document.createElement('canvas')
    Object.assign(canvas, { width: 64, height: 64 })
    const gpu = cable.cable(canvas, { ...life, antialias: true })
    let recordings = 0
    const backend = {
      ...cable,
      recording: (...args: Parameters<typeof cable.recording>) => (
        recordings++,
        cable.recording(...args)
      ),
    }
    const view = renderer(gpu, { ...life, backend })
    const blue = texture(
      gpu,
      new ImageData(new Uint8ClampedArray([0, 0, 255, 255]), 1, 1),
    )
    const scene = (batchMode: 'batch' | 'no-batch') => {
      const stage = group()
      add(stage, sprite(blue, { x: 4, y: 4, width: 24, height: 24 }), life)
      const turned = group({
        x: 32,
        y: 30,
        rotation: 0.4,
        scaleX: 1.3,
        scaleY: 0.9,
        alpha: 0.8,
        tint: 0xffcc88,
      })
      const shapes = graphics({ batchMode })
      circle(shapes, 0, 0, 14)
      fill(
        shapes,
        radialGradient({
          center: [0.5, 0.5],
          innerRadius: 0,
          outerCenter: [0.5, 0.5],
          outerRadius: 0.5,
          colorStops: [
            { offset: 0, color: 'white' },
            { offset: 1, color: 'teal' },
          ],
        }),
      )
      stroke(shapes, { width: 3, fill: 'orange' })
      roundRect(shapes, -20, 8, 16, 10, 3)
      fill(shapes, [1, 0, 0, 0.6])
      add(turned, shapes, life)
      add(stage, turned, life)
      const hole = graphics({ batchMode })
      circle(hole, 48, 48, 10)
      fill(hole, 'white')
      const masked = graphics({ batchMode, mask: { node: hole } })
      rect(masked, 36, 36, 26, 26)
      fill(masked, 'lime')
      add(stage, masked, life)
      const added = graphics({ batchMode, blendMode: 'add' })
      ellipse(added, 14, 50, 12, 6)
      fill(added, [0.4, 0.1, 0.6, 1])
      add(stage, added, life)
      const cached = group({ cacheAsTexture: {} })
      const inCache = graphics({ batchMode, x: 50, y: 6 })
      poly(inCache, [0, 0, 10, 2, 6, 12])
      fill(inCache, 'yellow')
      add(cached, inCache, life)
      add(stage, cached, life)
      const blurred = graphics({ batchMode, filters: [blur({ strength: 2 })] })
      rect(blurred, 4, 36, 10, 6)
      fill(blurred, 'magenta')
      add(stage, blurred, life)
      add(stage, sprite(blue, { x: 20, y: 26, width: 8, height: 8 }), life) // over the shapes
      clear(gpu, [0, 0, 0, 1])
      draw(view, stage)
      return [...cable.readPixels(gpu)]
    }
    const batched = scene('batch')
    const batchedRecordings = recordings
    const kept = scene('no-batch')
    return {
      differ: batched.filter((byte, i) => byte !== kept[i]).length,
      painted: new Set(batched.join().match(/\d+,\d+,\d+,\d+/g)).size,
      batchedRecordings,
      keptRecordings: recordings,
    }
  },
  /**
   * Which graphics each batchMode keeps on the GPU, counted by the
   * recordings made: `auto` a large circle and not a small one, `batch`
   * neither, `no-batch` both. Then one kept circle: drawn again, at
   * another size, back at the first, and changed.
   */
  keptByMode() {
    const { gpu } = start(40)
    let recordings = 0
    const backend = {
      ...cable,
      recording: (...args: Parameters<typeof cable.recording>) => (
        recordings++,
        cable.recording(...args)
      ),
    }
    const view = renderer(gpu, { ...life, backend })
    const made = (batchMode: 'auto' | 'batch' | 'no-batch') => {
      const before = recordings
      for (const large of [false, true]) {
        const g = graphics({ batchMode, curveTolerance: large ? 0.01 : 2 })
        circle(g, 20, 20, 18)
        fill(g, red)
        draw(view, g)
      }
      return recordings - before
    }
    const modes = {
      auto: made('auto'),
      batch: made('batch'),
      noBatch: made('no-batch'),
    }
    const g = graphics({ batchMode: 'no-batch' })
    rect(g, 0, 0, 10, 10)
    fill(g, red)
    const counted = (scale: number) => {
      g.scaleX = g.scaleY = scale
      clear(gpu, [0, 0, 0, 1])
      draw(view, g)
      return recordings
    }
    const first = counted(1)
    const again = counted(1) - first
    const larger = counted(3) - first
    const back = counted(1) - first
    rect(g, 20, 20, 10, 10)
    fill(g, 0x0000ff)
    const changed = counted(1) - first
    return {
      modes,
      again,
      larger,
      back,
      changed,
      newShape: pixel(gpu.gl, 25, 25, 40),
    }
  },
  /**
   * One kept square changed before every draw, the same size each time,
   * moved and given another colour: how many recordings were made, how
   * many replayed, the bufferData calls after its first draw, and pixels
   * where it was and where it is. Then drawn at two sizes, changed, at
   * one: the recordings held after the next change, the other freed.
   */
  keptChanged() {
    const { gpu } = start(20)
    const { gl } = gpu
    const made: unknown[] = []
    const replayed = new Set<unknown>()
    const backend = {
      ...cable,
      recording: (...args: Parameters<typeof cable.recording>) => {
        const recorded = cable.recording(...args)
        made.push(recorded)
        return recorded
      },
      replay: (...args: Parameters<typeof cable.replay>) => {
        replayed.add(args[1])
        cable.replay(...args)
      },
    }
    const view = renderer(gpu, { ...life, backend })
    let bufferData = 0
    {
      // each bufferData counted, then passed on
      const original = gl.bufferData.bind(gl) as (...args: unknown[]) => void
      gl.bufferData = ((...args: unknown[]) => (
        bufferData++,
        original(...args)
      )) as typeof gl.bufferData
    }
    const g = graphics({ batchMode: 'no-batch' })
    const frame = (x: number, colour: ColorSource) => {
      erase(g)
      rect(g, x, 0, 6, 6)
      fill(g, colour)
      clear(gpu, [0, 0, 0, 1])
      draw(view, g)
    }
    frame(0, red)
    bufferData = 0
    frame(4, 'lime')
    frame(8, 'yellow')
    frame(12, 0x0000ff)
    const changed = {
      recordings: made.length,
      replayed: replayed.size,
      bufferData,
      where: pixel(gl, 1, 1),
      now: pixel(gl, 13, 1),
    }
    // two sizes, then one: the one left over is freed at the change after
    g.scaleX = g.scaleY = 2
    draw(view, g)
    const twoSizes = resourcesOf(view).recordings
    g.scaleX = g.scaleY = 1
    frame(0, red)
    const oneSize = resourcesOf(view).recordings
    frame(0, red)
    return {
      ...changed,
      twoSizes,
      oneSize,
      afterNextChange: resourcesOf(view).recordings,
    }
  },
  /** For the eye: shapes, a donut, the three joins and caps, curves; antialias on. */
  picture() {
    const canvas = document.createElement('canvas')
    Object.assign(canvas, { width: 360, height: 240 })
    document.body.append(canvas)
    const gpu = cable.cable(canvas, {
      signal: new AbortController().signal,
      antialias: true,
    })
    const view = renderer(gpu, { ...life, backend: cable })
    clear(gpu, [0.11, 0.21, 0.34, 1])
    const stage = group()
    for (const g of pictureShapes()) add(stage, g, life)
    draw(view, stage)
    return true
  },
}

function pictureShapes() {
  const light = [0.95, 0.98, 0.93, 1] as const
  const coral = [0.9, 0.22, 0.27, 1] as const
  const sky = [0.66, 0.85, 0.86, 1] as const
  const shapes = graphics()
  roundRect(shapes, 16, 16, 80, 50, 12)
  fill(shapes, sky)
  circle(shapes, 140, 41, 26)
  fill(shapes, coral)
  circle(shapes, 140, 41, 12)
  cut(shapes)
  ellipse(shapes, 215, 41, 40, 22)
  fill(shapes, light)
  poly(shapes, [280, 20, 340, 30, 320, 70, 290, 60])
  fill(shapes, sky)
  const lines = graphics()
  ;(['miter', 'round', 'bevel'] as const).forEach((join, i) => {
    const cap = (['butt', 'round', 'square'] as const)[i]!
    const x = 30 + i * 110
    poly(lines, [x, 150, x + 35, 100, x + 70, 150], false)
    stroke(lines, { width: 12, fill: light, join, cap })
  })
  const curves = graphics()
  moveTo(curves, 20, 200)
  bezierTo(curves, 90, 160, 160, 240, 230, 200)
  quadraticTo(curves, 280, 170, 340, 210)
  stroke(curves, { width: 4, fill: coral, cap: 'round' })
  arc(curves, 340, 120, 10, 0, Math.PI * 1.5)
  stroke(curves, { width: 3, fill: sky })
  return [shapes, lines, curves]
}
