/** island's meshes drawn with cable, pixels read back (y from the top). */
import * as cable from '../cable/index'
import { clear, texture } from '../cable/index'
import {
  alongPath,
  bendable,
  draw,
  group,
  pinCorners,
  renderer,
  triangles,
} from './index'
import { add } from '../line/index'

const life = { signal: new AbortController().signal }

function start(width = 20, height = 20, antialias = false) {
  const canvas = document.createElement('canvas')
  Object.assign(canvas, { width, height })
  const gpu = cable.cable(canvas, {
    signal: new AbortController().signal,
    antialias,
  })
  clear(gpu, [0, 0, 0, 1])
  return { canvas, gpu, view: renderer(gpu, { ...life, backend: cable }) }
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

function solid(gpu: any, rgba: number[]) {
  return texture(gpu, new ImageData(new Uint8ClampedArray(rgba), 1, 1))
}

/** A 2×2 checker, red and green, nearest. */
function checker(gpu: any, size = 2) {
  const data = new Uint8ClampedArray(size * size * 4)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++)
      data.set(
        (x + y) % 2 ? [0, 200, 0, 255] : [220, 40, 40, 255],
        (y * size + x) * 4,
      )
  return texture(gpu, new ImageData(data, size, size), { scaleMode: 'nearest' })
}

;(window as any).meshTest = {
  /** One blue triangle covering the top-left half. */
  oneTriangle() {
    const { gpu, view } = start()
    const stage = group()
    const data = { positions: [0, 0, 20, 0, 0, 20], uvs: [0, 0, 1, 0, 0, 1] }
    add(stage, triangles(solid(gpu, [0, 0, 255, 255]), data), life)
    draw(view, stage)
    return { inside: pixel(gpu.gl, 3, 3), outside: pixel(gpu.gl, 17, 17) }
  },
  /** A 2×2 checker pinned to a quad: its top-left cell red, bottom-right red, top-right green; outside stays black. */
  pinned() {
    const { gpu, view } = start(40, 40)
    const stage = group()
    const card = bendable(checker(gpu), {
      width: 1,
      height: 1,
      columns: 8,
      rows: 8,
    })
    pinCorners(card, [4, 4, 36, 8, 34, 36, 6, 32])
    add(stage, card, life)
    draw(view, stage)
    const at = (x: number, y: number) => pixel(gpu.gl, x, y)
    return {
      topLeft: at(10, 10),
      topRight: at(28, 11),
      bottomRight: at(28, 28),
      outside: at(1, 38),
    }
  },
  /** A strip 6 wide along a horizontal path: white on the path, black above and below. */
  strip() {
    const { gpu, view } = start()
    const stage = group()
    add(
      stage,
      alongPath(solid(gpu, [255, 255, 255, 255]), [2, 10, 18, 10], {
        width: 6,
      }),
      life,
    )
    draw(view, stage)
    return {
      on: pixel(gpu.gl, 10, 10),
      above: pixel(gpu.gl, 10, 4),
      below: pixel(gpu.gl, 10, 16),
    }
  },
  /** For the eye: a checkerboard on a perspective card, a waving flag, a ribbon on a curve. */
  picture() {
    const { canvas, gpu, view } = start(360, 200, true)
    document.body.append(canvas)
    clear(gpu, [0.11, 0.21, 0.34, 1])
    const stage = group()
    const card = bendable(checker(gpu, 8), {
      width: 1,
      height: 1,
      columns: 16,
      rows: 16,
    })
    pinCorners(card, [20, 30, 150, 15, 160, 170, 10, 140])
    const flag = bendable(checker(gpu, 4), {
      width: 130,
      height: 80,
      columns: 20,
      rows: 10,
      x: 190,
      y: 20,
    })
    for (let i = 0; i < flag.positions.length; i += 2)
      flag.positions[i + 1]! += Math.sin(flag.positions[i]! / 18) * 8
    const ribbonPoints = Array.from({ length: 40 }, (_, i) => [
      190 + i * 4,
      160 + Math.sin(i / 5) * 18,
    ]).flat()
    const ribbon = alongPath(checker(gpu, 4), ribbonPoints, { width: 14 })
    for (const node of [card, flag, ribbon]) add(stage, node, life)
    draw(view, stage)
    return true
  },
}
