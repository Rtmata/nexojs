/** Batch c of glass's filters in real engines, drawn by island with cable: each does its job, and the way up Pixi's does. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Browser, Page } from 'playwright'
import { glEngines } from '../cable/gl.fixture'

const entry = new URL('./batch-c.fixture.ts', import.meta.url).pathname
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
  describe.skipIf(skip)(`glass filters, batch c, in ${name}`, () => {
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

    test('old film with every effect off leaves the colour; full sepia warms it', async () => {
      const off = { sepia: 0, noise: 0, scratch: 0, vignetting: 0 }
      const [same] = await play(page, 'flat', 'oldFilm', off, [40, 80, 200])
      expect(same).toEqual([40, 80, 200, 255])
      const sepia = { ...off, sepia: 1 }
      const [[r, g, b]] = await play(
        page,
        'flat',
        'oldFilm',
        sepia,
        [40, 80, 200],
      )
      expect(r).toBeGreaterThan(g)
      expect(g).toBeGreaterThan(b)
    })

    test("old film's grain leaves what shows through a see-through node as it is (pixi-filters' lightens it)", async () => {
      const reds: number[] = await play(page, 'filmOnNothing')
      expect(reds.every((red) => Math.abs(red - 128) <= 1)).toBe(true)
    })

    test("old film's grain at seed 0, its default, is grain (pixi-filters' multiplies by the seed and darkens all alike)", async () => {
      const grain = { sepia: 0, scratch: 0, vignetting: 0, noise: 0.5, seed: 0 }
      const [plain, grained] = await play(page, 'ramped', 'oldFilm', grain)
      const change = grained
        .map((red: number, i: number) => red - plain[i])
        .filter((_: number, i: number) => plain[i] > 70) // none pushed past black
      expect(new Set(change).size).toBeGreaterThan(1) // grain: not one shift for every pixel
    })

    test('outline draws its colour around the shape, the shape kept; thickness 0 draws none', async () => {
      const red = { thickness: 2, color: 'red' }
      const [inside, above] = await play(
        page,
        'flat',
        'outline',
        red,
        [255, 255, 255],
      )
      expect(inside).toEqual([255, 255, 255, 255])
      expect(above).toEqual([255, 0, 0, 255])
      const none = await play(
        page,
        'flat',
        'outline',
        { thickness: 0 },
        [255, 255, 255],
      )
      expect(none[1]).toEqual([0, 0, 0, 255])
    })

    test('pixelate keeps a flat colour, its top row too; size 3 makes blocks from the top, as Pixi', async () => {
      const grey = await play(page, 'greyColumn', 'pixelate', { size: 4 })
      expect(grey).toEqual(Array(20).fill(100))
      const col: number[] = await play(page, 'rampColumn', 'pixelate', {
        size: [1, 3],
      })
      expect([col[1], col[2]]).toEqual([col[0], col[0]])
      expect(col[3]).not.toBe(col[2])
    })

    test('radial blur of angle 0 leaves the picture; π / 2 (90°) changes it', async () => {
      const [plain, same] = await play(page, 'whole', 'radialBlur', {
        angle: 0,
      })
      expect(near(same, plain)).toBe(true)
      const spin = { angle: Math.PI / 2, center: [10, 10] }
      const [, spun] = await play(page, 'whole', 'radialBlur', spin)
      expect(near(spun, plain)).toBe(false)
    })

    test('reflection leaves the top half and mirrors it below, the top row at the bottom', async () => {
      const still = { amplitude: [0, 0] }
      const col: number[] = await play(page, 'rampColumn', 'reflection', still)
      expect(col.slice(0, 10)).toEqual([0, 12, 24, 36, 48, 60, 72, 84, 96, 108])
      expect(col[19]).toBeLessThanOrEqual(12)
      const waves = await play(page, 'rampColumn', 'reflection', {
        mirror: false,
        ...still,
      })
      expect(waves[19]).toBe(228)
    })

    test('rgb split of zero leaves the picture; red at -4 across shows 4 to the right', async () => {
      const zero = { red: [0, 0], green: [0, 0], blue: [0, 0] }
      const [plain, same] = await play(page, 'whole', 'rgbSplit', zero)
      expect(near(same, plain)).toBe(true)
      const right = { ...zero, red: [-4, 0] }
      const [row, moved] = await play(page, 'ramped', 'rgbSplit', right)
      expect(near(moved.slice(4, 12), row.slice(0, 8))).toBe(true)
    })

    test('rgb split reads red 4 below at [0, 4], y down as in Pixi: the red moves up by 4', async () => {
      const down = { red: [0, 4], green: [0, 0], blue: [0, 0] }
      const [col, moved] = await play(page, 'ramped', 'rgbSplit', down, 'y')
      expect(near(moved.slice(0, 8), col.slice(4, 12))).toBe(true)
    })

    test('shockwave of amplitude 0 and brightness 1 leaves the colour', async () => {
      const calm = {
        amplitude: 0,
        brightness: 1,
        center: [10, 3],
        speed: 1,
        time: 3,
      }
      expect(await play(page, 'greyColumn', 'shockwave', calm)).toEqual(
        Array(20).fill(100),
      )
    })

    test("a bright shockwave's ring lights the pixels it crosses, centre measured from the top", async () => {
      const ring = {
        amplitude: 0,
        brightness: 2,
        center: [10, 3],
        speed: 1,
        time: 3,
        wavelength: 4,
      }
      const col: number[] = await play(page, 'greyColumn', 'shockwave', ring)
      expect(col[0]).toBeGreaterThan(150) // 3 from the centre: on the ring
      expect(col[17]).toBe(100) // 14 away: untouched
    })

    test('a white lightmap keeps the picture; a dark top darkens the top, the map the right way up', async () => {
      expect(await play(page, 'lit', false)).toEqual([
        [255, 255, 255, 255],
        [255, 255, 255, 255],
      ])
      const [top, bottom] = await play(page, 'lit', true)
      expect(top).toEqual([0, 0, 0, 255])
      expect(bottom).toEqual([255, 255, 255, 255])
    })

    test('simplex noise of strength 1 leaves the picture; strength 0 blacks it out', async () => {
      const [plain, same] = await play(page, 'whole', 'simplexNoise', {
        strength: 1,
      })
      expect(same).toEqual(plain)
      const [black] = await play(
        page,
        'flat',
        'simplexNoise',
        { strength: 0 },
        [200, 200, 200],
      )
      expect(black).toEqual([0, 0, 0, 255])
    })

    test('tilt shift of blur 0 leaves the picture; stronger, sharp at the line on top and blurred far below', async () => {
      const [plain, same] = await play(page, 'tilted', 0)
      expect(same).toEqual(plain)
      const [[top], [nearTop, farBelow]] = await play(page, 'tilted', 10)
      expect(near(nearTop, top, 8)).toBe(true)
      expect(farBelow.every((v: number) => v > 40 && v < 215)).toBe(true)
    })

    test('twist of angle 0 leaves the picture; angle 4 swirls it', async () => {
      const still = { angle: 0, center: [10, 10], radius: 10, padding: 0 }
      const [plain, same] = await play(page, 'whole', 'twist', still)
      expect(near(same, plain)).toBe(true)
      const [, swirled] = await play(page, 'whole', 'twist', {
        ...still,
        angle: 4,
      })
      expect(near(swirled, plain)).toBe(false)
    })

    test('zoom blur of strength 0 leaves the picture; 0.3 smears it', async () => {
      const [plain, same] = await play(page, 'whole', 'zoomBlur', {
        strength: 0,
        center: [10, 10],
      })
      expect(near(same, plain)).toBe(true)
      const [, rushed] = await play(page, 'whole', 'zoomBlur', {
        strength: 0.3,
        center: [10, 10],
      })
      expect(near(rushed, plain)).toBe(false)
    })

    test('fxaa leaves a flat colour; it softens a hard diagonal', async () => {
      const [flat] = await play(page, 'flat', 'fxaa', {}, [40, 80, 200])
      expect(flat).toEqual([40, 80, 200, 255])
      const hard: number[] = await play(page, 'diagonal', false)
      expect(hard.every((v) => v === 0 || v === 255)).toBe(true)
      const soft: number[] = await play(page, 'diagonal', true)
      expect(soft.some((v) => v > 0 && v < 255)).toBe(true)
    })

    test('the batch c picture draws', async () => {
      expect(await play(page, 'picture')).toBe(true)
      const picture = process.env.BATCH_C_PICTURE // a path, to look at the picture
      if (picture && name === 'chromium')
        await page.locator('canvas').last().screenshot({ path: picture })
    })
  })
}
