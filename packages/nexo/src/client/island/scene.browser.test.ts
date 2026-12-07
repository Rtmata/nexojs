/** `scene` in real engines: what one call sets up, read back from the page. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Browser, Page } from 'playwright'
import { glEngines } from '../cable/gl.fixture'

const entry = new URL('./scene.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

const play = (page: Page, name: string) =>
  page.evaluate((name) => (window as any).sceneTest[name](), name)

for (const [name, launch, skip] of glEngines) {
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  let browser: Browser
  if (!skip) browser = await launch()
  describe.skipIf(skip)(`scene in ${name}`, () => {
    let page: Page

    beforeAll(async () => {
      page = await browser.newPage()
      await page.setContent('<!doctype html><title>scene</title><body>')
      await page.addScriptTag({ content: code })
    })
    afterAll(async () => {
      await browser?.close()
    })

    test('it starts no loop: frames go by and nothing is drawn until draw is called', async () => {
      expect(await play(page, 'idle')).toBe(0)
    })

    test('before any draw the canvas shows the background, not the stage, when made and after a new size', async () => {
      const shown = await play(page, 'beforeDraw')
      const background = [0x10, 0x99, 0xbb, 255]
      expect(shown).toEqual({
        made: background,
        width: Math.round(30 * (await page.evaluate(() => devicePixelRatio))),
        farCorner: background,
      })
    })

    test('a canvas filling the element, its buffer and resolution at the density; draw clears with the background and shows a change made before it in the same frame', async () => {
      const shown = await play(page, 'shown')
      const density = shown.density
      expect(shown).toEqual({
        inEl: true,
        buffer: [Math.round(40 * density), Math.round(30 * density)],
        density,
        resolution: density,
        stage: 'group',
        corner: [0x10, 0x99, 0xbb, 255], // the square left the corner in this frame, before draw
        moved: [255, 0, 0, 255],
        right: [0x10, 0x99, 0xbb, 255],
      })
    })

    test('the canvas has its size as soon as the scene is made: screenOf is right before any frame', async () => {
      const density = await page.evaluate(() => devicePixelRatio)
      expect(await play(page, 'atOnce')).toEqual({
        buffer: [Math.round(24 * density), Math.round(12 * density)],
        screen: { width: 24, height: 12 },
      })
    })

    test('a change of density alone (a zoom, another monitor) clears the canvas with the background, as a new size does', async () => {
      expect(await play(page, 'densityChange')).toEqual({
        width: 10,
        corner: [0x10, 0x99, 0xbb, 255],
      })
    })

    test("draw with a layer draws only that layer's nodes, over the stage's frame, uncleared", async () => {
      const [red, green, sky] = [
        [255, 0, 0, 255],
        [0, 255, 0, 255],
        [0x10, 0x99, 0xbb, 255],
      ]
      expect(await play(page, 'layered')).toEqual({
        stage: [red, sky], // the layer's node is left out of the stage
        layer: [red, green],
      })
    })

    test("resolution and onResize go to fitCanvas as they are: the canvas at the density resolution makes; the background is cleared before the caller's onResize runs, which is handed the scene even on its first call, inside scene", async () => {
      expect(await play(page, 'ownDensity')).toEqual({
        buffer: [30, 30],
        resolution: 3,
        told: [{ width: 30, height: 30, resolution: 3 }],
        order: ['clear', 'onResize'], // the first sizing, while scene runs
        handedTheScene: true,
        handedItsStage: true,
      })
    })

    test("the stage's events are wired to the canvas", async () => {
      await page.mouse.click(23, 3) // the square, moved to x 20, drawn there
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
