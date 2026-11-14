/** Particles in real engines: pixels where their columns say. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Browser, Page } from 'playwright'
import { glEngines, LAUNCH } from '../cable/gl.fixture'

const entry = new URL('./particles.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

const play = (page: Page, name: string) =>
  page.evaluate((name) => (window as any).particlesTest[name](), name)

const near = (got: number[], want: number[]) =>
  got.every((c, i) => Math.abs(c - want[i]!) <= 1)

for (const [name, launch, skip] of glEngines) {
  describe.skipIf(skip)(`particles in ${name}`, () => {
    let browser: Browser
    let page: Page

    beforeAll(async () => {
      browser = await launch()
      page = await browser.newPage()
      await page.setContent('<!doctype html><title>particles</title>')
      await page.addScriptTag({ content: code })
    }, LAUNCH)
    afterAll(async () => {
      await browser?.close()
    })

    test('each particle lands where its columns and the container put it, in its tint', async () => {
      expect(await play(page, 'placed')).toEqual({
        first: [255, 0, 0, 255],
        second: [0, 255, 0, 255],
        outside: [0, 0, 0, 255],
      })
    })

    test("a particle's alpha and the container's multiply its tint", async () => {
      expect(near(await play(page, 'tinted'), [0, 64, 0, 255])).toBe(true)
    })

    test('rotation and scale turn a particle around its anchor', async () => {
      expect(await play(page, 'turned')).toEqual({
        wide: [255, 255, 255, 255],
        tallGone: [0, 0, 0, 255],
      })
    })

    test('a particle shows its frame, and a changed column shows on the next draw', async () => {
      expect(await play(page, 'framed')).toEqual({
        before: [
          [0, 0, 255, 255],
          [0, 0, 0, 255],
        ],
        after: [
          [0, 0, 0, 255],
          [0, 0, 255, 255],
        ],
      })
    })

    test('the spiral picture draws', async () => {
      expect(await play(page, 'picture')).toBe(true)
      const picture = process.env.PARTICLES_PICTURE // a path, to look at the picture
      if (picture && name === 'chromium')
        await page.locator('canvas').last().screenshot({ path: picture }) // the canvas alone
    })
  })
}
