/** splitText in real engines. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Browser, Page } from 'playwright'
import { glEngines } from '../cable/gl.fixture'

const entry = new URL('./split-text.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

for (const [name, launch, skip] of glEngines) {
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  let browser: Browser
  if (!skip) browser = await launch()
  describe.skipIf(skip)(`splitText in ${name}`, () => {
    let page: Page

    beforeAll(async () => {
      page = await browser.newPage()
      await page.setContent('<!doctype html><title>split</title>')
      await page.addScriptTag({ content: code })
    })
    afterAll(async () => {
      await browser?.close()
    })

    test('a text split into characters looks as the whole did, its anchors set', async () => {
      const { lit, differ } = await page.evaluate(() =>
        (window as any).splitTest.sameAsWhole(),
      )
      expect(lit).toBeGreaterThan(200) // something was drawn
      expect(differ).toBe(0) // an edge may round a pixel apart, never more
    })

    test("each character is painted at the text's own resolution", async () => {
      const parts = await page.evaluate(() =>
        (window as any).splitTest.partsResolution(),
      )
      expect(parts).toEqual([2, 2, 2])
    })
  })
}
