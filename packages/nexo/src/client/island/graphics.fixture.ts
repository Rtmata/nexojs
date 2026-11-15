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
  fill,
  graphics,
  group,
  lineTo,
  moveTo,
  poly,
  quadraticTo,
  rect,
  renderer,
  roundRect,
  sprite,
  stroke,
} from './index'
import { add } from '../line/index'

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

;(window as any).graphicsTest = {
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
    stroke(g, { width: 4, color: [1, 1, 1, 1] })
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
    stroke(lines, { width: 12, color: light, join, cap })
  })
  const curves = graphics()
  moveTo(curves, 20, 200)
  bezierTo(curves, 90, 160, 160, 240, 230, 200)
  quadraticTo(curves, 280, 170, 340, 210)
  stroke(curves, { width: 4, color: coral, cap: 'round' })
  arc(curves, 340, 120, 10, 0, Math.PI * 1.5)
  stroke(curves, { width: 3, color: sky })
  return [shapes, lines, curves]
}
