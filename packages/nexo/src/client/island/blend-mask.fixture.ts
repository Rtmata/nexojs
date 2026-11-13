/** island's blend modes and masks drawn with cable, pixels read back (y from the top). */
import * as cable from '../cable/index'
import { clear, framebuffer, texture } from '../cable/index'
import {
  circle,
  draw,
  fill,
  graphics,
  group,
  rect,
  renderer,
  sprite,
} from './index'
import { add } from '../line/index'
import type { Node } from './nodes'

const life = { signal: new AbortController().signal }

function start(width = 20, height = 20) {
  const canvas = document.createElement('canvas')
  Object.assign(canvas, { width, height })
  const gpu = cable.cable(canvas, { signal: new AbortController().signal })
  return { gpu, view: renderer(gpu, { ...life, backend: cable }) }
}

function pixel(gl: WebGL2RenderingContext, x: number, y: number, height = 20) {
  const out = new Uint8Array(4)
  gl.readPixels(x, height - 1 - y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out)
  return [...out]
}

const solid = (gpu: any, rgba: number[]) =>
  texture(gpu, new ImageData(new Uint8ClampedArray(rgba), 1, 1))

/** A sprite filling the 20×20 canvas. */
const full = (gpu: any, rgba: number[], fields = {}) =>
  sprite(solid(gpu, rgba), { width: 20, height: 20, ...fields })

/** One sprite of `rgba` in `mode` over a cleared `under`. */
function blended(under: number[], rgba: number[], blendMode: any) {
  const { gpu, view } = start()
  clear(gpu, under as any)
  draw(view, full(gpu, rgba, { blendMode }))
  return pixel(gpu.gl, 10, 10)
}

/** A shape node: a filled circle or rectangle, white. */
function shape(draw: (g: ReturnType<typeof graphics>) => void): Node {
  const g = graphics()
  draw(g)
  fill(g, [1, 1, 1, 1])
  return g
}

/** A red full-canvas sprite drawn through `mask` over black: which pixels show. */
function through(mask: any, at: [number, number][]) {
  const { gpu, view } = start()
  clear(gpu, [0, 0, 0, 1])
  draw(view, full(gpu, [255, 0, 0, 255], { mask }))
  return at.map(([x, y]) => pixel(gpu.gl, x, y)[0])
}

const disc = () => shape((g) => circle(g, 10, 10, 5))

;(window as any).blendMaskTest = {
  add: () => blended([1, 0, 0, 1], [0, 255, 0, 255], 'add'),
  multiply: () => blended([0.5, 0.5, 0.5, 1], [128, 128, 128, 255], 'multiply'),
  screen: () => blended([0.5, 0.5, 0.5, 1], [128, 128, 128, 255], 'screen'),
  erase: () => blended([1, 0, 0, 1], [255, 255, 255, 255], 'erase'),
  circleMask: () =>
    through({ node: disc() }, [
      [10, 10],
      [1, 1],
    ]),
  inverseMask: () =>
    through({ node: disc(), inverse: true }, [
      [10, 10],
      [1, 1],
    ]),
  /** The left half, inside the top half: only the top-left quarter shows. */
  nested() {
    const { gpu, view } = start()
    clear(gpu, [0, 0, 0, 1])
    const left = group({ mask: { node: shape((g) => rect(g, 0, 0, 10, 20)) } })
    add(
      left,
      full(gpu, [255, 0, 0, 255], {
        mask: { node: shape((g) => rect(g, 0, 0, 20, 10)) },
      }),
      life,
    )
    draw(view, left)
    return [
      [3, 3],
      [15, 3],
      [3, 15],
    ].map(([x, y]) => pixel(gpu.gl, x!, y!)[0])
  },
  /** A circle mask drawn into a framebuffer, read back from it. */
  inTarget() {
    const { gpu, view } = start()
    const target = framebuffer(gpu, { width: 20, height: 20 })
    clear(gpu, [0, 0, 0, 1], { target })
    draw(view, full(gpu, [255, 0, 0, 255], { mask: { node: disc() } }), {
      target,
    })
    gpu.gl.bindFramebuffer(gpu.gl.FRAMEBUFFER, target.handle)
    return [pixel(gpu.gl, 10, 10)[0], pixel(gpu.gl, 1, 1)[0]]
  },
  picture,
}

/** For the eye: the five blend modes over a gradient; a circle mask, its inverse, and nested masks. */
function picture() {
  const canvas = document.createElement('canvas')
  Object.assign(canvas, { width: 480, height: 200 })
  document.body.append(canvas)
  const gpu = cable.cable(canvas, {
    signal: new AbortController().signal,
    antialias: true,
  })
  const view = renderer(gpu, { ...life, backend: cable })
  clear(gpu, [0.11, 0.21, 0.34, 1])
  const stage = group()
  add(stage, gradient(gpu), life)
  const modes = ['normal', 'add', 'multiply', 'screen', 'erase'] as const
  modes.forEach((blendMode, i) =>
    add(
      stage,
      sprite(solid(gpu, [230, 57, 70, 255]), {
        x: 12 + i * 52,
        y: 20,
        width: 40,
        height: 60,
        blendMode,
      }),
      life,
    ),
  )
  addMasks(gpu, stage)
  draw(view, stage)
  return true
}

/** A grey ramp, black to white, under the blend modes. */
function gradient(gpu: any) {
  const data = new Uint8ClampedArray(256 * 4)
  for (let i = 0; i < 256; i++) data.set([i, i, i, 255], i * 4)
  return sprite(texture(gpu, new ImageData(data, 256, 1)), {
    x: 0,
    y: 10,
    width: 270,
    height: 80,
  })
}

function addMasks(gpu: any, stage: any) {
  const checker = checkerTexture(gpu)
  const round = () => shape((g) => circle(g, 40, 40, 34))
  add(
    stage,
    sprite(checker, {
      x: 290,
      y: 10,
      width: 80,
      height: 80,
      mask: { node: round() },
    }),
    life,
  )
  add(
    stage,
    sprite(checker, {
      x: 380,
      y: 10,
      width: 80,
      height: 80,
      mask: { node: round(), inverse: true },
    }),
    life,
  )
  const outer = group({
    x: 290,
    y: 110,
    mask: { node: shape((g) => rect(g, 0, 0, 40, 80)) },
  })
  add(
    outer,
    sprite(checker, { width: 80, height: 80, mask: { node: round() } }),
    life,
  )
  add(stage, outer, life)
}

function checkerTexture(gpu: any) {
  const data = new Uint8ClampedArray(8 * 8 * 4)
  for (let i = 0; i < 64; i++)
    data.set(
      ((i % 8) + Math.floor(i / 8)) & 1
        ? [241, 250, 238, 255]
        : [69, 123, 157, 255],
      i * 4,
    )
  return texture(gpu, new ImageData(data, 8, 8), { scaleMode: 'nearest' })
}
