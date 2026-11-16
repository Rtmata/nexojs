/**
 * An island scene drawn with cable on an OffscreenCanvas the page
 * transferred, frame by frame with line's ticker, and the pixels it reads
 * back: in a module worker (posted back), or on the page's own thread
 * (`workerScene`) where an engine gives workers no WebGL. One 16-pixel cell per part,
 * left to right: an image loaded with `loadImage` (red, then blue), a
 * green shape, yellow text, cyan bitmap text, red through glass's
 * grayscale, red through a soft mask that fades in from the left.
 */
import * as cable from '../cable/index'
import { clear, texture } from '../cable/index'
import { luma } from '../glass/index'
import { add, loadImage, ticker } from '../line/index'
import {
  bitmapFont,
  bitmapText,
  draw,
  fill,
  graphics,
  group,
  linearGradient,
  rect,
  renderer,
  sprite,
  svg,
  svgPath,
  text,
} from './index'
import { gradientPicture } from './fills'

/** The page's canvas is 6 cells of 16 × 16. */
const CELL = 16

/** Which frame is read: a few in, so the ticker really ran. */
const READ_ON = 3

/** In a worker, messages start it; on the page, the test calls the same scene. */
if (typeof document === 'undefined')
  self.onmessage = async ({ data }: MessageEvent<Ask>) => {
    try {
      if (data === 'ticks') self.postMessage(await ticks())
      else if (data === 'webgl2') self.postMessage(webgl2InWorkers())
      else if (data === 'fitCanvas') self.postMessage(fitCanvasRefusal())
      else if (data === 'svg') self.postMessage(svgInWorker())
      else if (data === 'gradient') self.postMessage(gradientInWorker())
      else if (data === 'svgImage') self.postMessage(await svgImageInWorker())
      else self.postMessage(await run(data.canvas))
    } catch (error) {
      self.postMessage({ error: (error as Error).message })
    }
  }
else (window as any).workerScene = run

type Ask =
  | 'ticks'
  | 'webgl2'
  | 'fitCanvas'
  | 'svg'
  | 'gradient'
  | 'svgImage'
  | { readonly canvas: OffscreenCanvas }

/** What line's loadImage says when an SVG reaches it in a worker, which has no Image to draw one. */
async function svgImageInWorker(): Promise<string> {
  const url =
    'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'
  return loadImage(url, { signal: new AbortController().signal }).then(
    () => 'no error',
    (error: Error) => error.message,
  )
}

/** Whether this engine gives a worker's OffscreenCanvas a WebGL2 context at all. */
const webgl2InWorkers = () => !!new OffscreenCanvas(1, 1).getContext('webgl2')

/** What cable's fitCanvas says in a worker, which has no page to measure. */
function fitCanvasRefusal(): string {
  const canvas = new OffscreenCanvas(1, 1) as unknown as HTMLCanvasElement // what a careless call would pass
  try {
    cable.fitCanvas(canvas, { signal: new AbortController().signal })
    return 'no error'
  } catch (error) {
    return (error as Error).message
  }
}

/** A gradient painted in a worker, as a renderer paints it there (on 2D: no WebGL needed): its first and last pixels. */
function gradientInWorker() {
  const canvas = gradientPicture(
    linearGradient({
      start: [0, 0],
      end: [1, 0],
      colorStops: [
        { offset: 0, color: 'red' },
        { offset: 1, color: [0, 0, 1] },
      ],
    }),
  )
  const pixels = canvas
    .getContext('2d')!
    .getImageData(0, 0, canvas.width, 1).data
  const last = (canvas.width - 1) * 4
  return {
    offscreen: canvas instanceof OffscreenCanvas,
    first: [...pixels.slice(0, 4)],
    last: [...pixels.slice(last, last + 4)],
  }
}

/** In a worker, svgPath reads a path's text; svg, which needs the page's DOMParser, says so. */
function svgInWorker() {
  const g = graphics()
  svgPath(g, 'M0 0 h4 v4 z')
  let refused = 'no error'
  try {
    svg(graphics(), '<svg xmlns="http://www.w3.org/2000/svg"/>')
  } catch (error) {
    refused = (error as Error).message
  }
  return { commands: g.path.length, refused }
}

/** line's ticker on the worker's own frames, no `source`: the `dt` of its first few ticks. */
function ticks(): Promise<number[]> {
  const stop = new AbortController()
  const seen: number[] = []
  return new Promise((resolve) =>
    ticker(
      ({ dt }) => {
        seen.push(dt)
        if (seen.length < READ_ON) return
        stop.abort()
        resolve(seen)
      },
      { signal: stop.signal },
    ),
  )
}

async function run(canvas: OffscreenCanvas) {
  const stop = new AbortController()
  const life = { signal: stop.signal }
  const gpu = cable.cable(canvas, life)
  const view = renderer(gpu, { ...life, backend: cable })
  const stage = group()
  const cell = (i: number) => ({ x: i * CELL, y: 0 })
  {
    // The image, fetched and decoded in the worker, stretched over the first cell
    const strip = await loadImage('/strip.png', life)
    const picture = texture(gpu, strip, { scaleMode: 'nearest' })
    add(stage, sprite(picture, { ...cell(0), width: CELL, height: CELL }), life)
  }
  {
    // A green shape
    const shape = graphics(cell(1))
    rect(shape, 0, 0, CELL, CELL)
    fill(shape, [0, 1, 0, 1])
    add(stage, shape, life)
  }
  const words = text('█', {
    ...cell(2),
    fontFamily: 'monospace',
    fontSize: CELL,
    fill: 'rgb(255, 255, 0)',
  })
  add(stage, words, life)
  const font = bitmapFont({ fontFamily: 'monospace', characters: '█', ...life })
  const glyphs = bitmapText(font, '█', {
    ...cell(3),
    fontSize: CELL,
    fill: 'rgb(0, 255, 255)',
  })
  add(stage, glyphs, life)
  {
    // Red through glass's grayscale
    const shape = graphics({ ...cell(4), filters: [luma()] })
    rect(shape, 0, 0, CELL, CELL)
    fill(shape, [1, 0, 0, 1])
    add(stage, shape, life)
  }
  {
    // Red through a soft mask: see-through on the left, opaque on the right
    const data = new Uint8ClampedArray(CELL * 4)
    for (let i = 0; i < CELL; i++)
      data.set([255, 255, 255, (i / (CELL - 1)) * 255], i * 4)
    const ramp = texture(gpu, new ImageData(data, CELL, 1))
    const node = sprite(ramp, { width: CELL, height: CELL })
    const shape = graphics({ ...cell(5), mask: { node, soft: true } })
    rect(shape, 0, 0, CELL, CELL)
    fill(shape, [1, 0, 0, 1])
    add(stage, shape, life)
  }

  return new Promise((resolve, reject) => {
    let frames = 0
    ticker(() => {
      try {
        frame()
      } catch (error) {
        stop.abort()
        reject(error) // the ticker would report it and go on: the page would wait forever
      }
    }, life)
    function frame() {
      clear(gpu, [0, 0, 0, 1])
      draw(view, stage)
      if (++frames < READ_ON) return
      const middle = (node: { x: number; width: number; height: number }) =>
        pixel(gpu.gl, node.x + node.width / 2, node.height / 2)
      resolve({
        frames,
        image: [pixel(gpu.gl, 4, 8), pixel(gpu.gl, 12, 8)],
        shape: pixel(gpu.gl, CELL + 8, 8),
        text: middle(words),
        bitmapText: middle(glyphs),
        filtered: pixel(gpu.gl, 4 * CELL + 8, 8),
        masked: [0, 8, 15].map((x) => pixel(gpu.gl, 5 * CELL + x, 8)[0]),
      })
      stop.abort()
    }
  })
}

/** The pixel at (x, y), counted from the top. */
function pixel(gl: WebGL2RenderingContext, x: number, y: number) {
  const out = new Uint8Array(4)
  const row = gl.drawingBufferHeight - 1 - Math.floor(y)
  gl.readPixels(Math.floor(x), row, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out)
  return [...out]
}
