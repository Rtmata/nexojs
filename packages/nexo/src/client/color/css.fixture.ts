/** The colour reader on a test page: CSS colours read by the browser itself. */
import { premultiplied, straight } from './css'

const bytes = (rgba: readonly number[]) => rgba.map((c) => Math.round(c * 255))

;(window as any).colorTest = {
  /** A named colour, a hex one and one with its own alpha, as bytes. */
  read() {
    return {
      named: bytes(straight('tomato', 'island')),
      hex: bytes(straight('#ff6347', 'island')),
      half: bytes(straight('rgb(255 99 71 / 50%)', 'island')),
      premultiplied: bytes(premultiplied('rgb(255 0 0 / 50%)', 'island')),
    }
  },
  /** Read twice: the second time is the first's own result, not a new reading. */
  cached() {
    return straight('teal', 'glass') === straight('teal', 'glass')
  },
  /** A text that isn't a colour. */
  wrong() {
    try {
      straight('nope', 'island')
      return 'read'
    } catch (error) {
      return (error as Error).message
    }
  },
}
