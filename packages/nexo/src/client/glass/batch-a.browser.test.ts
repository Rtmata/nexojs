/** glass's batch a of pixi-filters ports in real engines, drawn by island with cable: each does its job. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Browser, Page } from 'playwright'
import { glEngines } from '../cable/gl.fixture'

const entry = new URL('./batch-a.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

const play = (page: Page, name: string, ...args: unknown[]) =>
  page.evaluate(
    ([name, args]) =>
      (window as any).glassTest[name as string](...(args as unknown[])),
    [name, args] as const,
  )

const near = (a: readonly number[], b: readonly number[], by = 2) =>
  a.every((value, i) => Math.abs(value - b[i]!) <= by)

const ORANGE = [200, 100, 50, 255]

for (const [name, launch, skip] of glEngines) {
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  let browser: Browser
  if (!skip) browser = await launch()
  describe.skipIf(skip)(`glass batch a in ${name}`, () => {
    let page: Page

    beforeAll(async () => {
      page = await browser.newPage()
      await page.setContent(
        '<!doctype html><title>glass</title><body style="margin:0">',
      )
      await page.addScriptTag({ content: code })
    })
    afterAll(async () => {
      await browser?.close()
    })

    test('adjustment at its defaults leaves the colour; saturation 0 greys it, brightness 0.5 halves it', async () => {
      expect(near(await play(page, 'adjusted', {}), ORANGE, 1)).toBe(true)
      const [r, g, b] = await play(page, 'adjusted', { saturation: 0 })
      expect(near([g, b], [r, r], 1)).toBe(true)
      const dim = await play(page, 'adjusted', { brightness: 0.5 })
      expect(near(dim, [100, 50, 25, 255], 1)).toBe(true)
    })

    test("ascii draws a dark cell's '.' upright: one pixel, 2 across and 4 down from the cell's top left, as Pixi", async () => {
      expect(await play(page, 'asciiCell')).toEqual([[2, 4]])
    })

    test("ascii draws in the picture's colours, or in a CSS colour given", async () => {
      const [own, lime] = await play(page, 'asciiColours')
      expect(own).toEqual([255, 255, 255, 255])
      expect(lime).toEqual([0, 255, 0, 255])
    })

    test('bevel lights the top-left edge and shades the bottom-right; alphas 0 leave the grey', async () => {
      const [topLeft, middle, bottomRight] = await play(page, 'bevelled', {})
      expect(middle).toEqual([128, 128, 128, 255])
      expect(topLeft[0]).toBeGreaterThan(180)
      expect(bottomRight[0]).toBeLessThan(80)
      const flat = await play(page, 'bevelled', {
        lightAlpha: 0,
        shadowAlpha: 0,
      })
      expect(flat).toEqual(Array(3).fill([128, 128, 128, 255]))
    })

    test("bevel leaves a see-through colour as it is when its alphas are 0 (pixi-filters' multiplies by the alpha twice and darkens it)", async () => {
      const [, middle] = await play(
        page,
        'bevelled',
        { lightAlpha: 0, shadowAlpha: 0 },
        [255, 255, 255, 128],
      )
      expect(near(middle, [128, 128, 128, 255], 1)).toBe(true)
    })

    test('bulge-pinch with strength 0 moves nothing', async () => {
      const [plain, moved] = await play(page, 'bulged', { strength: 0 })
      expect(moved).toEqual(plain)
    })

    test('a bulge with no centre given swells the middle of the sprite: only its middle rows move', async () => {
      const [plain, moved] = await play(page, 'bulged', { radius: 4 })
      const changed = plain.flatMap((v: number, i: number) =>
        Math.abs(moved[i] - v) > 2 ? [i] : [],
      )
      expect(changed.length).toBeGreaterThan(0)
      expect(changed.every((i: number) => i >= 6 && i <= 14)).toBe(true)
    })

    test('a bulge centred 5 scene pixels down the 20-pixel sprite (from the top, as Pixi) moves only the top rows', async () => {
      const [plain, moved] = await play(page, 'bulged', {
        center: [10, 5],
        radius: 4,
      })
      const changed = plain.flatMap((v: number, i: number) =>
        Math.abs(moved[i] - v) > 2 ? [i] : [],
      )
      expect(changed.length).toBeGreaterThan(0)
      expect(changed.every((i: number) => i >= 1 && i <= 9)).toBe(true)
    })

    test('color-gradient runs red to blue left to right by default, top to bottom at π (180°)', async () => {
      const [left, right] = await play(page, 'gradient', {})
      expect(left[0]).toBeGreaterThan(200)
      expect(right[2]).toBeGreaterThan(200)
      const [, , top, bottom] = await play(page, 'gradient', { angle: Math.PI })
      expect(top[0]).toBeGreaterThan(200)
      expect(bottom[2]).toBeGreaterThan(200)
    })

    test("color-gradient in bands draws the first stop where the band's middle falls before it (pixi-filters' finds no stop there)", async () => {
      const row = await play(page, 'gradientRow', {
        stops: [
          { offset: 0.3, color: 'red', alpha: 1 },
          { offset: 0.4, color: 'blue', alpha: 1 },
        ],
        maxColors: 2,
      })
      expect(row.slice(6, 8)).toEqual([
        [255, 0, 0, 255],
        [255, 0, 0, 255],
      ])
    })

    test('color-gradient with alpha 0 leaves the picture', async () => {
      const pixels = await play(page, 'gradient', { alpha: 0 })
      expect(pixels).toEqual(Array(4).fill([255, 255, 255, 255]))
    })

    test('color-map through the identity table leaves the colour; a table that turns green over turns it, as Pixi reads tables', async () => {
      expect(near(await play(page, 'mapped', 'identity'), ORANGE)).toBe(true)
      expect(
        near(await play(page, 'mapped', 'greenOver'), [200, 155, 50, 255]),
      ).toBe(true)
    })

    test("color-map through the identity table leaves a see-through colour as it is (pixi-filters' brightens it)", async () => {
      const red = await play(page, 'mapped', 'identity', [255, 0, 0, 128])
      expect(near(red, [128, 0, 0, 255], 1)).toBe(true)
    })

    test('color-overlay at alpha 0 leaves the colour; at 1 it is the colour, 0xRRGGBB or CSS', async () => {
      expect(await play(page, 'overlaid', 0, 0)).toEqual(ORANGE)
      expect(await play(page, 'overlaid', 1, 0)).toEqual([0, 255, 0, 255])
      expect(await play(page, 'overlaid', 1, 1)).toEqual([0, 255, 0, 255])
    })

    test('color-replace leaves a colour far from the original; replaces one within tolerance', async () => {
      expect(await play(page, 'replaced', 0xff0000, 0.4)).toEqual(ORANGE)
      const swapped = await play(page, 'replaced', 0xc86432, 0.1)
      expect(near(swapped, [0, 0, 255, 255])).toBe(true)
    })

    test('convolution by the identity leaves the picture; a weight on the top neighbour reads the row above, as Pixi', async () => {
      const [plain, same] = await play(
        page,
        'convolved',
        [0, 0, 0, 0, 1, 0, 0, 0, 0],
      )
      expect(same).toEqual(plain)
      const [, above] = await play(
        page,
        'convolved',
        [0, 1, 0, 0, 0, 0, 0, 0, 0],
      )
      expect(above.slice(1)).toEqual(plain.slice(0, -1))
    })

    test('the batch a picture draws', async () => {
      expect(await play(page, 'picture')).toBe(true)
      const picture = process.env.BATCH_A_PICTURE // a path, to look at the picture
      if (picture && name === 'chromium')
        await page.locator('canvas').last().screenshot({ path: picture })
    })
  })
}
