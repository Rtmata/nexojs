/** Textures made from nodes, and pixels read back with cable's readPixels, top row first. */
import * as cable from '../cable/index'
import { clear, framebuffer, readPixels, texture } from '../cable/index'
import { add } from '../line/index'
import {
  addParticle,
  draw,
  generateTexture,
  group,
  particles,
  renderer,
  sizeOf,
  sprite,
  tiling,
} from './index'

const life = { signal: new AbortController().signal }
const RED = [255, 0, 0, 255]
const BLUE = [0, 0, 255, 255]

function start(antialias = false) {
  const canvas = document.createElement('canvas')
  Object.assign(canvas, { width: 20, height: 20 })
  const gpu = cable.cable(canvas, { ...life, antialias })
  clear(gpu, [0, 0, 0, 1])
  return { gpu, view: renderer(gpu, { ...life, backend: cable }) }
}

const solid = (gpu: any, rgba: number[]) =>
  texture(gpu, new ImageData(new Uint8ClampedArray(rgba), 1, 1))

/** Red over blue, 20 × 20: the top half red, the bottom half blue. */
function redOverBlue(gpu: any, fields = {}) {
  const both = group(fields)
  add(both, sprite(solid(gpu, RED), { width: 20, height: 10 }), life)
  add(both, sprite(solid(gpu, BLUE), { y: 10, width: 20, height: 10 }), life)
  return both
}

/** The first and last rows' first pixels of a read, top row first. */
function ends(pixels: Uint8Array, width: number) {
  const last = pixels.length - width * 4
  return [[...pixels.slice(0, 4)], [...pixels.slice(last, last + 4)]]
}

;(window as any).generateTest = {
  /** The canvas, a framebuffer and a framebuffer storing its top row first: each read top row first. */
  readEverywhere() {
    const { gpu, view } = start()
    const scene = redOverBlue(gpu)
    draw(view, scene)
    const plain = framebuffer(gpu, { width: 20, height: 20 }, life)
    draw(view, scene, { target: plain })
    const upright = framebuffer(
      gpu,
      { width: 20, height: 20 },
      { ...life, topRowFirst: true },
    )
    draw(view, scene, { target: upright })
    const corner = { x: 0, y: 15, width: 1, height: 1 }
    return {
      canvas: ends(readPixels(gpu), 20),
      plain: ends(readPixels(gpu, { target: plain }), 20),
      upright: ends(readPixels(gpu, { target: upright }), 20),
      rect: [...readPixels(gpu, { target: upright, rect: corner })],
    }
  },
  /** A generated texture read back, and drawn as a sprite on the canvas: red on top both ways. */
  generatedUpright(antialias: boolean) {
    const { gpu, view } = start(antialias)
    const made = generateTexture(view, redOverBlue(gpu, { x: 50, y: 70 }), {
      ...life,
      antialias,
    })
    const read = ends(readPixels(gpu, { target: made }), 20)
    clear(gpu, [0, 0, 0, 1])
    draw(view, sprite(made.texture))
    return {
      size: [made.texture.width, made.texture.height],
      read,
      shown: ends(readPixels(gpu), 20),
    }
  },
  /**
   * A texture generated on a renderer at resolution 2 (its default), and
   * a sprite of it drawn on a 40 × 40 canvas, by that renderer and by one
   * at resolution 1: the sprite is the node's 20 × 20 scene pixels.
   */
  generatedAtTwo() {
    const canvas = document.createElement('canvas')
    Object.assign(canvas, { width: 40, height: 40 })
    const gpu = cable.cable(canvas, { ...life, antialias: false })
    const hiDpi = renderer(gpu, { ...life, backend: cable, resolution: 2 })
    const made = generateTexture(hiDpi, redOverBlue(gpu), life)
    const shown = sprite(made.texture)
    const pixel = (x: number, y: number) => [
      ...readPixels(gpu, { rect: { x, y, width: 1, height: 1 } }),
    ]
    clear(gpu, [0, 0, 0, 1])
    draw(hiDpi, shown)
    const onHiDpi = [pixel(5, 5), pixel(5, 35)] // red over blue, the whole canvas
    clear(gpu, [0, 0, 0, 1])
    draw(renderer(gpu, { ...life, backend: cable }), shown)
    const onOne = [pixel(5, 5), pixel(5, 15), pixel(25, 25)] // red over blue, its top-left 20 × 20
    return {
      texture: [
        made.texture.width,
        made.texture.height,
        made.texture.resolution,
      ],
      size: sizeOf(shown),
      onHiDpi,
      onOne,
    }
  },
  /** An advanced blend inside a generated texture reads its backdrop the right way up. */
  blendInside() {
    const { gpu, view } = start()
    const scene = redOverBlue(gpu)
    add(
      scene,
      sprite(solid(gpu, [255, 255, 255, 255]), {
        width: 20,
        height: 20,
        blendMode: 'difference',
      }),
      life,
    )
    const made = generateTexture(view, scene, life)
    return ends(readPixels(gpu, { target: made }), 20) // cyan over yellow
  },
  /** Particles drawn into a generated texture land where they are. */
  particlesInside() {
    const { gpu, view } = start()
    const sparks = particles(solid(gpu, RED), { capacity: 2 })
    addParticle(sparks, { x: 0, y: 0, scaleX: 20, scaleY: 10 })
    const made = generateTexture(view, sparks, {
      ...life,
      frame: { x: 0, y: 0, width: 20, height: 20 },
    })
    return ends(readPixels(gpu, { target: made }), 20) // red on top, nothing below
  },
  /** A pixel-perfect scene drawn apart, upscaled into a framebuffer storing its top row first. */
  upscaledInto() {
    const { gpu } = start()
    const view = renderer(gpu, {
      ...life,
      backend: cable,
      pixelPerfect: {
        referenceResolution: [10, 10],
        gridSnapping: 'upscaleRenderTexture',
      },
    })
    const upright = framebuffer(
      gpu,
      { width: 20, height: 20 },
      { ...life, topRowFirst: true },
    )
    draw(view, redOverBlue(gpu, { scaleX: 0.5, scaleY: 0.5 }), {
      target: upright,
    })
    return ends(readPixels(gpu, { target: upright }), 20)
  },
  /**
   * Red over blue, 20 × 20, generated to repeat and tiled over 20 × 40:
   * the pixels down its left edge, every 5, show it twice. Then the same
   * generated without wrap, tiled: the draw's error.
   */
  tiledRepeat() {
    const canvas = document.createElement('canvas')
    Object.assign(canvas, { width: 20, height: 40 })
    const gpu = cable.cable(canvas, { ...life, antialias: false })
    const view = renderer(gpu, { ...life, backend: cable })
    const made = generateTexture(view, redOverBlue(gpu), {
      ...life,
      wrap: 'repeat',
    })
    clear(gpu, [0, 0, 0, 1])
    draw(view, tiling(made.texture, { width: 20, height: 40 }))
    const column = [2, 7, 12, 17, 22, 27, 32, 37].map((y) => [
      ...readPixels(gpu, { rect: { x: 10, y, width: 1, height: 1 } }),
    ])
    const plain = generateTexture(view, redOverBlue(gpu), life)
    let refused = 'drawn'
    try {
      draw(view, tiling(plain.texture, { width: 20, height: 40 }))
    } catch (error) {
      refused = (error as Error).message
    }
    return {
      wraps: [made.texture.wrapS, made.texture.wrapT],
      column,
      refused,
    }
  },
  /** Its signal frees it. */
  freed() {
    const { gpu, view } = start()
    const controller = new AbortController()
    const made = generateTexture(view, redOverBlue(gpu), {
      signal: controller.signal,
    })
    const before = gpu.gl.isFramebuffer(made.handle)
    controller.abort()
    return [before, gpu.gl.isFramebuffer(made.handle)]
  },
}
