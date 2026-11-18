/** cacheAsTexture in real engines. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Browser, Page } from 'playwright'
import { glEngines } from '../cable/gl.fixture'

const entry = new URL('./cache.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

const play = (page: Page, name: string) =>
  page.evaluate((name) => (window as any).cacheTest[name](), name)

const RED = [255, 0, 0, 255]
const BLUE = [0, 0, 255, 255]
const BLACK = [0, 0, 0, 255]

for (const [name, launch, skip] of glEngines) {
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  let browser: Browser
  if (!skip) browser = await launch()
  describe.skipIf(skip)(`cacheAsTexture in ${name}`, () => {
    let page: Page

    beforeAll(async () => {
      page = await browser.newPage()
      await page.setContent('<!doctype html><title>cache</title>')
      await page.addScriptTag({ content: code })
    })
    afterAll(async () => {
      await browser?.close()
    })

    test('a cached group shows upright, the same on every draw, and a change inside after updateCacheTexture', async () => {
      const { first, again, stale, updated } = await play(page, 'upright')
      expect([first, again, stale]).toEqual([
        [RED, BLUE],
        [RED, BLUE],
        [RED, BLUE],
      ])
      expect(updated).toEqual([BLACK, BLUE])
    })

    test('its alpha fades the cached picture as one: the blue on top, half see-through', async () => {
      const [r, g, b, a] = await play(page, 'alphaOnce')
      expect([r, g, Math.abs(b - 128) <= 1, Math.abs(a - 128) <= 1]).toEqual([
        0,
        0,
        true,
        true,
      ])
    })
  })
}
