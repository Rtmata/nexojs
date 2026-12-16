/**
 * line's loadAnimatedImage in real engines, served by the test at
 * https://animated.test (the browser's ImageDecoder is only in a secure
 * context), and once at http:// to see what it says without one.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Browser, Page, Route } from 'playwright'
import { glEngines } from '../cable/gl.fixture'

const entry = new URL('./animated-image.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

/** Three 4 × 2 frames, red, green, blue; the GIF's last ms are 0, 50, 80, the others' 30, 50, 80. */
const fixture = async (name: string, contentType: string) => ({
  contentType,
  body: Buffer.from(
    await Bun.file(new URL(`./${name}`, import.meta.url)).arrayBuffer(),
  ),
})
const FILES: Record<string, { contentType: string; body: string | Buffer }> = {
  '/': {
    contentType: 'text/html',
    body: '<!doctype html><title>animated</title>',
  },
  '/rgb.gif': await fixture('rgb.fixture.gif', 'image/gif'),
  '/rgb.webp': await fixture('rgb.fixture.webp', 'image/webp'),
  '/rgb.png': await fixture('rgb.fixture.png', 'image/png'),
  '/notes.txt': { contentType: 'text/plain', body: 'not a picture' },
}

function serve(route: Route) {
  const file = FILES[new URL(route.request().url()).pathname]
  return file
    ? route.fulfill({ status: 200, ...file })
    : route.fulfill({ status: 404, body: '' })
}

const play = (page: Page, name: string, url: string) =>
  page.evaluate(([name, url]) => (window as any).animatedTest[name](url), [
    name,
    url,
  ] as const)

const RED = [255, 0, 0, 255]
const GREEN = [0, 255, 0, 255]
const BLUE = [0, 0, 255, 255]

for (const [name, launch, skip] of glEngines) {
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  let browser: Browser
  if (!skip) browser = await launch()
  describe.skipIf(skip)(`loadAnimatedImage in ${name}`, () => {
    let page: Page

    beforeAll(async () => {
      page = await browser.newPage()
      await page.route('**/*', serve)
      await page.goto('https://animated.test/')
      await page.addScriptTag({ content: code })
    })
    afterAll(async () => {
      await browser?.close()
    })

    test("a GIF's frames in one picture, two columns of two, each with its ms and a border of its own edge; 10 ms or less shows for 100, as browsers show it", async () => {
      expect(await play(page, 'loaded', '/rgb.gif')).toEqual({
        size: [12, 8],
        frames: [
          [1, 1, 4, 2],
          [7, 1, 4, 2],
          [1, 5, 4, 2],
        ],
        durations: [100, 50, 80],
        colours: [RED, GREEN, BLUE],
        borders: [RED, GREEN, GREEN, BLUE],
      })
    })

    for (const [kind, url] of [
      ['an animated WebP', '/rgb.webp'],
      ['an animated PNG', '/rgb.png'],
    ] as const)
      test(`${kind} the same way`, async () => {
        expect(await play(page, 'loaded', url)).toMatchObject({
          frames: [
            [1, 1, 4, 2],
            [7, 1, 4, 2],
            [1, 5, 4, 2],
          ],
          durations: [30, 50, 80],
          colours: [RED, GREEN, BLUE],
        })
      })

    test('one cache loads it once', async () => {
      expect(await play(page, 'cached', '/rgb.gif')).toBe(true)
    })

    test('what is not an animated image says so', async () => {
      expect(await play(page, 'failure', '/notes.txt')).toBe(
        "line: /notes.txt is text/plain, not an image this browser's ImageDecoder reads (an animated GIF, WebP or PNG)",
      )
      expect(await play(page, 'failure', '/missing.gif')).toBe(
        'line: /missing.gif answered 404',
      )
    })

    test("given up on while it loads, it throws the caller's reason", async () => {
      expect(await play(page, 'aborted', '/rgb.gif')).toBe('gone')
    })

    test('without a secure context, it says what it needs', async () => {
      const plain = await browser.newPage()
      try {
        await plain.route('**/*', serve)
        await plain.goto('http://animated.test/')
        await plain.addScriptTag({ content: code })
        expect(await play(plain, 'failure', '/rgb.gif')).toBe(
          "line: loadAnimatedImage needs the browser's ImageDecoder, which a page has only in a secure context (https or localhost), and Safari from 27.3; /rgb.gif can't be read here",
        )
      } finally {
        await plain.close()
      }
    })
  })
}
