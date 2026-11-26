/** prepare in real engines. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Browser, Page } from 'playwright'
import { glEngines } from '../cable/gl.fixture'

const entry = new URL('./prepare.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

for (const [name, launch, skip] of glEngines) {
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  let browser: Browser
  if (!skip) browser = await launch()
  describe.skipIf(skip)(`prepare in ${name}`, () => {
    let page: Page

    beforeAll(async () => {
      page = await browser.newPage()
      await page.setContent('<!doctype html><title>prepare</title>')
      await page.addScriptTag({ content: code })
    })
    afterAll(async () => {
      await browser?.close()
    })

    test('prepare makes the texts’ textures, the one off the canvas too, and draws nothing; the draw after makes none', async () => {
      const result = await page.evaluate(() =>
        (window as any).prepareTest.textAhead(),
      )
      expect(result).toEqual({ afterPrepare: 2, afterDraw: 2, untouched: true })
    })

    test('prepareInSteps makes it all over several steps; the draw after makes no texture and links no program', async () => {
      const result = await page.evaluate(() =>
        (window as any).prepareTest.stepsAhead(),
      )
      expect(result.steps).toBeGreaterThan(1)
      expect(result).toMatchObject({ newTextures: 0, newPrograms: 0 })
    })

    test("prepare compiles a tiling of a frame's shader; the draw after links no program", async () => {
      const result = await page.evaluate(() =>
        (window as any).prepareTest.tilingAhead(),
      )
      expect(result.afterPrepare).toBeGreaterThan(0)
      expect(result.newInDraw).toBe(0)
    })

    test('prepare compiles the shaders of filters, a soft mask and a blend mode; the draw after links no program', async () => {
      const result = await page.evaluate(() =>
        (window as any).prepareTest.filtersAhead(),
      )
      expect(result.afterPrepare).toBeGreaterThan(0)
      expect(result.newInDraw).toBe(0)
    })
  })
}
