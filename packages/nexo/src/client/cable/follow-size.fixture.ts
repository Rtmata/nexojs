/**
 * fitCanvas with a worker, and followSize in it: the page keeps
 * measuring a canvas it transferred and posts the size; the worker sets
 * it on the OffscreenCanvas and on island's renderer. The same file runs
 * in both: in the worker it answers messages, on the page it gives
 * `followTest`.
 */
import { renderer, type Renderer } from '../island/renderer'
import { fitCanvas } from './fit-canvas'
import * as cable from './index'

if (typeof document === 'undefined') {
  // the worker: the canvas starts it; `read` asks what it has now
  let gpu: cable.Cable
  let view: Renderer
  self.addEventListener('message', ({ data }: MessageEvent) => {
    try {
      if (data?.canvas) {
        const { signal } = new AbortController()
        gpu = cable.cable(data.canvas, { signal })
        view = renderer(gpu, { signal, backend: cable })
        cable.followSize(gpu, self, { signal, renderer: view })
        self.postMessage({ ready: true })
      } else if (data === 'read') {
        const { width, height } = gpu.surface
        self.postMessage([width, height, view.resolution])
      }
    } catch (error) {
      self.postMessage({ error: (error as Error).message })
    }
  })
} else {
  /** The page's media queries, so a density change can be played (see fit-canvas.fixture.ts). */
  const queries: MediaQueryList[] = []
  const ask = window.matchMedia.bind(window)
  window.matchMedia = (query: string) => {
    const list = ask(query)
    queries.push(list)
    return list
  }
  let worker: Worker
  let canvas: HTMLCanvasElement
  /** The worker's answer to one message. */
  const answer = (message?: unknown) =>
    new Promise<any>((done) => {
      const once = ({ data }: MessageEvent) => {
        if (data?.type === 'cable:size') return // fitCanvas's own, on their way
        worker.removeEventListener('message', once)
        done(data)
      }
      worker.addEventListener('message', once)
      if (message !== undefined) worker.postMessage(message)
    })
  ;(window as any).followTest = {
    /** A 100 × 50 CSS canvas handed to a module worker, fitted from the page; what the worker says. */
    async start() {
      canvas = document.createElement('canvas')
      canvas.style.cssText = 'display:block;width:100px;height:50px'
      document.body.append(canvas)
      worker = new Worker('/scene.js', { type: 'module' })
      const offscreen = canvas.transferControlToOffscreen()
      const ready = answer()
      worker.postMessage({ canvas: offscreen }, [offscreen])
      fitCanvas(canvas, { signal: new AbortController().signal, worker })
      return ready
    },
    /** The OffscreenCanvas's size and the renderer's resolution, once the page had a frame to measure. */
    async read() {
      await new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      )
      return answer('read')
    },
    grow: () => (canvas.style.width = '150px'),
    density(ratio: number) {
      Object.defineProperty(window, 'devicePixelRatio', {
        value: ratio,
        configurable: true,
      })
      for (const list of queries.splice(0))
        list.dispatchEvent(new Event('change'))
    },
  }
}
