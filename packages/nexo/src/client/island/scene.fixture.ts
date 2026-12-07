/** `scene` on a test page: a canvas in a div, drawn when the page's own ticker calls its `draw`. */
import * as cable from '../cable/index'
import { readPixels, texture } from '../cable/index'
import * as line from '../line/index'
import { add, on } from '../line/index'
import { group, scene, screenOf, sprite } from './index'

/**
 * Every media query the page asks for, so a density change can be
 * played: no engine changes `devicePixelRatio` and fires the query's
 * `change` while a test runs (as in cable's fitCanvas test).
 */
const queries: MediaQueryList[] = []
const ask = window.matchMedia.bind(window)
window.matchMedia = (query: string) => {
  const list = ask(query)
  queries.push(list)
  return list
}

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
  /** Frames go by with no draw and no new size: nothing is cleared. */
  async idle() {
    await frame() // the first size observed, and cleared for
    const before = clears
    await frame()
    await frame()
    return clears - before
  },
  /**
   * A scene of its own with a red square in its stage, never drawn: its
   * corner just after it is made, then, once its element grows, its new
   * buffer's width and its far corner, read in an observer made after the
   * scene's, so after its clear and before the page shows the frame.
   */
  beforeDraw() {
    const own = new AbortController()
    const box = Object.assign(document.createElement('div'), {
      style:
        'position: absolute; left: 0; top: 40px; width: 20px; height: 10px',
    })
    document.body.append(box)
    const made = scene(box, {
      cable,
      line,
      signal: own.signal,
      background: '#1099bb',
    })
    const red = new ImageData(new Uint8ClampedArray([255, 0, 0, 255]), 1, 1)
    add(made.stage, sprite(texture(made.gpu, red), { width: 50, height: 50 }), {
      signal: own.signal,
    })
    const at = (x: number) => [
      ...readPixels(made.gpu, { rect: { x, y: 0, width: 1, height: 1 } }),
    ]
    const made1 = at(0)
    return new Promise((done) => {
      let grown = false
      const after = new ResizeObserver(() => {
        if (!grown) {
          grown = true // the first size, observed: now a new one
          box.style.width = '30px'
          return
        }
        const width = made.canvas.width
        done({ made: made1, width, farCorner: at(width - 1) })
        own.abort()
        after.disconnect()
        box.remove()
      })
      after.observe(made.canvas)
    })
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
  /** A scene of its own, read in the task that made it: its buffer, and screenOf its view. */
  atOnce() {
    const own = new AbortController()
    const box = Object.assign(document.createElement('div'), {
      style:
        'position: absolute; left: 0; top: 60px; width: 24px; height: 12px',
    })
    document.body.append(box)
    const made = scene(box, { cable, line, signal: own.signal })
    const read = {
      buffer: [made.canvas.width, made.canvas.height],
      screen: screenOf(made.view),
    }
    own.abort()
    box.remove()
    return read
  },
  /** A scene of its own, never drawn, read after the display's density alone changes: its new buffer's width and its corner. */
  densityChange() {
    const own = new AbortController()
    const box = Object.assign(document.createElement('div'), {
      style:
        'position: absolute; left: 0; top: 80px; width: 10px; height: 10px',
    })
    document.body.append(box)
    const made = scene(box, {
      cable,
      line,
      signal: own.signal,
      background: '#1099bb',
    })
    const before = devicePixelRatio
    Object.defineProperty(window, 'devicePixelRatio', {
      value: before + 1,
      configurable: true,
    })
    for (const list of queries.splice(0))
      list.dispatchEvent(new Event('change'))
    const read = {
      width: made.canvas.width / (before + 1),
      corner: [
        ...readPixels(made.gpu, { rect: { x: 0, y: 0, width: 1, height: 1 } }),
      ],
    }
    Object.defineProperty(window, 'devicePixelRatio', {
      value: before,
      configurable: true,
    })
    own.abort()
    box.remove()
    return read
  },
  /**
   * A scene of its own: a red square in the stage and a green one beside
   * it in the 'ui' layer. The two corners after `draw()`, then after
   * `draw({ layer: 'ui' })`.
   */
  layered() {
    const own = new AbortController()
    const box = Object.assign(document.createElement('div'), {
      style:
        'position: absolute; left: 0; top: 100px; width: 20px; height: 10px',
    })
    document.body.append(box)
    const made = scene(box, {
      cable,
      line,
      signal: own.signal,
      background: '#1099bb',
    })
    const solid = (r: number, g: number) =>
      texture(
        made.gpu,
        new ImageData(new Uint8ClampedArray([r, g, 0, 255]), 1, 1),
      )
    const square = { width: 10, height: 10 }
    add(made.stage, sprite(solid(255, 0), square), { signal: own.signal })
    const ui = group({ layer: 'ui' })
    add(ui, sprite(solid(0, 255), { ...square, x: 10 }), { signal: own.signal })
    add(made.stage, ui, { signal: own.signal })
    const k = made.view.resolution
    const corners = () =>
      [0, 10 * k].map((x) => [
        ...readPixels(made.gpu, { rect: { x, y: 0, width: 1, height: 1 } }),
      ])
    made.draw()
    const stage = corners()
    made.draw({ layer: 'ui' })
    const layer = corners()
    own.abort()
    box.remove()
    return { stage, layer }
  },
  /**
   * A scene of its own drawing at 3 real pixels per CSS pixel, whatever
   * the display, with an onResize of its own: the buffer, the renderer's
   * resolution, what onResize was told, the order of the scene's clear
   * and the caller's onResize, and whether the scene onResize was handed
   * on its first call (inside scene) is the one scene gave back.
   */
  ownDensity() {
    const own = new AbortController()
    const box = Object.assign(document.createElement('div'), {
      style:
        'position: absolute; left: 0; top: 120px; width: 10px; height: 10px',
    })
    document.body.append(box)
    const told: unknown[] = []
    const order: string[] = []
    const handed: unknown[] = []
    const logged = {
      ...cable,
      clear: (...args: Parameters<typeof cable.clear>) => {
        order.push('clear')
        cable.clear(...args)
      },
    }
    const made = scene(box, {
      cable: logged,
      line,
      signal: own.signal,
      background: '#1099bb',
      resolution: () => 3,
      onResize: (size, made) => {
        told.push(size)
        order.push('onResize')
        handed.push(made)
      },
    })
    const read = {
      buffer: [made.canvas.width, made.canvas.height],
      resolution: made.view.resolution,
      told,
      order,
      handedTheScene: handed.length === 1 && handed[0] === made,
      handedItsStage:
        handed[0] !== undefined &&
        (handed[0] as typeof made).stage === made.stage,
    }
    own.abort()
    box.remove()
    return read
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
