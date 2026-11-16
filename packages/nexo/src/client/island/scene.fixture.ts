/** `scene` on a test page: a canvas in a div, drawn every frame by line's ticker. */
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
const made = scene(el, { cable, line, signal, background: '#1099bb' })
{
  // a red square in the corner that counts its taps
  const red = new ImageData(new Uint8ClampedArray([255, 0, 0, 255]), 1, 1)
  const square = sprite(texture(made.gpu, red), {
    width: 10,
    height: 10,
    eventMode: 'static',
  })
  add(made.stage, square, { signal })
  on(square, 'pointertap', () => taps++, { signal })
}

/** The next frame's pixels, read after the scene's own tick has drawn it. */
const drawn = () =>
  new Promise<number[][]>((done) => {
    const once = new AbortController()
    line.ticker(
      () => {
        once.abort()
        const { width } = made.canvas
        const at = (x: number, y: number) => [
          ...readPixels(made.gpu, { rect: { x, y, width: 1, height: 1 } }),
        ]
        done([at(0, 0), at(width - 1, 0)])
      },
      { signal: once.signal },
    )
  })

;(window as any).sceneTest = {
  async shown() {
    await new Promise((frame) => requestAnimationFrame(frame)) // the size observed first
    const [corner, right] = await drawn()
    return {
      inEl: made.canvas.parentElement === el,
      buffer: [made.canvas.width, made.canvas.height],
      density: devicePixelRatio,
      resolution: made.view.resolution,
      stage: made.stage.kind,
      corner,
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
