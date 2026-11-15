/**
 * glyph's `loadFont` in a module worker: it loads the test font from its
 * bytes, measures `iiii` with it on an `OffscreenCanvas` against the
 * serif fallback alone, aborts, and posts back what it saw.
 */
import { loadFont } from './load-font'

self.onmessage = async () => {
  try {
    const bytes = await (await fetch('/fonts/test.ttf')).arrayBuffer()
    const controller = new AbortController()
    await loadFont(
      { family: 'Worker Mono', files: [{ src: bytes }] },
      { signal: controller.signal },
    )
    const fonts = (self as unknown as { fonts: FontFaceSet }).fonts
    const context = new OffscreenCanvas(1, 1).getContext('2d')!
    const width = (font: string) => {
      context.font = font
      return context.measureText('iiii').width
    }
    const loaded = fonts.check('16px "Worker Mono"')
    const mono = width('16px "Worker Mono", serif')
    const serif = width('16px serif')
    controller.abort()
    const named = [...fonts].some(
      (face) => face.family.replace(/"/g, '') === 'Worker Mono',
    )
    self.postMessage({ loaded, wider: mono > serif, after: named })
  } catch (error) {
    self.postMessage({ error: (error as Error).message })
  }
}
