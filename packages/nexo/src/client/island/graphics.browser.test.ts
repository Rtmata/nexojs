/** island's graphics in real engines: shapes where their paths say. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Browser, Page } from 'playwright'
import { glEngines, LAUNCH } from '../cable/gl.fixture'

const entry = new URL('./graphics.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

const play = (page: Page, name: string) =>
  page.evaluate((name) => (window as any).graphicsTest[name](), name)

for (const [name, launch, skip] of glEngines) {
  describe.skipIf(skip)(`graphics in ${name}`, () => {
    let browser: Browser
    let page: Page

    beforeAll(async () => {
      browser = await launch()
      page = await browser.newPage()
      await page.setContent(
        '<!doctype html><title>graphics</title><body style="margin:0">',
      )
      await page.addScriptTag({ content: code })
    }, LAUNCH)
    afterAll(async () => {
      await browser?.close()
    })

    test('a filled rectangle covers its area and nothing else', async () => {
      expect(await play(page, 'filledRect')).toEqual({
        inside: [255, 0, 0, 255],
        outside: [0, 0, 0, 255],
      })
    })

    test("a cut leaves the donut's hole empty", async () => {
      expect(await play(page, 'donut')).toEqual({
        hole: [0, 0, 0, 255],
        ring: [255, 0, 0, 255],
      })
    })

    test('a stroke draws its line as wide as asked', async () => {
      expect(await play(page, 'strokeLine')).toEqual({
        line: [255, 255, 255, 255],
        off: [0, 0, 0, 255],
      })
    })

    test('a shape and a sprite share one batch and keep zIndex order', async () => {
      expect(await play(page, 'sharedBatch')).toEqual({
        top: [0, 0, 255, 255],
        calls: 1,
      })
    })

    test('the graphics picture draws', async () => {
      expect(await play(page, 'picture')).toBe(true)
      const picture = process.env.GRAPHICS_PICTURE // a path, to look at the picture
      if (picture && name === 'chromium')
        await page.locator('canvas').last().screenshot({ path: picture }) // the canvas alone
    })
  })
}
