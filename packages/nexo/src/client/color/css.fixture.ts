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
  /** See-through colours keep their red, green and blue exactly, alpha 0 too. */
  seeThrough() {
    return {
      clear: straight('rgba(255, 94, 168, 0)', 'island'),
      faint: straight('rgb(255 94 168 / 0.32)', 'island'),
    }
  },
  /**
   * A colour outside the legacy forms (oklch, lab, color()), opaque and
   * see-through, beside the bytes this browser paints for it opaque.
   */
  wide() {
    const ctx = new OffscreenCanvas(1, 1).getContext('2d')!
    ctx.fillStyle = 'oklch(0.7 0.15 30)'
    ctx.fillRect(0, 0, 1, 1)
    const painted = [...ctx.getImageData(0, 0, 1, 1).data]
    return {
      painted,
      opaque: bytes(straight('oklch(0.7 0.15 30)', 'island')),
      half: straight('oklch(0.7 0.15 30 / 0.5)', 'island').map((c, i) =>
        i < 3 ? Math.round(c * 255) : c,
      ),
      clear: straight('lab(50 40 30 / 0)', 'island').map((c, i) =>
        i < 3 ? Math.round(c * 255) : c,
      ),
      labOpaque: bytes(straight('lab(50 40 30)', 'island')),
    }
  },
  /** Read twice: the second time is the first's own result, not a new reading. */
  cached() {
    return straight('teal', 'glass') === straight('teal', 'glass')
  },
  /** Many colours read once each: the first one is let go and read again. */
  bounded() {
    const first = straight('teal', 'glass')
    for (let i = 0; i < 1000; i++)
      straight(`rgb(${i % 256} 0 ${i >> 8})`, 'glass')
    return straight('teal', 'glass') !== first
  },
  /** A colour the canvas writes as '#010203', the reader's first probe. */
  nearBlack() {
    return bytes(straight('rgb(1, 2, 3)', 'island'))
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
