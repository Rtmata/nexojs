/** glass's filters in real engines, drawn by island with cable: pixels where Pixi's filters put them. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Browser, Page } from 'playwright'
import { glEngines, LAUNCH } from '../cable/gl.fixture'

const entry = new URL('./filters.fixture.ts', import.meta.url).pathname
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

for (const [name, launch, skip] of glEngines) {
  describe.skipIf(skip)(`glass filters in ${name}`, () => {
    let browser: Browser
    let page: Page

    beforeAll(async () => {
      browser = await launch()
      page = await browser.newPage()
      await page.setContent(
        '<!doctype html><title>glass</title><body style="margin:0">',
      )
      await page.addScriptTag({ content: code })
    }, LAUNCH)
    afterAll(async () => {
      await browser?.close()
    })

    test('blur spreads a hard edge into a gradient, farther when stronger', async () => {
      const [weakNext, weakFar] = await play(page, 'blurred', 2)
      const [strongNext, strongFar] = await play(page, 'blurred', 6)
      expect([weakNext > 0, weakNext < 255]).toEqual([true, true])
      expect(strongFar).toBeGreaterThan(weakFar)
      expect(strongNext).toBeGreaterThan(0)
    })

    test('grayscale turns pure red into equal red, green and blue', async () => {
      const [r, g, b, a] = await play(page, 'matrixed', 'grayscale')
      expect([g, b, a]).toEqual([r, r, 255])
      expect(Math.abs(r - 128)).toBeLessThanOrEqual(1)
    })

    test('negative inverts', async () => {
      expect(await play(page, 'matrixed', 'negative')).toEqual([
        0, 255, 255, 255,
      ])
    })

    test('displacement with a mid-grey map moves nothing', async () => {
      const [plain, moved] = await play(page, 'displaced', [128, 128, 128], 'x')
      expect(near(moved, plain)).toBe(true)
    })

    test('a full red map reads scale / 2 to the right: the picture moves left by 4', async () => {
      const [plain, moved] = await play(page, 'displaced', [255, 128, 128], 'x')
      expect(near(moved.slice(0, 8), plain.slice(4, 12))).toBe(true)
      expect(near(moved, plain)).toBe(false)
    })

    test('a full green map reads scale / 2 below, as in Pixi: the picture moves up by 4', async () => {
      const [plain, moved] = await play(page, 'displaced', [128, 255, 128], 'y')
      expect(near(moved.slice(0, 8), plain.slice(4, 12))).toBe(true)
    })

    test('tint takes a CSS colour as well as 0xRRGGBB', async () => {
      const [byName, byNumber] = await play(page, 'tintedBoth')
      expect(byName).toEqual(byNumber)
    })

    test("a turned node turns its map's push with it", async () => {
      const [plain, moved] = await play(page, 'displacedTurned')
      expect(near(moved.slice(0, 8), plain.slice(4, 12))).toBe(true)
    })

    test('noise of amount 0 leaves the colours; more changes them', async () => {
      const [plain, none] = await play(page, 'grained', 0)
      expect(none).toEqual(plain)
      const [, grained] = await play(page, 'grained', 0.5)
      expect(grained).not.toEqual(plain)
    })

    test('the filters picture draws', async () => {
      expect(await play(page, 'picture')).toBe(true)
      const picture = process.env.FILTERS_PICTURE // a path, to look at the picture
      if (picture && name === 'chromium')
        await page.locator('canvas').last().screenshot({ path: picture }) // the canvas alone
    })
  })
}
