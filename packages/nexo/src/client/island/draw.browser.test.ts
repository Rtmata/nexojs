/** island's scenes in real engines: pixels where the tree says. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Browser, Page } from 'playwright'
import { glEngines, LAUNCH } from '../cable/gl.fixture'

const entry = new URL('./draw.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

const play = (page: Page, name: string) =>
  page.evaluate((name) => (window as any).drawTest[name](), name)

for (const [name, launch, skip] of glEngines) {
  describe.skipIf(skip)(`scenes in ${name}`, () => {
    let browser: Browser
    let page: Page

    beforeAll(async () => {
      browser = await launch()
      page = await browser.newPage()
      await page.setContent('<!doctype html><title>scene</title>')
      await page.addScriptTag({ content: code })
    }, LAUNCH)
    afterAll(async () => {
      await browser?.close()
    })

    test("a sprite lands where its group's move and its own place put it", async () => {
      expect(await play(page, 'placed')).toEqual({
        inside: [255, 0, 0, 255],
        left: [0, 0, 0, 255],
      })
    })

    test('higher z draws on top, whatever the order added', async () => {
      expect(await play(page, 'order')).toEqual([0, 0, 255, 255])
    })

    test('alpha multiplies down the tree', async () => {
      const [r, g, b, a] = await play(page, 'alpha')
      expect([r, g, b].every((c: number) => Math.abs(c - 64) <= 1)).toBe(true)
      expect(a).toBe(255)
    })

    test('a hidden group draws nothing inside it', async () => {
      expect(await play(page, 'hidden')).toEqual([0, 0, 0, 255])
    })

    test('rotation turns around the pivot', async () => {
      expect(await play(page, 'turned')).toEqual({
        wide: [0, 255, 0, 255],
        tallGone: [0, 0, 0, 255],
      })
    })
  })
}
