/** island's blend modes and shape masks in real engines: pixels where they should be. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Browser, Page } from 'playwright'
import { glEngines } from '../cable/gl.fixture'

const entry = new URL('./blend-mask.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

const play = (page: Page, name: string) =>
  page.evaluate((name) => (window as any).blendMaskTest[name](), name)

const near = (value: number, expected: number) =>
  Math.abs(value - expected) <= 3

for (const [name, launch, skip] of glEngines) {
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  let browser: Browser
  if (!skip) browser = await launch()
  describe.skipIf(skip)(`blend modes and masks in ${name}`, () => {
    let page: Page

    beforeAll(async () => {
      page = await browser.newPage()
      await page.setContent(
        '<!doctype html><title>blend</title><body style="margin:0">',
      )
      await page.addScriptTag({ content: code })
    })
    afterAll(async () => {
      await browser?.close()
    })

    test('add: red and green make yellow', async () => {
      expect(await play(page, 'add')).toEqual([255, 255, 0, 255])
    })

    test('multiply darkens, screen lightens', async () => {
      expect(near((await play(page, 'multiply'))[0], 64)).toBe(true)
      expect(near((await play(page, 'screen'))[0], 191)).toBe(true)
    })

    test('erase cuts its shape out, to transparent', async () => {
      expect(await play(page, 'erase')).toEqual([0, 0, 0, 0])
    })

    test('a circle mask shows inside, hides outside; inverse the other way', async () => {
      expect(await play(page, 'circleMask')).toEqual([255, 0])
      expect(await play(page, 'inverseMask')).toEqual([0, 255])
    })

    test('nested masks show only where both do', async () => {
      expect(await play(page, 'nested')).toEqual([255, 0, 0])
    })

    test('masks work inside a framebuffer', async () => {
      expect(await play(page, 'inTarget')).toEqual([255, 0])
    })

    test('the blend and mask picture draws', async () => {
      expect(await play(page, 'picture')).toBe(true)
      const picture = process.env.MASK_PICTURE // a path, to look at the picture
      if (picture && name === 'chromium')
        await page.locator('canvas').last().screenshot({ path: picture }) // the canvas alone
    })
  })
}
