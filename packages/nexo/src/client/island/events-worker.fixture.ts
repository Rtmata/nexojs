/**
 * line's events for a scene drawn in a worker: the page transfers its
 * canvas and forwards its input with `forwardEvents`; the worker draws a
 * red square (cursor `pointer`) and reads `pointerMessages(self)` with the
 * same `events` call as on the page. What the square's handlers see is
 * posted back as `{ log }`; `{ ready }` once the worker listens, or
 * `{ error }`. One bundle, both halves: no `document` means the worker.
 */
import * as cable from '../cable/index'
import { clear } from '../cable/index'
import {
  add,
  events,
  forwardEvents,
  on,
  pointerMessages,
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
} from './index'

const TYPES: SceneEventType[] = [
  'pointerover',
  'pointerdown',
  'pointerup',
  'pointertap',
  'pointerout',
]

if (typeof document === 'undefined')
  self.addEventListener('message', ({ data }) => {
    if (data?.canvas) scene(data.canvas, data.resolution)
  })
else (window as any).startWorkerScene = startOnPage

/** The page's half: a canvas shown 200 × 100, `resolution` times the pixels, given to a worker. */
function startOnPage(resolution: number): Promise<unknown> {
  const canvas = document.createElement('canvas')
  Object.assign(canvas, { width: 200 * resolution, height: 100 * resolution })
  Object.assign(canvas.style, {
    display: 'block',
    width: '200px',
    height: '100px',
    cursor: 'crosshair', // the canvas's own, shown off every node
  })
  document.body.prepend(canvas)
  const worker = new Worker('/scene.js', { type: 'module' })
  const signal = new AbortController().signal
  forwardEvents(canvas, worker, { signal })
  const log: string[] = ((window as any).workerLog = [])
  return new Promise((resolve) => {
    worker.addEventListener('message', ({ data }) => {
      if (data?.log) log.push(data.log)
      if (data?.ready || data?.error) resolve(data)
    })
    const offscreen = canvas.transferControlToOffscreen()
    worker.postMessage({ canvas: offscreen, resolution }, [offscreen])
  })
}

/** The worker's half: the scene, drawn once, and its events. */
function scene(canvas: OffscreenCanvas, resolution: number) {
  try {
    const signal = new AbortController().signal
    const gpu = cable.cable(canvas, { signal })
    const view = renderer(gpu, { signal, backend: cable, resolution })
    const stage = group()
    const red = graphics({
      x: 20,
      y: 20,
      eventMode: 'static',
      cursor: 'pointer',
    })
    rect(red, 0, 0, 40, 40)
    fill(red, [1, 0, 0, 1])
    add(stage, red, { signal })
    for (const type of TYPES)
      on(
        red,
        type,
        (e) =>
          self.postMessage({ log: `${e.type}:${e.pointerType}:${e.global}` }),
        { signal },
      )
    clear(gpu, [0, 0, 0, 1])
    draw(view, stage)
    events(pointerMessages(self), stage, {
      signal,
      view: mapPosition(view),
      hitTest,
    })
    self.postMessage({ ready: true })
  } catch (error) {
    self.postMessage({ error: (error as Error).message })
  }
}
