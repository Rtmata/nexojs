/** glass's filters in real engines, drawn by island with cable: pixels where Pixi's filters put them. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Browser, Page } from 'playwright'
import { glEngines } from '../cable/gl.fixture'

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
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  let browser: Browser
  if (!skip) browser = await launch()
  describe.skipIf(skip)(`glass filters in ${name}`, () => {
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

    test('blur spreads a hard edge into a gradient, farther when stronger', async () => {
      const [weakNext, weakFar] = await play(page, 'blurred', 2)
      const [strongNext, strongFar] = await play(page, 'blurred', 6)
      expect([weakNext > 0, weakNext < 255]).toEqual([true, true])
      expect(strongFar).toBeGreaterThan(weakFar)
      expect(strongNext).toBeGreaterThan(0)
    })

    test("a parent's filter that changes nothing leaves a pixelated child as it is alone: the blocks start where the screen's area does", async () => {
      expect(await play(page, 'nested', 'pixelate', 3)).toBe(0)
    })

    test("a parent's filter with no padding of its own still holds its child's whole blur", async () => {
      expect(await play(page, 'nested', 'blur', 0)).toBe(0)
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

    test("noise at seed 0 is grain, as crt's (Pixi's multiplies by the seed and darkens all alike)", async () => {
      const [plain, atZero] = await play(page, 'grained', 0.5, 0)
      const change = atZero
        .map((red: number, i: number) => red - plain[i])
        .filter((_: number, i: number) => plain[i] > 70) // none pushed past black
      expect(new Set(change).size).toBeGreaterThan(1) // grain: not one shift for every pixel
    })

    test('crt scanlines alternate across a flat white sprite; contrast 0 draws none', async () => {
      const lined: number[] = await play(page, 'scanned', 0.25)
      const flat: number[] = await play(page, 'scanned', 0)
      const differ = (rows: number[]) =>
        rows.some((row, i) => i > 0 && row !== rows[i - 1])
      expect(differ(lined)).toBe(true)
      expect(flat).toEqual(Array(20).fill(255))
    })

    test("crt's vignette darkens a corner more than the centre", async () => {
      const [corner, centre] = await play(page, 'vignetted')
      expect(centre).toEqual([255, 255, 255, 255])
      expect(corner[0]).toBeLessThan(64)
    })

    test('crt with curvature 0 and every effect off leaves the colour', async () => {
      expect(await play(page, 'crtCentre', [200, 100, 50])).toEqual([
        200, 100, 50, 255,
      ])
    })

    test("crt's noise 0 leaves the colours; more changes them, at seed 0 too", async () => {
      const [plain, none] = await play(page, 'crtGrained', { noise: 0 })
      expect(none).toEqual(plain)
      const [, grained] = await play(page, 'crtGrained', { noise: 0.5 })
      expect(grained).not.toEqual(plain)
      const [, atZero] = await play(page, 'crtGrained', { noise: 0.5, seed: 0 })
      const change = atZero
        .map((red: number, i: number) => red - plain[i])
        .filter((_: number, i: number) => plain[i] > 70) // none pushed past black
      expect(new Set(change).size).toBeGreaterThan(1) // grain: not one shift for every pixel
      const [, moved] = await play(page, 'crtGrained', { noise: 0.5, seed: 1 })
      expect(moved).not.toEqual(atZero) // a new seed moves the grain
    })

    test("crt's grain and vignette leave a see-through node's alpha as it is", async () => {
      const [centre, corner] = await play(page, 'crtSeeThrough')
      expect([
        Math.abs(centre - 128) <= 1,
        Math.abs(corner - 128) <= 1,
      ]).toEqual([true, true])
    })

    test('the crt picture draws', async () => {
      expect(await play(page, 'crtPicture')).toBe(true)
      const picture = process.env.CRT_PICTURE // a path, to look at the picture
      if (picture && name === 'chromium')
        await page.locator('canvas').last().screenshot({ path: picture })
    })

    test('the filters picture draws', async () => {
      expect(await play(page, 'picture')).toBe(true)
      const picture = process.env.FILTERS_PICTURE // a path, to look at the picture
      if (picture && name === 'chromium')
        await page.locator('canvas').last().screenshot({ path: picture }) // the canvas alone
    })
  })
}
