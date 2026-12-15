/** line's assets in real engines, served by the test at http://assets.test. */
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from 'bun:test'
import type { Browser, Page, Route } from 'playwright'
import { glEngines } from '../cable/gl.fixture'

const entry = new URL('./assets.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

const png = (base64: string) => ({
  contentType: 'image/png',
  body: Buffer.from(base64, 'base64'),
})
const json = (value: unknown) => ({
  contentType: 'application/json',
  body: JSON.stringify(value),
})

/** 1×1 red at alpha 128, and 2×1 red then blue, made byte by byte. */
const HALF_RED =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DQAAAEgQGALFXOsAAAAABJRU5ErkJggg=='
const STRIP =
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAADklEQVR4nGP4z8AAQv8BD/kD/YURmXYAAAAASUVORK5CYII='
/** The strip red then blue as a rotated atlas frame packs it: 1×2, red over blue. */
const TURNED =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAACCAIAAAAW4yFwAAAADUlEQVR42mP4zwAC/wEIAAH/Bs6pJQAAAABJRU5ErkJggg=='
const frame = (x: number) => ({ frame: { x, y: 0, w: 1, h: 1 } })

/** 2×1 red then blue as a vector; and one with no size of its own, only a viewBox. */
const svg = (body: string) => ({ contentType: 'image/svg+xml', body })
const TWO = `<svg xmlns="http://www.w3.org/2000/svg" width="2" height="1"><rect width="1" height="1" fill="red"/><rect x="1" width="1" height="1" fill="blue"/></svg>`
const UNSIZED = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 1"><rect width="2" height="1" fill="red"/></svg>`

const FILES: Record<string, { contentType: string; body: string | Buffer }> = {
  '/': {
    contentType: 'text/html',
    body: '<!doctype html><title>assets</title>',
  },
  '/half-red.png': png(HALF_RED),
  '/strip.png': png(STRIP),
  '/two.svg': svg(TWO),
  '/unsized.svg': svg(UNSIZED),
  '/sheets/hash.json': json({
    frames: { red: frame(0), blue: frame(1) },
    animations: { flash: ['blue', 'red'] },
    meta: { image: '../strip.png' },
  }),
  '/sheets/half.json': json({
    frames: { red: frame(0) },
    meta: { image: '../strip.png', scale: '0.5' },
  }),
  '/sheets/list.json': json({
    frames: [{ filename: 'blue', ...frame(1) }],
    meta: { image: '../strip.png' },
  }),
  '/fonts/strip.fnt': {
    contentType: 'text/plain',
    body: [
      'info face="Strip" size=1',
      'common lineHeight=1 base=1 scaleW=2 scaleH=1 pages=1',
      'page id=0 file="../strip.png"',
      'char id=114 x=0 y=0 width=1 height=1 xoffset=0 yoffset=0 xadvance=1',
      'char id=98 x=1 y=0 width=1 height=1 xoffset=0 yoffset=0 xadvance=1',
    ].join('\n'),
  },
  '/turned.png': png(TURNED),
  '/broken.png': { contentType: 'image/png', body: 'not a png' },
  '/broken.svg': svg('<svg xmlns="http://www.w3.org/2000/svg"><unclosed>'),
  '/sheets/rotated.json': json({
    frames: {
      strip: {
        frame: { x: 0, y: 0, w: 2, h: 1 },
        rotated: true,
        trimmed: true,
        spriteSourceSize: { x: 1, y: 0, w: 2, h: 1 },
        sourceSize: { w: 4, h: 1 },
      },
    },
    meta: { image: '../turned.png' },
  }),
}

let fetches: Record<string, number> = {}

function serve(route: Route) {
  const path = new URL(route.request().url()).pathname
  fetches[path] = (fetches[path] ?? 0) + 1
  const file = FILES[path]
  return file
    ? route.fulfill({ status: 200, ...file })
    : route.fulfill({ status: 404, body: '' })
}

const play = (page: Page, name: string) =>
  page.evaluate((name) => (window as any).assetsTest[name](), name)

for (const [name, launch, skip] of glEngines) {
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  let browser: Browser
  if (!skip) browser = await launch()
  describe.skipIf(skip)(`assets in ${name}`, () => {
    let page: Page

    beforeAll(async () => {
      page = await browser.newPage()
      await page.route('http://assets.test/**', serve)
      await page.goto('http://assets.test/')
      await page.addScriptTag({ content: code })
    })
    beforeEach(() => {
      fetches = {}
    })
    afterAll(async () => {
      await browser?.close()
    })

    test('loadImage decodes with alpha premultiplied: half-transparent red over black is half red', async () => {
      const { size, px } = await play(page, 'premultiplied')
      expect(size).toEqual([1, 1])
      expect(Math.abs(px[0] - 128)).toBeLessThanOrEqual(2)
      expect(px.slice(1)).toEqual([0, 0, 255])
    })

    test('an SVG is drawn into pixels at its own size, or at the size and resolution asked, sharp: no blend where red meets blue', async () => {
      expect(await play(page, 'svgSizes')).toEqual({
        own: [2, 1],
        resolution: [8, 4],
        // at 4 real pixels per CSS pixel, the vector is drawn there, not a 2-pixel picture stretched
        row: [
          [255, 0, 0, 255],
          [255, 0, 0, 255],
          [0, 0, 255, 255],
          [0, 0, 255, 255],
        ],
        widthOnly: [4, 2], // its shape kept, where Pixi's loadSvg keeps its own height: 4 × 1
        heightOnly: [6, 3],
        both: [4, 4],
        roundedUp: [3, 2], // 1.25 × 2 = 2.5 → 3
      })
    })

    test('an SVG with no size of its own is 300 × 150, as browsers size one; width and height size it', async () => {
      expect(await play(page, 'svgUnsized')).toEqual({
        own: [300, 150],
        sized: [6, 3],
      })
    })

    test('a picture of pixels is resized to the size asked, keeping its shape when one side is asked; another size is another bitmap in the cache', async () => {
      expect(await play(page, 'pngSized')).toEqual({
        size: [4, 2],
        own: [2, 1],
        apart: true,
        widthOnly: [4, 2],
        heightOnly: [6, 3],
        both: [4, 4],
      })
    })

    test('a size that is not a number above 0 throws at once', async () => {
      expect(await play(page, 'badSize')).toBe(
        "line: loadImage's resolution is 0; it's a number above 0, or left out for the image's own",
      )
    })

    test('the same URL in one cache is the same bitmap, fetched once', async () => {
      expect(await play(page, 'cached')).toBe(true)
      expect(fetches['/strip.png']).toBe(1)
    })

    test("a caller giving up doesn't cancel another caller's load", async () => {
      expect(await play(page, 'callerAbort')).toEqual(['AbortError', 2])
    })

    test('aborting the cache closes its images', async () => {
      expect(await play(page, 'cacheAbort')).toEqual([2, 0])
    })

    test('an atlas in either form, its image found next to it, its animations as frames', async () => {
      expect(await play(page, 'atlases')).toEqual({
        hash: { red: [0, 0, 1, 1], blue: [1, 0, 1, 1] },
        list: { blue: [1, 0, 1, 1] },
        animations: {
          flash: [
            [1, 0, 1, 1],
            [0, 0, 1, 1],
          ],
        },
        image: 2,
      })
    })

    test("a half-size sheet's frame (meta.scale 0.5), its resolution given to the texture, draws at the full-size sheet's size", async () => {
      const [R, K] = [
        [255, 0, 0, 255],
        [0, 0, 0, 255],
      ]
      expect(await play(page, 'halfSheet')).toEqual({
        resolution: 0.5,
        rows: [
          [R, R, K, K],
          [R, R, K, K],
          [K, K, K, K],
        ],
      })
    })

    test('a rotated, trimmed frame draws upright, in its place in its picture', async () => {
      expect(await play(page, 'rotated')).toEqual([
        [0, 0, 0, 255],
        [255, 0, 0, 255],
        [0, 0, 255, 255],
        [0, 0, 0, 255],
      ])
    })

    test("a pixel font's .fnt and its picture load, and bitmapText draws its pixels as they are, crisp", async () => {
      expect(await play(page, 'pixelFont')).toEqual({
        glyphs: ['r', 'b'],
        distanceRange: null,
        cached: true,
        // 'rb' twice its size: red then blue, with no blend where they meet
        row: [
          [255, 0, 0, 255],
          [255, 0, 0, 255],
          [0, 0, 255, 255],
          [0, 0, 255, 255],
        ],
      })
      expect(fetches['/fonts/strip.fnt']).toBe(1)
    })

    test("a font loaded without a cache closes its picture when the caller's signal aborts", async () => {
      expect(await play(page, 'fontWithoutCache')).toEqual([2, 0, true])
    })

    test('a missing file says what answered', async () => {
      expect(await play(page, 'missing')).toBe(
        'line: /missing.png answered 404',
      )
    })

    test("a file the browser can't decode says so, keeping the browser's error as its cause", async () => {
      expect(await play(page, 'undecodable')).toEqual([
        ['line: /broken.png is not an image the browser can decode', true],
        ["line: /broken.svg is an SVG the browser can't draw", true],
      ])
    })

    test('a resize that fails still closes the picture it decoded', async () => {
      expect(await play(page, 'resizeFails')).toBe(0)
    })

    test('a video asked for with a signal already aborted rejects at once, and fetches nothing', async () => {
      expect(await play(page, 'videoAlreadyAborted')).toBe('AbortError')
      expect(fetches['/never.mp4']).toBeUndefined()
    })

    test("a video that can't play says why, its error as the cause", async () => {
      expect(await play(page, 'videoMissing')).toEqual([true, true])
    })

    test('upload changes what a texture shows; another size is refused', async () => {
      expect(await play(page, 'uploaded')).toEqual({
        before: [255, 0, 0, 255],
        after: [0, 255, 0, 255],
        refused:
          'cable: upload got 2×2 pixels for a 1×1 texture; make a new texture for another size',
      })
    })

    // Only Chromium: a page-made test video needs MediaRecorder to give a webm
    // each engine can play back; WebKit and Firefox headless don't, reliably.
    test.if(name === 'chromium')(
      'a video loads and its frame uploads',
      async () => {
        expect(await play(page, 'video')).toEqual([8, 8, 8])
      },
      15_000,
    )
  })
}
