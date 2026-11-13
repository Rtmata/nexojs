/** cable's batches in real engines: draw calls counted, pixels read back. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Browser, Page } from 'playwright'
import { glEngines, LAUNCH } from './gl.fixture'

const entry = new URL('./batch.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

const play = (page: Page, name: string) =>
  page.evaluate((name) => (window as any).batchTest[name](), name)

for (const [name, launch, skip] of glEngines) {
  describe.skipIf(skip)(`batches in ${name}`, () => {
    let browser: Browser
    let page: Page

    beforeAll(async () => {
      browser = await launch()
      page = await browser.newPage()
      await page.setContent(
        '<!doctype html><title>batch</title><body style="margin:0">',
      )
      await page.addScriptTag({ content: code })
    }, LAUNCH)
    afterAll(async () => {
      await browser?.close()
    })

    test('a thousand quads of one texture are one draw call, placed with y down', async () => {
      expect(await play(page, 'oneCall')).toEqual({
        calls: 1,
        inside: [255, 0, 0, 255],
        outside: [0, 0, 0, 255],
      })
    })

    test('one texture more than the units: two draw calls', async () => {
      expect((await play(page, 'manyTextures')).calls).toBe(2)
    })

    test('a full batch draws by itself', async () => {
      expect(await play(page, 'overflow')).toBe(3)
    })

    test('each quad keeps its texture, its part of it, and its tint', async () => {
      expect(await play(page, 'looks')).toEqual({
        blueHalf: [0, 0, 255, 255],
        tintedGreen: [0, 255, 0, 255],
      })
    })

    test('a batch takes its own fragment shader, and uniforms at flush', async () => {
      const [r, g, b, a] = await play(page, 'ownFragment')
      expect([r, g, b].every((c: number) => Math.abs(c - 128) <= 1)).toBe(true)
      expect(a).toBe(255)
    })

    test('4 000 quads in four textures are one draw call', async () => {
      expect(await play(page, 'picture')).toBe(1)
      const picture = process.env.BATCH_PICTURE // a path, to look at the picture
      if (picture && name === 'chromium')
        await page.locator('canvas').last().screenshot({ path: picture }) // the canvas alone
    })
  })
}
