/** Batch b of pixi-filters' ports in real engines, drawn by island with cable: each does its job. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Browser, Page } from 'playwright'
import { glEngines } from '../cable/gl.fixture'

const entry = new URL('./batch-b.fixture.ts', import.meta.url).pathname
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
  describe.skipIf(skip)(`glass batch b in ${name}`, () => {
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

    test('crossHatch leaves white paper white and lines a dark colour', async () => {
      const white: number[][][] = await play(
        page,
        'every',
        'crossHatch',
        {},
        [255, 255, 255],
      )
      expect(white.flat().every((p) => p[0] === 255)).toBe(true)
      const dark: number[][][] = await play(
        page,
        'every',
        'crossHatch',
        {},
        [20, 20, 20],
      )
      const reds = dark.flat().map((p) => p[0])
      expect([reds.includes(0), reds.includes(255)]).toEqual([true, true])
    })

    test("crossHatch's lines stay where they are on the screen while the node moves, nested in a filtered group too", async () => {
      const first = await play(page, 'hatchedAt', 2, 2)
      expect(first.flat()).toContain(0)
      for (const [x, y, nested] of [
        [3, 1, false],
        [5, 7, false],
        [4, 3, true],
      ])
        expect(await play(page, 'hatchedAt', x, y, nested)).toEqual(first)
    })

    test('dot in grey makes red, green and blue equal; in colour it keeps red the strongest', async () => {
      const [r, g, b] = await play(page, 'centre', 'dot', {}, [200, 60, 30])
      expect([r, g]).toEqual([b, b])
      const [cr, cg] = await play(
        page,
        'centre',
        'dot',
        { grayscale: false },
        [200, 60, 30],
      )
      expect(cr).toBeGreaterThanOrEqual(cg)
    })

    test('dropShadow falls offset down and right, as in Pixi', async () => {
      const [below, above, right, left] = await play(
        page,
        'shadowed',
        [4, 4],
        [
          [15, 22],
          [15, 11],
          [22, 15],
          [11, 15],
        ],
      )
      expect(below[0]).toBeGreaterThan(150)
      expect(right[0]).toBeGreaterThan(150)
      expect([above[0], left[0]]).toEqual([0, 0])
    })

    test('emboss leaves a flat colour mid grey; it darkens the bottom right edge, and the top left one stays grey as in Pixi', async () => {
      const flat = await play(page, 'centre', 'emboss', {}, [200, 60, 30])
      expect(near(flat, [128, 128, 128, 255], 1)).toBe(true)
      const [topLeft, bottomRight] = await play(page, 'square', 'emboss', {}, [
        [10, 10],
        [19, 19],
      ])
      // Pixi 8.23 gives 128 and 0 here: the top left pixel's neighbour is past the texture's edge, which repeats the pixel itself
      expect(near(topLeft, [128, 128, 128, 255], 1)).toBe(true)
      expect(bottomRight[0]).toBeLessThan(60)
    })

    test('glitch with offsets of 0 moves nothing; a full one reads 4 pixels to the right', async () => {
      const [plain, still] = await play(page, 'glitched', 0)
      expect(still).toEqual(plain)
      const [, moved] = await play(page, 'glitched', 1)
      expect(near(moved.slice(0, 8), plain.slice(4, 12))).toBe(true)
    })

    test("glitch moves a slice up and down by its offset in scene pixels on a node wider than tall (pixi-filters' shrinks it by the aspect twice)", async () => {
      const [plain, moved] = await play(page, 'glitchedWide', Math.PI / 2)
      expect(near(moved.slice(0, 16), plain.slice(4, 20))).toBe(true)
    })

    test("glitch's 'original' fills the gap a slice leaves with the node as it was", async () => {
      const [plain, moved] = await play(page, 'glitchedGap', 'original')
      expect(near(moved.slice(0, 16), plain.slice(4, 20))).toBe(true)
      expect(moved.slice(16)).toEqual(plain.slice(16))
    })

    test('glow lights the dark just outside the node, not beyond its distance', async () => {
      const [far, next] = await play(
        page,
        'square',
        'glow',
        { color: 'red', distance: 4 },
        [
          [1, 15],
          [9, 15],
        ],
      )
      expect(far).toEqual([0, 0, 0, 255])
      expect(next[0]).toBeGreaterThan(40)
      expect(next[1]).toBe(0)
    })

    test('godray of alpha 0 leaves the colour; its rays fade toward the bottom', async () => {
      expect(
        await play(page, 'centre', 'godray', { alpha: 0 }, [40, 80, 120]),
      ).toEqual([40, 80, 120, 255])
      const lit: number[][][] = await play(
        page,
        'every',
        'godray',
        {},
        [0, 0, 0],
      )
      const sum = (y: number) => lit[y]!.reduce((s, p) => s + p[0]!, 0)
      expect(sum(1)).toBeGreaterThan(sum(18))
    })

    test('luma turns pure red into its luma, 29.9 %', async () => {
      const [r, g, b, a] = await play(page, 'centre', 'luma', {}, [255, 0, 0])
      expect([g, b, a]).toEqual([r, r, 255])
      expect(Math.abs(r - 76)).toBeLessThanOrEqual(1)
    })

    test('hslAdjustment by default leaves the colour; lightness 1 is white, saturation -1 grey', async () => {
      const same = await play(
        page,
        'centre',
        'hslAdjustment',
        {},
        [200, 60, 30],
      )
      expect(near(same, [200, 60, 30, 255], 1)).toBe(true)
      expect(
        await play(
          page,
          'centre',
          'hslAdjustment',
          { lightness: 1 },
          [200, 60, 30],
        ),
      ).toEqual([255, 255, 255, 255])
      const [r, g, b] = await play(
        page,
        'centre',
        'hslAdjustment',
        { saturation: -1 },
        [200, 60, 30],
      )
      expect(near([r, g], [b, b], 1)).toBe(true)
    })

    test('kawaseBlur spreads a hard edge, farther when stronger', async () => {
      const points = [
        [9, 15],
        [6, 15],
      ]
      const [weakNext, weakFar] = await play(
        page,
        'square',
        'kawaseBlur',
        { strength: 1 },
        points,
      )
      const [, strongFar] = await play(
        page,
        'square',
        'kawaseBlur',
        { strength: 6 },
        points,
      )
      expect(weakNext[0]).toBeGreaterThan(0)
      expect(weakNext[0]).toBeLessThan(255)
      expect(strongFar[0]).toBeGreaterThan(weakFar[0])
    })

    test('motionBlur standing still leaves the colour; moving across smears the edge across, not down', async () => {
      const still = await play(page, 'centre', 'motionBlur', {}, [200, 60, 30])
      expect(still).toEqual([200, 60, 30, 255])
      const [side, below] = await play(
        page,
        'square',
        'motionBlur',
        { velocity: [8, 0] },
        [
          [8, 15],
          [15, 21],
        ],
      )
      expect(side[0]).toBeGreaterThan(0)
      expect(below[0]).toBe(0)
    })

    test('multiColorReplace turns red blue and leaves green', async () => {
      const options = { replacements: [[0xff0000, 'blue']] }
      expect(
        await play(page, 'centre', 'multiColorReplace', options, [255, 0, 0]),
      ).toEqual([0, 0, 255, 255])
      expect(
        await play(page, 'centre', 'multiColorReplace', options, [0, 255, 0]),
      ).toEqual([0, 255, 0, 255])
    })

    test('the batch b picture draws', async () => {
      expect(await play(page, 'picture')).toBe(true)
      const picture = process.env.BATCH_B_PICTURE // a path, to look at the picture
      if (picture && name === 'chromium')
        await page.locator('canvas').last().screenshot({ path: picture }) // the canvas alone
    })
  })
}
