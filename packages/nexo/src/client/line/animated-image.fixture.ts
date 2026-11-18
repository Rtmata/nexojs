/**
 * line's loadAnimatedImage on a test page, built by Bun as a classic
 * script. Each scenario returns what it read back, as plain values.
 */
import { assets, loadAnimatedImage } from './index'

/** The colour at the middle of each frame's rectangle in the picture. */
function coloursOf(image: ImageBitmap, frames: readonly (readonly number[])[]) {
  const canvas = new OffscreenCanvas(image.width, image.height)
  const context = canvas.getContext('2d')!
  context.drawImage(image, 0, 0)
  return frames.map(([x, y, width, height]) => {
    const at = [x! + Math.floor(width! / 2), y! + Math.floor(height! / 2)]
    return [...context.getImageData(at[0]!, at[1]!, 1, 1).data]
  })
}

function caught(error: unknown): string {
  return (error as Error).message
}

const scenarios = {
  /** An animated image's frames, laid out in one picture, each with its ms. */
  loaded: async (url: string) => {
    const { signal } = new AbortController()
    const { image, frames, durations } = await loadAnimatedImage(url, {
      signal,
    })
    // beside each frame, a pixel of its own edge: right of red, left and
    // right of green (red and blue's neighbour), above blue
    const at = (x: number, y: number) => [x, y, 1, 1] as const
    return {
      size: [image.width, image.height],
      frames,
      durations,
      colours: coloursOf(image, frames),
      ...(frames.length === 3 && {
        borders: coloursOf(image, [at(5, 1), at(6, 1), at(11, 2), at(1, 4)]),
      }),
    }
  },

  /** Loaded twice through one cache: the same result, loaded once. */
  cached: async (url: string) => {
    const { signal } = new AbortController()
    const cache = assets({ signal })
    const [a, b] = await Promise.all([
      loadAnimatedImage(url, { signal, cache }),
      loadAnimatedImage(url, { signal, cache }),
    ])
    return a === b
  },

  /** What a failure says. */
  failure: async (url: string) => {
    try {
      await loadAnimatedImage(url, { signal: new AbortController().signal })
      return 'no error'
    } catch (error) {
      return caught(error)
    }
  },

  /** Given up on while it loads: the caller's reason, nothing kept. */
  aborted: async (url: string) => {
    const stop = new AbortController()
    const loading = loadAnimatedImage(url, { signal: stop.signal })
    stop.abort(new Error('gone'))
    try {
      await loading
      return 'no error'
    } catch (error) {
      return caught(error)
    }
  },
}

;(window as any).animatedTest = scenarios
