/** island's advanced blend modes drawn with cable over a known backdrop, pixels read back (y from the top). */
import * as cable from '../cable/index'
import { clear, framebuffer, readPixels, texture } from '../cable/index'
import { filter } from '../glass/index'
import { add } from '../line/index'
import type { AdvancedBlendMode, GpuBlendMode } from '../line/index'
import { draw, fill, graphics, group, rect, renderer, sprite } from './index'

const life = { signal: new AbortController().signal }

/** The backdrop every test mixes over: 51, 153, 204 (0.2, 0.6, 0.8), opaque. */
const BACKDROP = [0.2, 0.6, 0.8, 1] as const

function start(width = 20, height = 20, antialias = false) {
  const canvas = document.createElement('canvas')
  Object.assign(canvas, { width, height })
  const gpu = cable.cable(canvas, { ...life, antialias })
  clear(gpu, BACKDROP)
  return { gpu, view: renderer(gpu, { ...life, backend: cable }) }
}

function pixel(gl: WebGL2RenderingContext, x: number, y: number) {
  const out = new Uint8Array(4)
  const row = gl.drawingBufferHeight - 1 - y
  gl.readPixels(x, row, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out)
  return [...out]
}

/** One colour, given unpremultiplied as bytes (the upload premultiplies). */
const solid = (gpu: any, rgba: number[]) =>
  texture(gpu, new ImageData(new Uint8ClampedArray(rgba), 1, 1))

/** A 10 × 10 square of `rgba` at 5, 5. */
const square = (gpu: any, rgba: number[], fields = {}) =>
  sprite(solid(gpu, rgba), { x: 5, y: 5, width: 10, height: 10, ...fields })

/** Opaque pixels from a function of x and y (0 to 1 across), alpha from one too. */
function image(
  gpu: any,
  size: number,
  rgba: (x: number, y: number) => number[],
) {
  const data = new Uint8ClampedArray(size * size * 4)
  for (let i = 0; i < size * size; i++)
    data.set(
      rgba((i % size) / (size - 1), Math.floor(i / size) / (size - 1)),
      i * 4,
    )
  return texture(gpu, new ImageData(data, size, size))
}

;(window as any).blendModesTest = {
  /** `rgba` (bytes, premultiplied on upload) in a GPU `mode` over `under` (0 to 1, straight) in a framebuffer: the pixel inside, premultiplied as stored. */
  gpuMixed(mode: GpuBlendMode, rgba: number[], under: number[]) {
    const { gpu, view } = start()
    const target = framebuffer(gpu, { width: 20, height: 20 })
    clear(gpu, under as [number, number, number, number], { target })
    draw(view, square(gpu, rgba, { blendMode: mode }), { target })
    const rect = { x: 10, y: 10, width: 1, height: 1 }
    return [...readPixels(gpu, { target, rect })]
  },
  /** `rgba` (bytes) in `mode` over the backdrop: inside it, and the backdrop beside it. */
  mixed(mode: AdvancedBlendMode, rgba: number[], antialias = false) {
    const { gpu, view } = start(20, 20, antialias)
    draw(view, square(gpu, rgba, { blendMode: mode }))
    return [pixel(gpu.gl, 10, 10), pixel(gpu.gl, 2, 2)]
  },
  /** A mode inside a mask over the left half: mixed there, the backdrop on the right. */
  masked(mode: AdvancedBlendMode, rgba: number[]) {
    const { gpu, view } = start()
    const half = graphics()
    rect(half, 0, 0, 10, 20)
    fill(half, [1, 1, 1, 1])
    const node = square(gpu, rgba, {
      x: 0,
      y: 0,
      width: 20,
      height: 20,
      blendMode: mode,
      mask: { node: half },
    })
    draw(view, node)
    return [pixel(gpu.gl, 5, 10), pixel(gpu.gl, 15, 10)]
  },
  /** Drawn into a framebuffer holding the backdrop: the mode mixes with it there. */
  inTarget(mode: AdvancedBlendMode, rgba: number[]) {
    const { gpu, view } = start()
    const target = framebuffer(gpu, { width: 20, height: 20 })
    clear(gpu, BACKDROP, { target })
    draw(view, square(gpu, rgba, { blendMode: mode }), { target })
    gpu.gl.bindFramebuffer(gpu.gl.FRAMEBUFFER, target.handle)
    const inside = pixel(gpu.gl, 10, 9) // a target's rows run bottom up: row 9 from the top is 10 from the bottom
    gpu.gl.bindFramebuffer(gpu.gl.FRAMEBUFFER, null)
    return inside
  },
  /** A filter with backdrop that draws the backdrop inverted where the node is. */
  backdropFilter() {
    const { gpu, view } = start()
    const inverted = filter({
      fragment: `in vec2 vTextureCoord;
uniform sampler2D uTexture;
uniform sampler2D uBackTexture;
out vec4 finalColor;
void main() {
  vec4 node = texture(uTexture, vTextureCoord);
  finalColor = vec4(vec3(1.0) - texture(uBackTexture, vTextureCoord).rgb, 1.0) * node.a;
}`,
      backdrop: true,
    })
    draw(view, square(gpu, [255, 255, 255, 255], { filters: [inverted] }))
    return [pixel(gpu.gl, 10, 10), pixel(gpu.gl, 2, 2)]
  },
  /**
   * For a person to look at: every advanced mode, in `modes`' order, 11
   * to a row; in each cell a rainbow (opaque at the top, see-through at
   * the bottom) over the same backdrop, a grey ramp tinted blue to red.
   */
  picture(modes: AdvancedBlendMode[]) {
    const [cell, gap, perRow] = [56, 8, 11]
    const width = perRow * (cell + gap) + gap
    const height = 2 * (cell + gap) + gap
    const { gpu, view } = start(width, height)
    clear(gpu, [0.12, 0.12, 0.12, 1])
    const backdrop = image(gpu, 64, (x, y) => {
      const grey = x * 255
      return [grey * 0.6 + y * 100, grey * 0.8, grey * 0.6 + (1 - y) * 100, 255]
    })
    const rainbow = image(gpu, 64, (x, y) => {
      const turn = (shift: number) =>
        127.5 + 127.5 * Math.cos(2 * Math.PI * (x - shift))
      return [turn(0), turn(1 / 3), turn(2 / 3), 255 - y * 160]
    })
    const stage = group()
    modes.forEach((mode, i) => {
      const x = gap + (i % perRow) * (cell + gap)
      const y = gap + Math.floor(i / perRow) * (cell + gap)
      add(stage, sprite(backdrop, { x, y, width: cell, height: cell }), life)
      const at = { x: x + 8, y: y + 8, width: cell - 16, height: cell - 16 }
      add(stage, sprite(rainbow, { ...at, blendMode: mode }), life)
    })
    draw(view, stage)
    document.body.append(gpu.surface as HTMLCanvasElement)
    return true
  },
}
