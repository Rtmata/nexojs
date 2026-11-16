import { straight } from '../color/css'
import type { EventsOptions } from '../line/events'
import type { ColorSource } from '../line/nodes'
import type { QuadBackend } from './backend'
import { draw } from './draw'
import { hitTest, mapPosition } from './hit-test'
import { group, type Group } from './nodes'
import { renderer, type Renderer } from './renderer'

/**
 * What `scene` needs from cable, as a value (`import * as cable from
 * '@nexoamigos/nexo/cable'`): what a renderer draws with, and how a
 * context is started on a canvas and the canvas kept at its size.
 */
export interface SceneCable<Gpu> extends QuadBackend<Gpu, any, any, any> {
  cable(
    canvas: HTMLCanvasElement,
    options: {
      signal: AbortSignal
      antialias?: boolean
      onContextLost?: () => void
      onContextRestored?: () => void
    },
  ): Gpu
  fitCanvas(
    canvas: HTMLCanvasElement,
    options: { signal: AbortSignal; renderer: { resolution: number } },
  ): void
}

/**
 * What `scene` needs from line, as a value (`import * as line from
 * '@nexoamigos/nexo/line'`): pointer events for the canvas.
 */
export interface SceneLine {
  events(canvas: HTMLCanvasElement, root: Group, options: EventsOptions): void
}

export interface SceneOptions<Gpu> {
  /** Ends it all: the events, the context, and the canvas leaves `el`. */
  readonly signal: AbortSignal
  readonly cable: SceneCable<Gpu>
  readonly line: SceneLine
  /** What the canvas is cleared with, any `ColorSource`: when the scene is made, on each new size, and by `draw`. See-through by default, so `el`'s own background shows. */
  readonly background?: ColorSource
  /** Passed to `cable`: smooths the edges drawn straight to the canvas. */
  readonly antialias?: boolean
  /** Passed to `cable`: called when the browser takes the GPU away. */
  readonly onContextLost?: () => void
  /** Passed to `cable`: called when the GPU is back; remake what only the GPU held (a `generateTexture`). */
  readonly onContextRestored?: () => void
}

/** What `scene` made, as plain values: each is what the steps by hand would have given. */
export interface Scene<Gpu> {
  readonly canvas: HTMLCanvasElement
  readonly gpu: Gpu
  readonly view: Renderer
  readonly stage: Group
  /** Clears the canvas with `background` and draws `stage`: call it last in your frame. */
  readonly draw: () => void
}

/**
 * A scene filling `el`, in one call: the steps every page with a scene
 * writes, in this order. A canvas sized by CSS to fill `el` (give `el` a
 * size: `height: 100vh` for the whole window), a context on it
 * (`cable.cable`), a renderer, the canvas's buffer and the renderer's
 * resolution kept at its size on screen (`cable.fitCanvas`), the root
 * group and pointer events for it (`line.events`). The canvas shows
 * `background` from the start and after each new size, before any draw.
 * It starts no loop:
 * `draw` clears with `background` and draws the stage, called last in
 * your own ticker, so what the frame changed shows in that frame. cable
 * and line come in as values: island imports neither.
 *
 *   import * as cable from '@nexoamigos/nexo/cable'
 *   import * as line from '@nexoamigos/nexo/line'
 *   const { gpu, stage, draw } = scene(document.body, { cable, line, signal, background: '#1099bb' })
 *   line.ticker(({ dt }) => { ship.rotation += 0.002 * dt; draw() }, { signal })
 */
export function scene<Gpu>(
  el: HTMLElement,
  options: SceneOptions<Gpu>,
): Scene<Gpu> {
  const { cable, line, signal } = options
  const background = straight(options.background ?? [0, 0, 0, 0], 'island') // a wrong colour throws now, not every frame
  const canvas = document.createElement('canvas')
  {
    // the canvas fills `el`, and leaves it when the scene ends
    canvas.style.cssText = 'display: block; width: 100%; height: 100%'
    el.append(canvas)
    signal.addEventListener('abort', () => canvas.remove(), { once: true })
  }
  const { antialias, onContextLost, onContextRestored } = options
  const context = { signal, antialias, onContextLost, onContextRestored }
  const gpu = cable.cable(canvas, context)
  const view = renderer(gpu, { signal, backend: cable })
  cable.fitCanvas(canvas, { signal, renderer: view })
  {
    // the background shows before the first draw (while pictures load), and
    // again after a new size, which blanks the canvas until the next draw.
    // Only the background: the stage is drawn by draw, in your frame. This
    // observer is made after fitCanvas's, and observers answer in the order
    // they were made, so the canvas has its new size when it is cleared
    cable.clear(gpu, background)
    const resized = new ResizeObserver(() => cable.clear(gpu, background))
    resized.observe(canvas)
    signal.addEventListener('abort', () => resized.disconnect(), {
      once: true,
    })
  }
  const stage = group()
  line.events(canvas, stage, { signal, view: mapPosition(view), hitTest })
  const drawStage = () => {
    cable.clear(gpu, background)
    draw(view, stage)
  }
  return { canvas, gpu, view, stage, draw: drawStage }
}
