/** fitCanvas on a test page: a canvas sized by CSS, its buffer read back. */
import { fitCanvas } from './fit-canvas'

;(window as any).fitTest = {
  start() {
    const canvas = document.createElement('canvas')
    canvas.style.cssText = 'display:block;width:100px;height:50px'
    document.body.append(canvas)
    ;(window as any).canvas = canvas
    ;(window as any).stop = new AbortController()
    fitCanvas(canvas, { signal: (window as any).stop.signal })
  },
  size: () => [(window as any).canvas.width, (window as any).canvas.height],
  grow: () => ((window as any).canvas.style.width = '150px'),
}
