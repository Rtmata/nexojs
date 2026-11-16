/** island's soft masks drawn with cable over opaque black, the red of a row read back (x from the left). */
import * as cable from '../cable/index'
import { clear, framebuffer, texture } from '../cable/index'
import { add } from '../line/index'
import type { AdvancedBlendMode } from '../line/index'
import {
  draw,
  fill,
  generateTexture,
  graphics,
  group,
  rect,
  renderer,
  sprite,
} from './index'
import { blur } from '../glass/index'
import type { Mask, Node } from './nodes'

const life = { signal: new AbortController().signal }

/** The canvas: 30 × 10, so a 30-pixel ramp has a pixel per step. */
const [W, H] = [30, 10]

/** Where each test reads: the left edge, the middle, the right edge. */
const READ = [0, 15, 29]

function start(width = W, height = H, under = [0, 0, 0, 1]) {
  const canvas = document.createElement('canvas')
  Object.assign(canvas, { width, height })
  const gpu = cable.cable(canvas, life)
  clear(gpu, under as [number, number, number, number])
  return { gpu, view: renderer(gpu, { ...life, backend: cable }) }
}

function pixel(gl: WebGL2RenderingContext, x: number, y: number) {
  const out = new Uint8Array(4)
  const row = gl.drawingBufferHeight - 1 - y
  gl.readPixels(x, row, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out)
  return [...out]
}

/** The red of row 5 at the left, middle and right. */
const reds = (gl: WebGL2RenderingContext) => READ.map((x) => pixel(gl, x, 5)[0])

/** One row of `W` pixels, each `rgba(x)` with x from 0 to 1, stretched over the canvas. */
function ramp(gpu: any, rgba: (x: number) => number[], fields = {}) {
  const data = new Uint8ClampedArray(W * 4)
  for (let i = 0; i < W; i++) data.set(rgba(i / (W - 1)), i * 4)
  const picture = texture(gpu, new ImageData(data, W, 1))
  return sprite(picture, { width: W, height: H, ...fields })
}

/** White, see-through on the left to opaque on the right. */
const alphaRamp = (gpu: any) => ramp(gpu, (x) => [255, 255, 255, x * 255])
/** Opaque, black on the left to red on the right. */
const redRamp = (gpu: any) => ramp(gpu, (x) => [x * 255, 0, 0, 255])

/** Opaque red over the whole canvas. */
const red = (gpu: any, fields = {}) => ramp(gpu, () => [255, 0, 0, 255], fields)

/** The left half of the canvas and the middle column, as a shape. */
function leftHalf() {
  const shape = graphics()
  rect(shape, 0, 0, W / 2 + 1, H) // the middle pixel, 15, inside
  fill(shape, [1, 1, 1, 1])
  return shape
}

;(window as any).softMaskTest = {
  /** Red through a soft mask of the alpha ramp (or the red ramp, reading red), maybe inverse. */
  ramp(channel: 'alpha' | 'red', inverse = false) {
    const { gpu, view } = start()
    const node = channel === 'alpha' ? alphaRamp(gpu) : redRamp(gpu)
    draw(view, red(gpu, { mask: { node, soft: true, channel, inverse } }))
    return reds(gpu.gl)
  },
  /** Red through a soft mask of red, see-through on the left to opaque on the right, reading `channel`: the red kept every 5 pixels and at the right edge. */
  seeThroughRed(channel: 'alpha' | 'red') {
    const { gpu, view } = start()
    const node = ramp(gpu, (x) => [255, 0, 0, x * 255])
    draw(view, red(gpu, { mask: { node, soft: true, channel } }))
    return [0, 5, 10, 15, 20, 25, 29].map((x) => pixel(gpu.gl, x, 5)[0])
  },
  /** Red through one opaque colour `rgb` (0 to 255) as a soft mask reading `channel`: the red kept in the middle. */
  colourMask(rgb: number[], channel: 'luminance' | 'red') {
    const { gpu, view } = start()
    const node = ramp(gpu, () => [...rgb, 255])
    draw(view, red(gpu, { mask: { node, soft: true, channel } }))
    return pixel(gpu.gl, 15, 5)[0]
  },
  /**
   * Red through a soft mask that is a sprite of a texture generated from
   * the alpha ramp (`blurred`: from a white square on the right half,
   * blurred, as Pixi's spotlight is made): it keeps red as the picture's
   * alpha, as the ramp itself would.
   */
  generated(blurred: boolean) {
    const { gpu, view } = start()
    const frame = { x: 0, y: 0, width: W, height: H }
    let source: Node = alphaRamp(gpu)
    if (blurred) {
      const square = graphics({ filters: [blur({ strength: 4 })] })
      rect(square, W / 2, -H, W, 3 * H) // past the top and bottom, so the blur fades only across
      fill(square, [1, 1, 1, 1])
      source = square
    }
    const made = generateTexture(view, source, { ...life, frame })
    clear(gpu, [0, 0, 0, 1])
    draw(view, red(gpu, { mask: { node: sprite(made.texture), soft: true } }))
    return reds(gpu.gl)
  },
  /** Two soft-masked reds side by side in one draw, the second inverse: the red of each. */
  twoInOneDraw() {
    const { gpu, view } = start(2 * W)
    const stage = group()
    const second = { node: alphaRamp(gpu), soft: true, inverse: true }
    add(stage, red(gpu, { mask: { node: alphaRamp(gpu), soft: true } }), life)
    add(stage, red(gpu, { x: W, mask: second }), life)
    draw(view, stage)
    return [...READ, ...READ.map((x) => x + W)].map(
      (x) => pixel(gpu.gl, x, 5)[0],
    )
  },
  /** A soft-masked node in a group with a shape mask (inverse or not) over the left half. */
  inShape(inverse: boolean) {
    const { gpu, view } = start()
    const stage = group({ mask: { node: leftHalf(), inverse } })
    const soft = { node: alphaRamp(gpu), soft: true }
    add(stage, red(gpu, { mask: soft }), life)
    draw(view, stage)
    return reds(gpu.gl)
  },
  /** A shape mask over the left half, inside a group with an inverse soft mask. */
  shapeInInverse() {
    const { gpu, view } = start()
    const stage = group({
      mask: { node: alphaRamp(gpu), soft: true, inverse: true },
    })
    add(stage, red(gpu, { mask: { node: leftHalf() } }), life)
    draw(view, stage)
    return reds(gpu.gl)
  },
  /**
   * The alpha ramp on a group, and inside it red through a second soft
   * mask: an even half-see-through white, or the alpha ramp inverse.
   */
  nested(inner: 'half' | 'inverse') {
    const { gpu, view } = start()
    const stage = group({ mask: { node: alphaRamp(gpu), soft: true } })
    const mask =
      inner === 'half'
        ? { node: ramp(gpu, () => [255, 255, 255, 128]), soft: true }
        : { node: alphaRamp(gpu), soft: true, inverse: true }
    add(stage, red(gpu, { mask }), life)
    draw(view, stage)
    return reds(gpu.gl)
  },
  /** The alpha ramp's soft mask, drawn into a framebuffer cleared black. */
  inTarget() {
    const { gpu, view } = start()
    const target = framebuffer(gpu, { width: W, height: H })
    clear(gpu, [0, 0, 0, 1], { target })
    const mask = { node: alphaRamp(gpu), soft: true }
    draw(view, red(gpu, { mask }), { target })
    gpu.gl.bindFramebuffer(gpu.gl.FRAMEBUFFER, target.handle)
    const got = READ.map((x) => pixel(gpu.gl, x, H - 1 - 5)[0]) // a target's rows run bottom up
    gpu.gl.bindFramebuffer(gpu.gl.FRAMEBUFFER, null)
    return got
  },
  /** Red in `mode`, soft-masked by the alpha ramp, over 51, 153, 204: every channel at the three places. */
  blended(mode: AdvancedBlendMode) {
    const { gpu, view } = start(W, H, [0.2, 0.6, 0.8, 1])
    const mask = { node: alphaRamp(gpu), soft: true }
    draw(view, red(gpu, { blendMode: mode, mask }))
    return READ.map((x) => pixel(gpu.gl, x, 5))
  },
  /**
   * For a person to look at: a colourful made-up landscape plain, through
   * a radial soft mask (a vignette), and through its inverse.
   */
  picture() {
    const [size, gap] = [240, 16]
    const width = 3 * size + 4 * gap
    const height = size + 2 * gap
    const { gpu, view } = start(width, height, [0.12, 0.12, 0.12, 1])
    const scene = texture(gpu, landscape(size))
    const vignette = texture(gpu, radial(size))
    const stage = group()
    const masks: (Mask | null)[] = [
      null,
      { node: sprite(vignette), soft: true },
      { node: sprite(vignette), soft: true, inverse: true },
    ]
    masks.forEach((mask, i) => {
      const at = { x: gap + i * (size + gap), y: gap }
      add(stage, sprite(scene, { ...at, mask }) as Node, life)
    })
    draw(view, stage)
    document.body.append(gpu.surface as HTMLCanvasElement)
    return true
  },
}

/** A sunset over hills and a lake, by a formula: a photo's spread of colours without a file. */
function landscape(size: number): ImageData {
  const data = new Uint8ClampedArray(size * size * 4)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const [u, v] = [x / size, y / size]
      const hill = 0.62 + 0.06 * Math.sin(u * 9) + 0.04 * Math.sin(u * 23 + 1)
      const sun = Math.hypot(u - 0.65, v - 0.42)
      let rgb: number[]
      if (v > 0.8) {
        const ripple = 0.85 + 0.15 * Math.sin(v * 140 + Math.sin(u * 30) * 2)
        rgb = [40 + 120 * (1 - u), 60 + 50 * u, 140 + 80 * u].map(
          (c) => c * ripple,
        )
      } else if (v > hill) {
        const shade = 0.6 + 0.4 * Math.sin(u * 40 + v * 25)
        rgb = [30 + 60 * shade, 90 + 80 * shade * (1 - u), 40 + 30 * u]
      } else if (sun < 0.08) rgb = [255, 236, 170]
      else {
        const glow = Math.max(0, 1 - sun * 2.2)
        rgb = [
          120 + 135 * (v / hill) + 60 * glow,
          40 + 120 * (v / hill) * (1 - u * 0.5) + 80 * glow,
          160 - 120 * (v / hill) + 40 * u,
        ]
      }
      data.set([...rgb, 255], (y * size + x) * 4)
    }
  return new ImageData(data, size, size)
}

/** White, opaque in the middle, fading to see-through toward the corners. */
function radial(size: number): ImageData {
  const data = new Uint8ClampedArray(size * size * 4)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x / size - 0.5, y / size - 0.5) / 0.5
      const a = 1 - Math.min(1, Math.max(0, (d - 0.35) / 0.6))
      data.set([255, 255, 255, a * a * (3 - 2 * a) * 255], (y * size + x) * 4)
    }
  return new ImageData(data, size, size)
}
