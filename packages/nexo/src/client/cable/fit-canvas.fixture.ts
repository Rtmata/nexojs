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

/** The density rules a test asks for by name: a function can't cross into the page. */
const RULES: Record<string, (devicePixelRatio: number) => number> = {
  atLeastTwo: (dpr) => Math.max(dpr, 2),
  atMostTwo: (dpr) => Math.min(dpr, 2),
  zero: () => 0,
  notANumber: () => NaN,
  /** Right at a density of 2; at 3, a mistake: Infinity. */
  wrongAtThree: (dpr) => (dpr === 3 ? Infinity : dpr),
}

;(window as any).fitTest = {
  start(rule?: string, css = 'display:block;width:100px;height:50px') {
    const canvas = document.createElement('canvas')
    canvas.style.cssText = css
    document.body.append(canvas)
    ;(window as any).canvas = canvas
    ;(window as any).stop = new AbortController()
    ;(window as any).resized = []
    const onResize = (size: object) => (window as any).resized.push(size)
    const signal = (window as any).stop.signal
    const resolution = rule === undefined ? undefined : RULES[rule]
    fitCanvas(canvas, { signal, renderer: view, onResize, resolution })
  },
  /** What fitCanvas posts to a worker for a 100 × 50 canvas, under `rule`. */
  posted(rule: string) {
    const canvas = document.createElement('canvas')
    canvas.style.cssText = 'display:block;width:100px;height:50px'
    document.body.append(canvas)
    const messages: unknown[] = []
    const worker = { postMessage: (message: unknown) => messages.push(message) }
    const { signal } = new AbortController()
    fitCanvas(canvas, { signal, worker, resolution: RULES[rule] })
    return messages
  },
  /** The message fitCanvas throws under `rule`, or null when it doesn't. */
  thrown(rule: string) {
    try {
      ;(window as any).fitTest.start(rule)
      return null
    } catch (error) {
      return (error as Error).message
    }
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
  /** The buffer read in the same task as fitCanvas, for a canvas styled `css`. */
  startedBoxed(css: string) {
    ;(window as any).fitTest.start(undefined, css)
    return [(window as any).canvas.width, (window as any).canvas.height]
  },
  /** The buffer read in the same task as fitCanvas, for a canvas sized `width: 100%; height: 100%` in a box not shown (a tab still hidden). */
  startedHidden() {
    const hidden = document.createElement('div')
    hidden.style.display = 'none'
    document.body.append(hidden)
    const canvas = document.createElement('canvas')
    canvas.style.cssText = 'display:block;width:100%;height:100%'
    hidden.append(canvas)
    const { signal } = new AbortController()
    fitCanvas(canvas, { signal })
    return [canvas.width, canvas.height]
  },
  /** A browser zoom: the CSS width and the density change in one step; the buffer read in the same task, before any observer could answer. */
  zoom(ratio: number, width: string) {
    ;(window as any).canvas.style.width = width
    ;(window as any).fitTest.density(ratio)
    return (window as any).fitTest.size()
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
