/** fitCanvas on a test page: a canvas sized by CSS, its buffer read back. */
import { renderer } from '../island/renderer'
import { fitCanvas } from './fit-canvas'

/**
 * Every media query the page asks for, so a density change can be
 * played: no engine changes `devicePixelRatio` while a test runs and
 * fires the query's `change` (Chromium's CDP override changes the ratio
 * and fires nothing headless; WebKit and Firefox have no override).
 */
const queries: MediaQueryList[] = []
const ask = window.matchMedia.bind(window)
window.matchMedia = (query: string) => {
  const list = ask(query)
  queries.push(list)
  return list
}

/** island's own renderer, with no GPU: fitCanvas only writes its `resolution`. */
const view = renderer(null, {
  signal: new AbortController().signal,
  backend: {} as never,
})

;(window as any).fitTest = {
  start() {
    const canvas = document.createElement('canvas')
    canvas.style.cssText = 'display:block;width:100px;height:50px'
    document.body.append(canvas)
    ;(window as any).canvas = canvas
    ;(window as any).stop = new AbortController()
    ;(window as any).resized = []
    const onResize = (size: object) => (window as any).resized.push(size)
    const signal = (window as any).stop.signal
    fitCanvas(canvas, { signal, renderer: view, onResize })
  },
  /** What onResize was called with so far. */
  resized: () => (window as any).resized,
  /** The buffer and resolution read in the same task as fitCanvas, before any observer could answer. */
  startedSize() {
    ;(window as any).fitTest.start()
    return [
      (window as any).canvas.width,
      (window as any).canvas.height,
      view.resolution,
    ]
  },
  size: () => [(window as any).canvas.width, (window as any).canvas.height],
  resolution: () => view.resolution,
  grow: () => ((window as any).canvas.style.width = '150px'),
  /** The display's density becomes `ratio`, as a zoom or another monitor would make it. */
  density(ratio: number) {
    Object.defineProperty(window, 'devicePixelRatio', {
      value: ratio,
      configurable: true,
    })
    for (const list of queries.splice(0))
      list.dispatchEvent(new Event('change'))
  },
}
