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
 * '@nexoamigos/nexo/line'`): pointer events for the canvas, and the
 * frame loop.
 */
export interface SceneLine {
  events(canvas: HTMLCanvasElement, root: Group, options: EventsOptions): void
  ticker(tick: () => void, options: { signal: AbortSignal }): void
}

export interface SceneOptions<Gpu> {
  /** Ends it all: the loop, the events, the context, and the canvas leaves `el`. */
  readonly signal: AbortSignal
  readonly cable: SceneCable<Gpu>
  readonly line: SceneLine
  /** What each frame is cleared with, any `ColorSource`: see-through by default, so `el`'s own background shows. */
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
}

/**
 * A scene filling `el`, drawn every frame, in one call: the steps every
 * page with a scene writes, in this order. A canvas sized by CSS to fill
 * `el` (give `el` a size: `height: 100vh` for the whole window), a
 * context on it (`cable.cable`), a renderer, the canvas's buffer and the
 * renderer's resolution kept at its size on screen (`cable.fitCanvas`),
 * the root group, pointer events for it (`line.events`) and a frame loop
 * that clears with `background` and draws the stage (`line.ticker`).
 * cable and line come in as values: island imports neither.
 *
 *   import * as cable from '@nexoamigos/nexo/cable'
 *   import * as line from '@nexoamigos/nexo/line'
 *   const { gpu, view, stage } = scene(document.body, { cable, line, signal, background: '#1099bb' })
 *
 * A ticker of your own, started after, runs after this one's draw in
 * each frame: what it changes shows on the next.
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
  const stage = group()
  line.events(canvas, stage, { signal, view: mapPosition(view), hitTest })
  line.ticker(
    () => {
      cable.clear(gpu, background)
      draw(view, stage)
    },
    { signal },
  )
  return { canvas, gpu, view, stage }
}
