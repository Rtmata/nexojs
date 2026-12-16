/** The particle benchmark's page: particles moving every frame, update and draw timed apart. */
import * as cable from '../cable/index'
import { clear, texture } from '../cable/index'
import { add } from '../line/index'
import { addParticle, draw, group, particles, renderer } from './index'

const [WIDTH, HEIGHT] = [800, 600]

/** Median and 95th percentile of `times`, in ms. */
function spread(times: number[]) {
  const sorted = [...times].sort((a, b) => a - b)
  const at = (q: number) =>
    sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!
  return { median: at(0.5), p95: at(0.95) }
}

;(window as any).particlesBench = {
  /**
   * `count` particles bouncing in an 800 × 600 canvas for `frames`
   * animation frames. `backend`: `cable` draws for real; `island` keeps
   * cable but draws nothing (island's own work alone). `dynamic`: Pixi's
   * two rows, position and rotation copied every frame, or every column.
   */
  async run(
    count: number,
    frames: number,
    backend: 'cable' | 'island',
    dynamic: 'position+rotation' | 'all',
  ) {
    const life = { signal: new AbortController().signal }
    const canvas = document.createElement('canvas')
    Object.assign(canvas, { width: WIDTH, height: HEIGHT })
    document.body.replaceChildren(canvas)
    const gpu = cable.cable(canvas, life)
    const given =
      backend === 'cable'
        ? cable
        : {
            ...cable,
            addQuad: () => {},
            flush: () => {},
            drawParticles: () => {},
          }
    const view = renderer(gpu, { ...life, backend: given as typeof cable })
    const pixel = new ImageData(
      new Uint8ClampedArray([255, 255, 255, 255]),
      1,
      1,
    )
    const sparks = particles(texture(gpu, pixel), {
      capacity: count,
      blendMode: 'add',
      dynamicProperties:
        dynamic === 'all'
          ? {
              position: true,
              rotation: true,
              vertex: true,
              uvs: true,
              color: true,
            }
          : { position: true, rotation: true },
    })
    const [vx, vy, spin] = [
      new Float32Array(count),
      new Float32Array(count),
      new Float32Array(count),
    ]
    for (let i = 0; i < count; i++) {
      addParticle(sparks, {
        x: Math.random() * WIDTH,
        y: Math.random() * HEIGHT,
        scaleX: 3,
        scaleY: 3,
        anchorX: 0.5,
        anchorY: 0.5,
        tint: (Math.random() * 0xffffff) | 0,
        alpha: 0.5,
      })
      ;[vx[i], vy[i], spin[i]] = [
        Math.random() * 4 - 2,
        Math.random() * 4 - 2,
        Math.random() * 0.2 - 0.1,
      ]
    }
    const stage = group()
    add(stage, sparks, life)
    const update: number[] = []
    const drawn: number[] = []
    const total: number[] = []
    for (let frame = 0; frame < frames; frame++) {
      await new Promise(requestAnimationFrame)
      const start = performance.now()
      {
        // move every particle, bouncing off the edges, and turn it
        const { x, y, rotation } = sparks.columns
        for (let i = 0; i < count; i++) {
          x[i]! += vx[i]!
          y[i]! += vy[i]!
          rotation[i]! += spin[i]!
          if (x[i]! < 0 || x[i]! > WIDTH) vx[i] = -vx[i]!
          if (y[i]! < 0 || y[i]! > HEIGHT) vy[i] = -vy[i]!
        }
      }
      const moved = performance.now()
      clear(gpu, [0, 0, 0, 1])
      draw(view, stage)
      const end = performance.now()
      update.push(moved - start)
      drawn.push(end - moved)
      total.push(end - start)
    }
    const warm = (list: number[]) => list.slice(10) // the first frames compile and warm up
    return {
      update: spread(warm(update)),
      draw: spread(warm(drawn)),
      total: spread(warm(total)),
    }
  },
}
