/** Particles drawn with cable, pixels read back (y from the top). */
import * as cable from '../cable/index'
import { addQuad, batch, clear, flush, texture } from '../cable/index'
import { filter } from '../glass/index'
import { add } from '../line/index'
import {
  addParticle,
  draw,
  group,
  particles,
  removeParticle,
  renderer,
  sprite,
  updateParticles,
} from './index'
import { local } from './matrix'
import { particleCorners } from './particles-draw'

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
    addParticle(sparks, { scaleX: 20, scaleY: 20, tint: 'lime', alpha: 0.5 }) // a CSS colour: 0x00ff00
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
  /**
   * Turned, scaled, anchored, tinted particles of two frames in a moved,
   * turned, scaled container, drawn by the GPU path and by the quads
   * the CPU worked out before (cable's batch): how many of the 64 × 64
   * pixels differ, and how many are lit.
   */
  sameAsQuads(roundPixels: boolean) {
    const canvas = document.createElement('canvas')
    Object.assign(canvas, { width: 64, height: 64 })
    const gpu = cable.cable(canvas, life)
    const view = renderer(gpu, { ...life, backend: cable, roundPixels })
    const sheet = strip(gpu)
    const sparks = particles(sheet, {
      capacity: 6,
      ...{ x: 30.3, y: 28.6, rotation: 0.3, scaleX: 1.2, scaleY: 0.9 },
      alpha: 0.8,
      frames: [
        [0, 0, 1, 1],
        [1, 0, 1, 1],
      ],
    })
    const some = [
      {
        x: -12,
        y: -8,
        rotation: 0.7,
        scaleX: 9,
        scaleY: 5,
        anchorX: 0.5,
        anchorY: 0.5,
        tint: 0xffcc00,
        alpha: 1,
        frame: 0,
      },
      {
        x: 10.4,
        y: -14.2,
        rotation: -1.1,
        scaleX: 6,
        scaleY: 12,
        anchorX: 0,
        anchorY: 1,
        tint: 0x40ff80,
        alpha: 0.6,
        frame: 1,
      },
      {
        x: 4,
        y: 12,
        rotation: 2.5,
        scaleX: 14,
        scaleY: 4.5,
        anchorX: 0.25,
        anchorY: 0.75,
        tint: 0xffffff,
        alpha: 0.9,
        frame: 1,
      },
      {
        x: -16,
        y: 14,
        rotation: 0,
        scaleX: 7.5,
        scaleY: 7.5,
        anchorX: 1,
        anchorY: 0,
        tint: 0x8080ff,
        alpha: 0.4,
        frame: 0,
      },
      { x: 0, y: 0, scaleX: 30, scaleY: 30, alpha: 0, frame: 0 },
    ]
    for (const fields of some) addParticle(sparks, fields)
    const stage = group()
    add(stage, sparks, life)
    clear(gpu, [0, 0, 0, 1])
    draw(view, stage)
    const gpuPath = everyPixel(gpu.gl)
    {
      // the same particles as the CPU placed them before: a quad each, through the batch
      clear(gpu, [0, 0, 0, 1])
      const quads = batch(gpu, { capacity: 8, ...life })
      const world = local(sparks)
      const { tint, alpha, frame } = sparks.columns
      for (let i = 0; i < sparks.count; i++) {
        const shown = sparks.alpha * alpha[i]!
        if (shown <= 0) continue
        const [fx, , fw] = sparks.frames[frame[i]!]!
        const [u0, u1] = [fx / 2, (fx + fw) / 2]
        const k = shown / 255
        addQuad(quads, sheet, {
          corners: particleCorners(sparks, i, world),
          uv: [u0, 0, u1, 0, u1, 1, u0, 1],
          tint: [
            ((tint[i]! >> 16) & 255) * k,
            ((tint[i]! >> 8) & 255) * k,
            (tint[i]! & 255) * k,
            shown,
          ],
        })
      }
      const pixelGrid = roundPixels
        ? { size: 1, origin: [0, 0] as const }
        : undefined
      quads.draw = { pixelGrid }
      flush(quads)
    }
    const cpuPath = everyPixel(gpu.gl)
    let [differing, lit] = [0, 0]
    for (let i = 0; i < gpuPath.length; i += 4) {
      const same = [0, 1, 2, 3].every((c) => gpuPath[i + c] === cpuPath[i + c])
      if (!same) differing++
      if (gpuPath[i]! + gpuPath[i + 1]! + gpuPath[i + 2]! > 0) lit++
    }
    return { differing, lit }
  },
  /** A tint changed in place: not shown while color isn't dynamic, shown after updateParticles. */
  staticAfterUpdate() {
    const { gpu, view } = start()
    const sparks = particles(white(gpu), { capacity: 1 })
    addParticle(sparks, { scaleX: 20, scaleY: 20, tint: 0xff0000 })
    const stage = group()
    add(stage, sparks, life)
    draw(view, stage)
    sparks.columns.tint[0] = 0x0000ff
    sparks.columns.x[0] = 0 // position is dynamic: still drawn
    clear(gpu, [0, 0, 0, 1])
    draw(view, stage)
    const unchanged = pixel(gpu.gl, 10, 10)
    updateParticles(sparks)
    clear(gpu, [0, 0, 0, 1])
    draw(view, stage)
    return { unchanged, updated: pixel(gpu.gl, 10, 10) }
  },
  /** Red then green on the same spot after a first one; removing the first keeps green on top. */
  orderKept() {
    const { gpu, view } = start()
    const sparks = particles(white(gpu), { capacity: 3 })
    addParticle(sparks, { x: 15, scaleX: 5, scaleY: 5, tint: 0x0000ff })
    addParticle(sparks, { scaleX: 10, scaleY: 10, tint: 0xff0000 })
    addParticle(sparks, { scaleX: 10, scaleY: 10, tint: 0x00ff00 })
    const stage = group()
    add(stage, sparks, life)
    draw(view, stage)
    const before = pixel(gpu.gl, 5, 5)
    removeParticle(sparks, 0)
    clear(gpu, [0, 0, 0, 1])
    draw(view, stage)
    return { before, after: pixel(gpu.gl, 5, 5), removed: pixel(gpu.gl, 17, 2) }
  },
  /** The container as a node: under a sprite of higher zIndex, inside its mask, through a filter. */
  honoured() {
    const { gpu, view } = start()
    const sparks = particles(white(gpu), { capacity: 1 })
    addParticle(sparks, { scaleX: 20, scaleY: 20, tint: 0x00ff00 })
    sparks.mask = { node: sprite(white(gpu), { width: 10, height: 20 }) }
    const cover = sprite(white(gpu), { x: 15, width: 5, height: 20, zIndex: 1 })
    const stage = group()
    add(stage, cover, life)
    add(stage, sparks, life)
    draw(view, stage)
    const shown = {
      inside: pixel(gpu.gl, 5, 10),
      outside: pixel(gpu.gl, 12, 10),
      covered: pixel(gpu.gl, 17, 10),
    }
    sparks.mask = null
    sparks.filters = [
      filter({
        fragment: `in vec2 vTextureCoord;
uniform sampler2D uTexture;
out vec4 finalColor;
void main() {
  vec4 c = texture(uTexture, vTextureCoord);
  finalColor = vec4(c.a - c.rgb, c.a);
}`,
      }),
    ]
    clear(gpu, [0, 0, 0, 1])
    draw(view, stage)
    return { ...shown, inverted: pixel(gpu.gl, 12, 10) }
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

/** The whole drawing buffer, as RGBA bytes. */
function everyPixel(gl: WebGL2RenderingContext) {
  const [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight]
  const out = new Uint8Array(w * h * 4)
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, out)
  return out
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
