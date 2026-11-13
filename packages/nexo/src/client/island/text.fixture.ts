/** island's text on a test page, drawn with cable: pixels and draw calls read back. */
import * as cable from '../cable/index'
import { clear, texture } from '../cable/index'
import {
  add,
  bitmapFont,
  bitmapText,
  draw,
  group,
  renderer,
  sprite,
  text,
} from './index'

const life = { signal: new AbortController().signal }

function start(width: number, height: number, antialias = false) {
  const canvas = document.createElement('canvas')
  Object.assign(canvas, { width, height })
  document.body.append(canvas)
  const gpu = cable.cable(canvas, { ...life, antialias })
  clear(gpu, [0, 0, 0, 1])
  const calls = { count: 0 }
  const original = gpu.gl.drawElements.bind(gpu.gl)
  gpu.gl.drawElements = (...args) => (calls.count++, original(...args))
  return { gpu, view: renderer(gpu, { ...life, backend: cable }), calls }
}

/** The pixel at (x, y), counted from the top. */
function pixel(gl: WebGL2RenderingContext, x: number, y: number) {
  const out = new Uint8Array(4)
  gl.readPixels(
    Math.round(x),
    gl.drawingBufferHeight - 1 - Math.round(y),
    1,
    1,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    out,
  )
  return [...out]
}

const block = () =>
  bitmapFont({ fontFamily: 'monospace', fontSize: 32, characters: '█' })

;(window as any).textTest = {
  /** A big full-block character in red: its middle is red, past it is black. */
  browserText() {
    const { gpu, view } = start(160, 120)
    const stage = group()
    const node = text('█', {
      fontFamily: 'monospace',
      fontSize: 60,
      fill: 'rgb(255, 0, 0)',
      x: 10,
      y: 10,
    })
    add(stage, node, life)
    draw(view, stage)
    return {
      inside: pixel(gpu.gl, 10 + node.width / 2, 10 + node.height / 2),
      outside: pixel(gpu.gl, 150, 110),
    }
  },
  /** A signed-distance block drawn at four times its size: solid inside, black outside, a narrow edge. */
  crisp() {
    const { gpu, view } = start(220, 220)
    const stage = group()
    const node = bitmapText(block(), '█', {
      fontSize: 128,
      fill: [1, 0, 0, 1],
      x: 20,
      y: 20,
    })
    add(stage, node, life)
    draw(view, stage)
    const y = 20 + node.height / 2
    const row = Array.from({ length: 220 }, (_, x) => pixel(gpu.gl, x, y)[0]!)
    const ramp = row.filter((r) => r > 25 && r < 230).length
    return {
      inside: pixel(gpu.gl, 20 + node.width / 2, y),
      outside: pixel(gpu.gl, 5, y),
      ramp,
      width: node.width,
    }
  },
  /** Sprites under a bitmap text: the text needs its own batch, so two draw calls. */
  calls() {
    const { gpu, view, calls } = start(100, 100)
    const stage = group()
    const white = texture(
      gpu,
      new ImageData(new Uint8ClampedArray([255, 255, 255, 255]), 1, 1),
    )
    for (let i = 0; i < 5; i++)
      add(stage, sprite(white, { x: i * 10, width: 8, height: 8 }), life)
    add(stage, bitmapText(block(), '██', { y: 40 }), life)
    draw(view, stage)
    return calls.count
  },
  /** For the eye: a wrapped, centred, outlined and shadowed text; right-to-left lines; bitmap text at three sizes. */
  picture() {
    const { gpu, view } = start(480, 300, true)
    clear(gpu, [0.11, 0.21, 0.34, 1])
    const stage = group()
    const style = {
      fontFamily: 'sans-serif',
      fontSize: 22,
      fontWeight: 'bold',
      fill: '#f1faee',
      align: 'center' as const,
    }
    const effects = {
      stroke: { color: '#e63946', width: 4 },
      dropShadow: {
        color: 'rgba(0,0,0,0.6)',
        blur: 4,
        distance: 4,
        angle: Math.PI / 4,
      },
    }
    add(
      stage,
      text('Nexo draws text the browser lays out, wrapped and centred', {
        ...style,
        ...effects,
        wordWrap: true,
        wordWrapWidth: 220,
        x: 16,
        y: 12,
      }),
      life,
    )
    add(
      stage,
      text('مرحبا بالعالم', {
        fontFamily: 'sans-serif',
        fontSize: 26,
        fill: '#a8dadc',
        x: 290,
        y: 20,
      }),
      life,
    )
    add(
      stage,
      text('שלום עולם', {
        fontFamily: 'sans-serif',
        fontSize: 26,
        fill: '#a8dadc',
        x: 290,
        y: 64,
      }),
      life,
    )
    const font = bitmapFont({
      fontFamily: 'sans-serif',
      fontSize: 32,
      characters: 'Nexo 8',
    })
    for (const [size, y] of [
      [16, 150],
      [32, 175],
      [64, 215],
    ] as const)
      add(
        stage,
        bitmapText(font, 'Nexo 8', {
          fontSize: size,
          fill: [0.9, 0.22, 0.27, 1],
          x: 16,
          y,
        }),
        life,
      )
    draw(view, stage)
    return true
  },
}
