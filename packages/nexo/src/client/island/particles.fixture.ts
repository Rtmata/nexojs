/** Particles drawn with cable, pixels read back (y from the top). */
import * as cable from '../cable/index'
import { clear, texture } from '../cable/index'
import { add } from '../line/index'
import { addParticle, draw, group, particles, renderer } from './index'

const life = { signal: new AbortController().signal }

function start(size = 20) {
  const canvas = document.createElement('canvas')
  Object.assign(canvas, { width: size, height: size })
  const gpu = cable.cable(canvas, life)
  clear(gpu, [0, 0, 0, 1])
  return { gpu, view: renderer(gpu, { ...life, backend: cable }) }
}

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

const white = (gpu: any) =>
  texture(
    gpu,
    new ImageData(new Uint8ClampedArray([255, 255, 255, 255]), 1, 1),
    {
      scaleMode: 'nearest',
    },
  )

/** A 2×1 texture, red then blue, nearest. */
const strip = (gpu: any) =>
  texture(
    gpu,
    new ImageData(
      new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255]),
      2,
      1,
    ),
    {
      scaleMode: 'nearest',
    },
  )

;(window as any).particlesTest = {
  /** Two 4×4 particles where their columns say, inside a container moved 10 right. */
  placed() {
    const { gpu, view } = start()
    const sparks = particles(white(gpu), { capacity: 2, x: 10 })
    addParticle(sparks, { x: 0, y: 2, scaleX: 4, scaleY: 4, tint: 0xff0000 })
    addParticle(sparks, { x: 4, y: 12, scaleX: 4, scaleY: 4, tint: 0x00ff00 })
    const stage = group()
    add(stage, sparks, life)
    draw(view, stage)
    return {
      first: pixel(gpu.gl, 12, 4),
      second: pixel(gpu.gl, 16, 14),
      outside: pixel(gpu.gl, 2, 4),
    }
  },
  /** A white particle tinted green at half alpha, in a container at half alpha: a quarter of green over black. */
  tinted() {
    const { gpu, view } = start()
    const sparks = particles(white(gpu), { capacity: 1, alpha: 0.5 })
    addParticle(sparks, { scaleX: 20, scaleY: 20, tint: 0x00ff00, alpha: 0.5 })
    const stage = group()
    add(stage, sparks, life)
    draw(view, stage)
    return pixel(gpu.gl, 10, 10)
  },
  /** A 2 × 16 particle around its centre, turned a quarter: it lies wide. */
  turned() {
    const { gpu, view } = start()
    const sparks = particles(white(gpu), { capacity: 1 })
    addParticle(sparks, {
      x: 10,
      y: 10,
      scaleX: 2,
      scaleY: 16,
      anchorX: 0.5,
      anchorY: 0.5,
      rotation: Math.PI / 2,
    })
    const stage = group()
    add(stage, sparks, life)
    draw(view, stage)
    return { wide: pixel(gpu.gl, 3, 10), tallGone: pixel(gpu.gl, 10, 3) }
  },
  /** The second frame of a strip (blue), scaled to the whole canvas; moving its column moves it on the next draw. */
  framed() {
    const { gpu, view } = start()
    const sparks = particles(strip(gpu), {
      capacity: 1,
      frames: [
        [0, 0, 1, 1],
        [1, 0, 1, 1],
      ],
    })
    addParticle(sparks, { frame: 1, scaleX: 10, scaleY: 20 })
    const stage = group()
    add(stage, sparks, life)
    draw(view, stage)
    const before = [pixel(gpu.gl, 5, 10), pixel(gpu.gl, 15, 10)]
    sparks.columns.x[0] = 10
    clear(gpu, [0, 0, 0, 1])
    draw(view, stage)
    return { before, after: [pixel(gpu.gl, 5, 10), pixel(gpu.gl, 15, 10)] }
  },
  /** For the eye: a few thousand particles in a three-armed spiral, scattered around the arms and tinted along them. */
  picture() {
    const canvas = document.createElement('canvas')
    Object.assign(canvas, { width: 480, height: 480 })
    document.body.append(canvas)
    const gpu = cable.cable(canvas, life)
    const view = renderer(gpu, { ...life, backend: cable })
    clear(gpu, [0.04, 0.05, 0.09, 1])
    const count = 3000
    const sparks = particles(dot(gpu), {
      capacity: count,
      x: 240,
      y: 240,
      blendMode: 'add',
    })
    let seed = 7
    const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646 // the same picture every run
    for (let i = 0; i < count; i++) {
      const t = random()
      const arm = (i % 3) * ((Math.PI * 2) / 3)
      const angle = arm + t * Math.PI * 3 + (random() - 0.5) * 0.5
      const radius = 10 + t * 200 + (random() - 0.5) * 24 * t
      const size = 0.15 + random() * 0.45
      addParticle(sparks, {
        x: Math.cos(angle) * radius,
        y: Math.sin(angle) * radius,
        anchorX: 0.5,
        anchorY: 0.5,
        scaleX: size,
        scaleY: size,
        tint: hueToRgb((t * 280 + 180) % 360),
        alpha: 0.4 + 0.6 * (1 - t),
      })
    }
    const stage = group()
    add(stage, sparks, life)
    draw(view, stage)
    return true
  },
}

/** A 16×16 soft round dot, white, its edge fading out. */
function dot(gpu: any) {
  const data = new Uint8ClampedArray(16 * 16 * 4)
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      const d = Math.hypot(x - 7.5, y - 7.5) / 8
      const a = Math.max(0, 1 - d * d) * 255
      data.set([255, 255, 255, a], (y * 16 + x) * 4) // cable premultiplies it
    }
  return texture(gpu, new ImageData(data, 16, 16))
}

/** A fully saturated colour at `hue` degrees, as `0xRRGGBB`. */
function hueToRgb(hue: number): number {
  const channel = (n: number) => {
    const k = (n + hue / 60) % 6
    return Math.round(255 * (1 - Math.max(0, Math.min(k, 4 - k, 1))))
  }
  return (channel(5) << 16) | (channel(3) << 8) | channel(1)
}
