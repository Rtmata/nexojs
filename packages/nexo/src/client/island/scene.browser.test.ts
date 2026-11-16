/** `scene` in real engines: what one call sets up, read back from the page. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Browser, Page } from 'playwright'
import { glEngines, LAUNCH } from '../cable/gl.fixture'

const entry = new URL('./scene.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

const play = (page: Page, name: string) =>
  page.evaluate((name) => (window as any).sceneTest[name](), name)

for (const [name, launch, skip] of glEngines) {
  describe.skipIf(skip)(`scene in ${name}`, () => {
    let browser: Browser
    let page: Page

    beforeAll(async () => {
      browser = await launch()
      page = await browser.newPage()
      await page.setContent('<!doctype html><title>scene</title><body>')
      await page.addScriptTag({ content: code })
    }, LAUNCH)
    afterAll(async () => {
      await browser?.close()
    })

    test('a canvas filling the element, its buffer and resolution at the density, cleared with the background and drawn every frame', async () => {
      const shown = await play(page, 'shown')
      const density = shown.density
      expect(shown).toEqual({
        inEl: true,
        buffer: [Math.round(40 * density), Math.round(30 * density)],
        density,
        resolution: density,
        stage: 'group',
        corner: [255, 0, 0, 255],
        right: [0x10, 0x99, 0xbb, 255],
      })
    })

    test("the stage's events are wired to the canvas", async () => {
      await page.mouse.click(3, 3)
      expect(await play(page, 'taps')).toBe(1)
    })

    test('a colour that is not one throws at once', async () => {
      expect(await play(page, 'badBackground')).toContain('is not a colour')
    })

    test('its signal ends it: the context is freed and the canvas leaves the element', async () => {
      expect(await play(page, 'ended')).toEqual({ inEl: false, lost: true })
    })
  })
}
