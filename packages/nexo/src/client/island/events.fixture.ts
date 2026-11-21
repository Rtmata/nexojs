/**
 * line's events on an island scene drawn with cable, for real pointer
 * input: a red square and a blue one, the red asking for a `pointer`
 * cursor. `start` sets the canvas up (its CSS size, its real size, the
 * renderer's resolution or pixelPerfect); what the handlers see goes in
 * `log`; `colorAt` says what is drawn under a CSS point, so a test checks
 * the event and the picture agree.
 */
import * as cable from '../cable/index'
import { clear, type Cable } from '../cable/index'
import {
  add,
  events,
  on,
  type SceneEvent,
  type SceneEventType,
} from '../line/index'
import {
  draw,
  fill,
  graphics,
  group,
  hitTest,
  mapPosition,
  rect,
  renderer,
  type Group,
  type Renderer,
  type RendererOptions,
} from './index'

interface Setup {
  /** On the page, in CSS pixels. */
  readonly css: readonly [number, number]
  /** The canvas's own pixels. */
  readonly real: readonly [number, number]
  readonly renderer?: Partial<RendererOptions<Cable>>
  /** Where the squares are, in scene pixels: `[x, y, size]`. */
  readonly red: readonly [number, number, number]
  readonly blue: readonly [number, number, number]
  /** A cursor the page writes on the canvas itself (its inline style), before events start. */
  readonly canvasCursor?: string
}

/** Every type the squares note. */
const TYPES: SceneEventType[] = [
  'pointerdown',
  'pointerup',
  'pointerupoutside',
  'pointercancel',
  'contextmenu',
  'pointerover',
  'pointerout',
  'pointerenter',
  'pointerleave',
  'click',
  'tap',
  'pointertap',
  'wheel',
]

let previous = new AbortController()
let drawn: { gpu: Cable; view: Renderer; stage: Group } | null = null
const log: string[] = []
/** The DOM's points of each pointerdown, as the scene event has them. */
const points: { client: readonly number[]; page: readonly number[] }[] = []
/** Whether the page saw the context menu prevented, after the scene's handler ran. */
let menuPrevented: boolean | null = null
let lastPointerId = -1
document.addEventListener('contextmenu', (event) => {
  menuPrevented = event.defaultPrevented
  event.preventDefault() // a test run never shows the real menu
})

function square(name: string, [x, y, size]: Setup['red'], color: number[]) {
  const shape = graphics({ x, y, eventMode: 'static' })
  rect(shape, 0, 0, size, size)
  fill(shape, color as [number, number, number, number])
  for (const type of TYPES)
    on(shape, type, (event) => void log.push(note(event, name)), {
      signal: previous.signal,
    })
  on(
    shape,
    'pointerdown',
    ({ client, page }) => void points.push({ client, page }),
    { signal: previous.signal },
  )
  return shape
}

function note(event: SceneEvent, name: string): string {
  if (event.type === 'wheel') {
    event.preventDefault() // the page must not scroll
    return `wheel:${name}:${event.deltaY}`
  }
  if (event.type === 'contextmenu') event.preventDefault() // the browser's menu stays shut
  return `${event.type}:${name}:${event.pointerType}`
}

;(window as any).eventsTest = {
  log,
  points,
  menuPrevented: () => menuPrevented,
  /** What the browser sends when it takes a pointer (a scroll, a system gesture): to the window, as a real one bubbles there. */
  cancel(pointerId: number) {
    document.querySelector('canvas')!.dispatchEvent(
      new PointerEvent('pointercancel', {
        pointerId,
        pointerType: 'mouse',
        button: -1,
        bubbles: true,
      }),
    )
  },
  /** The id the last pointerdown on the canvas had (each engine numbers its mouse its own way). */
  lastPointerId: () => lastPointerId,
  start(setup: Setup) {
    previous.abort()
    previous = new AbortController()
    log.length = 0
    points.length = 0
    menuPrevented = null
    document.querySelector('canvas')?.remove()
    const canvas = document.createElement('canvas')
    Object.assign(canvas, { width: setup.real[0], height: setup.real[1] })
    Object.assign(canvas.style, {
      display: 'block',
      width: `${setup.css[0]}px`,
      height: `${setup.css[1]}px`,
    })
    if (setup.canvasCursor) canvas.style.cursor = setup.canvasCursor
    document.body.prepend(canvas)
    canvas.addEventListener('pointerdown', (e) => (lastPointerId = e.pointerId))
    const signal = previous.signal
    const gpu = cable.cable(canvas, { signal })
    const view = renderer(gpu, { signal, backend: cable, ...setup.renderer })
    const stage = group()
    const red = square('red', setup.red, [1, 0, 0, 1])
    red.cursor = 'pointer'
    add(stage, red, { signal })
    add(stage, square('blue', setup.blue, [0, 0, 1, 1]), { signal })
    events(canvas, stage, { signal, view: mapPosition(view), hitTest })
    drawn = { gpu, view, stage }
  },
  /**
   * The colour drawn under a CSS point of the canvas: `red`, `blue` or
   * `none`. A new browser's first context is sometimes lost and given
   * back a moment later (Chromium does it on NVIDIA and in software):
   * nothing can be drawn until then, so it waits for it.
   */
  async colorAt(x: number, y: number): Promise<string> {
    const { gpu, view, stage } = drawn!
    if (gpu.gl.isContextLost())
      await new Promise((restored) =>
        gpu.surface.addEventListener('webglcontextrestored', restored, {
          once: true,
        }),
      )
    clear(gpu, [0, 0, 0, 1])
    draw(view, stage)
    const canvas = gpu.surface as HTMLCanvasElement
    const box = canvas.getBoundingClientRect()
    const real = [
      (x * canvas.width) / box.width,
      (y * canvas.height) / box.height,
    ]
    const out = new Uint8Array(4)
    const row = canvas.height - 1 - Math.floor(real[1]!)
    gpu.gl.readPixels(
      Math.floor(real[0]!),
      row,
      1,
      1,
      gpu.gl.RGBA,
      gpu.gl.UNSIGNED_BYTE,
      out,
    )
    return out[0]! > 200 ? 'red' : out[2]! > 200 ? 'blue' : 'none'
  },
  cursor: () => document.querySelector('canvas')!.style.cursor,
  touchAction: () => document.querySelector('canvas')!.style.touchAction,
  stop() {
    previous.abort()
  },
}
