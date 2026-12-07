import { straight } from '../color/css'
import type { EventsOptions } from '../line/events'
import type { ColorSource } from '../line/nodes'
import type { QuadBackend } from './backend'
import { draw } from './draw'
import { hitTestOf, mapPosition } from './hit-test'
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
    options: {
      signal: AbortSignal
      renderer: { resolution: number }
      onResize: (size: CanvasSize) => void
      resolution?: (devicePixelRatio: number) => number
    },
  ): void
}

/** The canvas's buffer in real pixels, and the density it was sized at: what `fitCanvas` tells `onResize`. */
export interface CanvasSize {
  readonly width: number
  readonly height: number
  readonly resolution: number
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
  /** What the canvas is cleared with, any `ColorSource`: when the scene is made, on each new size or density, and by `draw`. See-through by default, so `el`'s own background shows. */
  readonly background?: ColorSource
  /** Passed to `cable`: smooths the edges drawn straight to the canvas. */
  readonly antialias?: boolean
  /** Passed to `cable`: called when the browser takes the GPU away. */
  readonly onContextLost?: () => void
  /** Passed to `cable`: called when the GPU is back; remake what only the GPU held (a `generateTexture`). */
  readonly onContextRestored?: () => void
  /** Passed to `fitCanvas`: the density to draw at, from the display's (`devicePixelRatio` itself by default). */
  readonly resolution?: (devicePixelRatio: number) => number
  /** Passed to `fitCanvas`: called with the buffer's size and density on the first sizing and each change, after the scene clears the canvas with `background`, and with the scene itself: the first call comes while `scene` runs, before it returns. */
  readonly onResize?: (size: CanvasSize, scene: Scene<Gpu>) => void
}

/** What `scene` made, as plain values: each is what the steps by hand would have given. */
export interface Scene<Gpu> {
  readonly canvas: HTMLCanvasElement
  readonly gpu: Gpu
  readonly view: Renderer
  readonly stage: Group
  /**
   * Clears the canvas with `background` and draws `stage`: call it last in
   * your frame. With `layer`, draws only that layer's nodes, over what the
   * frame drew and uncleared (island's `draw` with `layer`): the stage,
   * then `draw({ layer: 'ui' })` on top.
   */
  readonly draw: (options?: { readonly layer?: string }) => void
}

/**
 * A scene filling `el`, in one call: the steps every page with a scene
 * writes, in this order. A canvas sized by CSS to fill `el` (give `el` a
 * size: `height: 100vh` for the whole window), a context on it
 * (`cable.cable`), a renderer, the canvas's buffer and the renderer's
 * resolution kept at its size on screen (`cable.fitCanvas`), the root
 * group and pointer events for it (`line.events`). The canvas shows
 * `background` from the start and after each new size or density, before
 * any draw: `fitCanvas`'s `onResize` clears it, then calls yours.
 * `resolution` goes to `fitCanvas` as it is. It starts no loop:
 * `draw` clears with `background` and draws the stage, called last in
 * your own ticker, so what the frame changed shows in that frame (then
 * `draw({ layer })` for a layer over it). cable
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
  const stage = group()
  const hitTest = hitTestOf(view) // curves hit as this renderer draws them
  line.events(canvas, stage, { signal, view: mapPosition(view), hitTest })
  const drawStage = ({ layer }: { readonly layer?: string } = {}) => {
    if (layer === undefined) cable.clear(gpu, background) // a layer goes over the frame the stage drew
    draw(view, stage, { layer })
  }
  // made before the canvas is fitted, so the caller's onResize is handed it
  // on the first call too, which comes before scene returns
  const made: Scene<Gpu> = { canvas, gpu, view, stage, draw: drawStage }
  // the background shows before the first draw (while pictures load), and
  // again after a new size or density, which blanks the canvas until the
  // next draw: fitCanvas calls onResize on its first sizing, now, and after
  // each change. Only the background: the stage is drawn by draw, in your
  // frame. Then the caller's own onResize, over the cleared canvas
  const onResize = (size: CanvasSize) => {
    cable.clear(gpu, background)
    options.onResize?.(size, made)
  }
  const { resolution } = options
  cable.fitCanvas(canvas, { signal, renderer: view, onResize, resolution })
  return made
}
