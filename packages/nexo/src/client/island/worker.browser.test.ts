/**
 * The graphics modules on an OffscreenCanvas, in real engines: the page
 * transfers its canvas with `transferControlToOffscreen()`, and
 * `worker.fixture.ts` runs cable, line's loadImage and ticker, an island
 * scene and a glass filter on it, in a module worker and on the page's
 * own thread, and hands back the pixels it reads. Served by the test at
 * http://worker.test. Each engine runs once when the file loads: whether
 * its workers have WebGL2 decides what is skipped.
 */
import { describe, expect, test } from 'bun:test'
import type { Page, Route } from 'playwright'
import { glEngines } from '../cable/gl.fixture'

const entry = new URL('./worker.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'esm' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

/** 2×1 opaque red then blue, as line's assets test serves it. */
const STRIP =
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAADklEQVR4nGP4z8AAQv8BD/kD/YURmXYAAAAASUVORK5CYII='

const FILES: Record<string, { contentType: string; body: string | Buffer }> = {
  '/': {
    contentType: 'text/html',
    body: '<!doctype html><title>worker</title>',
  },
  '/scene.js': { contentType: 'text/javascript', body: code },
  '/strip.png': {
    contentType: 'image/png',
    body: Buffer.from(STRIP, 'base64'),
  },
}

function serve(route: Route) {
  const file = FILES[new URL(route.request().url()).pathname]
  return file
    ? route.fulfill({ status: 200, ...file })
    : route.fulfill({ status: 404, body: '' })
}

/** Asks a fresh module worker one thing; the canvas, if any, is the page's, transferred. */
const askWorker = (
  page: Page,
  ask:
    | 'ticks'
    | 'webgl2'
    | 'fitCanvas'
    | 'svg'
    | 'gradient'
    | 'svgImage'
    | 'scene',
) =>
  page.evaluate((ask) => {
    const worker = new Worker('/scene.js', { type: 'module' })
    return new Promise<any>((resolve) => {
      worker.onmessage = ({ data }) => (worker.terminate(), resolve(data))
      worker.onerror = (event) => resolve({ error: event.message })
      if (ask !== 'scene') return worker.postMessage(ask)
      const canvas = Object.assign(document.createElement('canvas'), {
        width: 6 * 16,
        height: 16,
      })
      const offscreen = canvas.transferControlToOffscreen()
      worker.postMessage({ canvas: offscreen }, [offscreen])
    })
  }, ask)

/** The same scene on the page's thread, on a transferred canvas. */
async function onPage(page: Page) {
  await page.addScriptTag({ url: '/scene.js', type: 'module' })
  await page.waitForFunction(() => (window as any).workerScene)
  return page.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), {
      width: 6 * 16,
      height: 16,
    })
    const offscreen = canvas.transferControlToOffscreen()
    return (window as any).workerScene(offscreen)
  })
}

/** Everything each engine is asked, in one launch. */
async function results(launch: (typeof glEngines)[number][1]) {
  const browser = await launch()
  try {
    const page = await browser.newPage()
    await page.route('http://worker.test/**', serve)
    await page.goto('http://worker.test/')
    const ticks: number[] = await askWorker(page, 'ticks')
    const webgl2: boolean = await askWorker(page, 'webgl2')
    const fitCanvas: string = await askWorker(page, 'fitCanvas')
    const svg = await askWorker(page, 'svg')
    const gradient = await askWorker(page, 'gradient')
    const svgImage: string = await askWorker(page, 'svgImage')
    const inWorker = await askWorker(page, 'scene')
    const scene = await onPage(page)
    return {
      ...{ ticks, webgl2, fitCanvas, svg, gradient, svgImage, inWorker },
      onPage: scene,
    }
  } finally {
    await browser.close()
  }
}

const near = (got: number[], want: number[]) =>
  got.every((v, i) => Math.abs(v - want[i]!) <= 3)
    ? true
    : `${got} is not ${want.map(Math.round)}`

/** What the scene must show, wherever it ran. */
function checkScene(got: any) {
  expect(got.error).toBeUndefined()
  expect(got.frames).toBe(3) // drawn by the ticker, read on its third frame
  expect(near(got.image[0], [255, 0, 0, 255])).toBe(true) // loadImage's strip: red,
  expect(near(got.image[1], [0, 0, 255, 255])).toBe(true) // then blue
  expect(near(got.shape, [0, 255, 0, 255])).toBe(true)
  expect(near(got.text, [255, 255, 0, 255])).toBe(true)
  expect(near(got.bitmapText, [0, 255, 255, 255])).toBe(true)
  expect(near(got.filtered, [76, 76, 76, 255])).toBe(true) // red's luma, 29.9 %
  expect(near(got.masked, [0, (8 / 15) * 255, 255])).toBe(true) // the ramp
}

for (const [name, launch, skip] of glEngines) {
  const got = skip ? null : await results(launch)
  const noWorkerGl = got !== null && !got.webgl2
  describe.skipIf(skip)(`graphics on an OffscreenCanvas in ${name}`, () => {
    test("line's ticker runs on a worker's own requestAnimationFrame, no source needed", () => {
      expect(got!.ticks).toHaveLength(3)
      expect(got!.ticks.every((dt) => dt > 0 && dt <= 40)).toBe(true)
    })

    test("cable's fitCanvas in a worker says it needs the page, and what to do", () => {
      expect(got!.fitCanvas).toBe(
        'cable: fitCanvas needs the page (ResizeObserver, matchMedia), not a worker; on the page, fitCanvas(canvas, { signal, worker }) measures the canvas and posts its size, and in the worker followSize(gpu, self, { signal }) sets it',
      )
    })

    test('in a worker, a gradient is painted on an OffscreenCanvas, CSS colours read', () => {
      const { offscreen, first, last } = got!.gradient
      expect(offscreen).toBe(true)
      expect(near(first, [255, 0, 0, 255])).toBe(true) // a pixel's middle is a little into the ramp
      expect(near(last, [0, 0, 255, 255])).toBe(true)
    })

    test('in a worker, svgPath reads a path; svg says it needs a page and what to use', () => {
      expect(got!.svg).toEqual({
        commands: 4,
        refused: 'island: svg needs a page: in a worker, use svgPath',
      })
    })

    test("in a worker, line's loadImage says an SVG needs the page, and what to do instead", () => {
      expect(got!.svgImage).toBe(
        'line: data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/> is an SVG, and a worker has no Image to draw one into pixels; load it with loadImage on the page and post the bitmap, or draw its paths as shapes with island\'s svgPath',
      )
    })

    test("on the page's thread: image, shape, text, bitmap text, filter and soft mask draw", () => {
      checkScene(got!.onPage)
    })

    // WebKit's Linux build gives a worker's OffscreenCanvas no WebGL at all
    // (2D only), as Safari before 17 did: the scene runs on the page there.
    test.skipIf(noWorkerGl)(
      `in a module worker: the same scene draws${noWorkerGl ? ` (skipped: ${name} gives no WebGL2 on an OffscreenCanvas in a worker)` : ''}`,
      () => {
        checkScene(got!.inWorker)
      },
    )

    test.if(noWorkerGl)(
      'where workers have no WebGL2, cable says so and where to run instead',
      () => {
        expect(got!.inWorker.error).toBe(
          "cable: this browser gives no WebGL2 context in a worker (some give a worker's OffscreenCanvas only 2D, as WebKit on Linux and Safari 16 do, or the canvas already has another kind); run cable on the page's thread, on the same OffscreenCanvas",
        )
      },
    )
  })
}
