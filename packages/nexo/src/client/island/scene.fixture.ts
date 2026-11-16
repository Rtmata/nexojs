/** `scene` on a test page: a canvas in a div, drawn when the page's own ticker calls its `draw`. */
import * as cable from '../cable/index'
import { readPixels, texture } from '../cable/index'
import * as line from '../line/index'
import { add, on } from '../line/index'
import { scene, sprite } from './index'

const controller = new AbortController()
const { signal } = controller
const el = Object.assign(document.createElement('div'), {
  style: 'position: absolute; left: 0; top: 0; width: 40px; height: 30px',
})
document.body.append(el)

let taps = 0
let clears = 0 // cable's clear, counted: scene draws only when told
const counted = {
  ...cable,
  clear: (...args: Parameters<typeof cable.clear>) => {
    clears++
    cable.clear(...args)
  },
}
const made = scene(el, { cable: counted, line, signal, background: '#1099bb' })
let square: ReturnType<typeof sprite>
{
  // a red square in the corner that counts its taps
  const red = new ImageData(new Uint8ClampedArray([255, 0, 0, 255]), 1, 1)
  square = sprite(texture(made.gpu, red), {
    width: 10,
    height: 10,
    eventMode: 'static',
  })
  add(made.stage, square, { signal })
  on(square, 'pointertap', () => taps++, { signal })
}

/** In the next frame: the square moved to `x`, then `draw`, then the pixels at the corner, at `x` and at the right edge. */
const drawn = (x: number) =>
  new Promise<number[][]>((done) => {
    const once = new AbortController()
    line.ticker(
      () => {
        once.abort()
        square.x = x
        made.draw()
        const { width } = made.canvas
        const at = (px: number) => [
          ...readPixels(made.gpu, {
            rect: { x: px, y: 0, width: 1, height: 1 },
          }),
        ]
        done([at(0), at(Math.round(x * made.view.resolution)), at(width - 1)])
      },
      { signal: once.signal },
    )
  })

const frame = () => new Promise((next) => requestAnimationFrame(next))

;(window as any).sceneTest = {
  /** Frames go by with no draw: nothing is cleared. */
  async idle() {
    await frame()
    await frame()
    return clears
  },
  async shown() {
    await frame() // the size observed first
    const [corner, moved, right] = await drawn(20)
    return {
      inEl: made.canvas.parentElement === el,
      buffer: [made.canvas.width, made.canvas.height],
      density: devicePixelRatio,
      resolution: made.view.resolution,
      stage: made.stage.kind,
      corner,
      moved,
      right,
    }
  },
  taps: () => taps,
  ended() {
    controller.abort()
    return {
      inEl: made.canvas.parentElement === el,
      lost: made.gpu.gl.isContextLost(),
    }
  },
  badBackground() {
    try {
      scene(el, { cable, line, signal, background: 'not a colour' })
      return 'no error'
    } catch (error) {
      return (error as Error).message
    }
  },
}
