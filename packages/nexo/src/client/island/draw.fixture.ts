/** island's scenes drawn with cable, pixels read back (y from the top). */
import * as cable from '../cable/index'
import { clear, texture } from '../cable/index'
import { add, draw, group, renderer, sprite } from './index'

function start() {
  const canvas = document.createElement('canvas')
  Object.assign(canvas, { width: 20, height: 20 })
  const gpu = cable.cable(canvas, { signal: new AbortController().signal })
  clear(gpu, [0, 0, 0, 1])
  return {
    gpu,
    view: renderer(gpu, {
      signal: new AbortController().signal,
      backend: cable,
    }),
  }
}

function pixel(gl: WebGL2RenderingContext, x: number, y: number) {
  const out = new Uint8Array(4)
  gl.readPixels(x, 19 - y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out)
  return [...out]
}

const life = { signal: new AbortController().signal }
const solid = (gpu: any, rgba: number[]) =>
  texture(gpu, new ImageData(new Uint8ClampedArray(rgba), 1, 1))

;(window as any).drawTest = {
  /** A 4×4 red sprite at (2, 2) inside a group moved by (10, 0). */
  placed() {
    const { gpu, view } = start()
    const stage = group()
    const moved = group({ x: 10 })
    add(stage, moved, life)
    add(
      moved,
      sprite(solid(gpu, [255, 0, 0, 255]), { x: 2, y: 2, width: 4, height: 4 }),
      life,
    )
    draw(view, stage)
    return { inside: pixel(gpu.gl, 13, 3), left: pixel(gpu.gl, 3, 3) }
  },
  /** Blue added first with z 1 stays over red added after. */
  order() {
    const { gpu, view } = start()
    const stage = group()
    add(
      stage,
      sprite(solid(gpu, [0, 0, 255, 255]), { width: 20, height: 20, z: 1 }),
      life,
    )
    add(
      stage,
      sprite(solid(gpu, [255, 0, 0, 255]), { width: 20, height: 20 }),
      life,
    )
    draw(view, stage)
    return pixel(gpu.gl, 10, 10)
  },
  /** Half alpha on the group, half on the sprite: a quarter of white over black. */
  alpha() {
    const { gpu, view } = start()
    const stage = group({ alpha: 0.5 })
    add(
      stage,
      sprite(solid(gpu, [255, 255, 255, 255]), {
        width: 20,
        height: 20,
        alpha: 0.5,
      }),
      life,
    )
    draw(view, stage)
    return pixel(gpu.gl, 10, 10)
  },
  /** A hidden group draws nothing in it. */
  hidden() {
    const { gpu, view } = start()
    const stage = group({ visible: false })
    add(
      stage,
      sprite(solid(gpu, [255, 0, 0, 255]), { width: 20, height: 20 }),
      life,
    )
    draw(view, stage)
    return pixel(gpu.gl, 10, 10)
  },
  /** A tall sprite turned a quarter around its centre becomes wide. */
  turned() {
    const { gpu, view } = start()
    const stage = group()
    add(
      stage,
      sprite(solid(gpu, [0, 255, 0, 255]), {
        x: 10,
        y: 10,
        width: 2,
        height: 16,
        pivot: [0.5, 0.5],
        rotation: Math.PI / 2,
      }),
      life,
    )
    draw(view, stage)
    return { wide: pixel(gpu.gl, 3, 10), tallGone: pixel(gpu.gl, 10, 3) }
  },
}
