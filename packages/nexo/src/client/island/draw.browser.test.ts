/** island's scenes in real engines: pixels where the tree says. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Browser, Page } from 'playwright'
import { glEngines } from '../cable/gl.fixture'

const entry = new URL('./draw.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

const play = (page: Page, name: string) =>
  page.evaluate((name) => (window as any).drawTest[name](), name)

for (const [name, launch, skip] of glEngines) {
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  let browser: Browser
  if (!skip) browser = await launch()
  describe.skipIf(skip)(`scenes in ${name}`, () => {
    let page: Page

    beforeAll(async () => {
      page = await browser.newPage()
      await page.setContent('<!doctype html><title>scene</title>')
      await page.addScriptTag({ content: code })
    })
    afterAll(async () => {
      await browser?.close()
    })

    test("a sprite lands where its group's move and its own place put it", async () => {
      expect(await play(page, 'placed')).toEqual({
        inside: [255, 0, 0, 255],
        left: [0, 0, 0, 255],
      })
    })

    test('higher zIndex draws on top, whatever the order added', async () => {
      expect(await play(page, 'order')).toEqual([0, 0, 255, 255])
    })

    test('alpha multiplies down the tree', async () => {
      const [r, g, b, a] = await play(page, 'alpha')
      expect([r, g, b].every((c: number) => Math.abs(c - 64) <= 1)).toBe(true)
      expect(a).toBe(255)
    })

    test("a group's tint reaches a sprite, text, bitmap text and particles (times each one's own); a generated texture keeps the node's", async () => {
      expect(await play(page, 'tinted')).toEqual({
        columns: [
          [255, 255, 0, 255],
          [255, 255, 0, 255],
          [255, 255, 0, 255],
          [0, 255, 0, 255], // cyan times yellow
        ],
        generated: [255, 0, 255, 255],
      })
    })

    test('a hidden group draws nothing inside it', async () => {
      expect(await play(page, 'hidden')).toEqual([0, 0, 0, 255])
    })

    test('a frame draws only its part of the texture', async () => {
      expect(await play(page, 'framed')).toEqual([0, 0, 255, 255])
    })

    test('a tiling repeats its texture, and its offset moves the pattern', async () => {
      expect(await play(page, 'tiled')).toEqual({
        before: [
          [255, 0, 0, 255],
          [0, 0, 255, 255],
        ],
        after: [0, 0, 255, 255],
      })
    })

    test('a nine-slice keeps its corners and stretches its middle', async () => {
      expect(await play(page, 'sliced')).toEqual({
        corner: [255, 0, 0, 255],
        middle: [0, 255, 0, 255],
        edge: [0, 255, 0, 255],
      })
    })

    test('the nine-slice picture draws', async () => {
      expect(await play(page, 'picture')).toBe(true)
      const picture = process.env.ISLAND_PICTURE // a path, to look at the picture
      if (picture && name === 'chromium')
        await page.locator('canvas').last().screenshot({ path: picture }) // the canvas alone
    })

    test('rotation turns around the anchor', async () => {
      expect(await play(page, 'turned')).toEqual({
        wide: [0, 255, 0, 255],
        tallGone: [0, 0, 0, 255],
      })
    })

    test('a group turns around its origin and stays where it is', async () => {
      expect(await play(page, 'aroundOrigin')).toEqual({
        standing: [0, 255, 0, 255],
        lyingGone: [0, 0, 0, 255],
      })
    })
  })
}
