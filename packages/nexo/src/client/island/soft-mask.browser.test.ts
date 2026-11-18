/**
 * island's soft masks in real engines: a solid red node through a
 * 30-pixel ramp, read at its left edge, middle and right edge, against
 * the ramp's own values.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Browser, Page } from 'playwright'
import { glEngines } from '../cable/gl.fixture'

const entry = new URL('./soft-mask.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

const play = (page: Page, name: string, ...args: unknown[]) =>
  page.evaluate(
    ([name, args]) =>
      (window as any).softMaskTest[name as string](...(args as unknown[])),
    [name, args] as const,
  )

/** The ramp at the three places read (x = 0, 15, 29 of 0 to 29), 0 to 1. */
const RAMP = [0, 15 / 29, 1]
const bytes = (values: number[]) => values.map((v) => v * 255)

const near = (got: number[], want: number[]) =>
  got.every((v, i) => Math.abs(v - want[i]!) <= 3)
    ? true
    : `${got} is not ${want.map(Math.round)}`

for (const [name, launch, skip] of glEngines) {
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  let browser: Browser
  if (!skip) browser = await launch()
  describe.skipIf(skip)(`soft masks in ${name}`, () => {
    let page: Page

    beforeAll(async () => {
      page = await browser.newPage()
      await page.setContent(
        '<!doctype html><title>soft masks</title><body style="margin:0">',
      )
      await page.addScriptTag({ content: code })
    })
    afterAll(async () => {
      await browser?.close()
    })

    test('an alpha ramp keeps red as its alpha: none on the left, half in the middle, all on the right', async () => {
      expect(near(await play(page, 'ramp', 'alpha'), bytes(RAMP))).toBe(true)
    })

    test('a sprite of a generated texture masks by its alpha, as the picture it was made from', async () => {
      expect(near(await play(page, 'generated', false), bytes(RAMP))).toBe(true)
      const [left, middle, right] = await play(page, 'generated', true)
      expect([left, right]).toEqual([0, 255]) // the blur fades across the middle only
      expect(middle).toBeGreaterThan(64)
      expect(middle).toBeLessThan(192)
    })

    test("channel 'red' reads an opaque black-to-red ramp the same way", async () => {
      expect(near(await play(page, 'ramp', 'red'), bytes(RAMP))).toBe(true)
    })

    test("channel 'red' of a see-through red mask reads its red times its alpha, as Pixi's: the ramp squared", async () => {
      const pixi = [0, 8, 30, 68, 121, 190, 255] // Pixi v8.23's sprite mask over the same ramp
      expect(near(await play(page, 'seeThroughRed', 'red'), pixi)).toBe(true)
      const alpha = await play(page, 'seeThroughRed', 'alpha') // the alpha alone, as before
      expect(near(alpha, [0, 44, 88, 132, 176, 220, 255])).toBe(true)
    })

    test("channel 'luminance' keeps as much as the mask is light: a grey by its brightness, a blue by its luminance where 'red' reads 0", async () => {
      const kept = (rgb: number[], channel: string) =>
        play(page, 'colourMask', rgb, channel)
      expect(near([await kept([64, 64, 64], 'luminance')], [64])).toBe(true)
      expect(near([await kept([191, 191, 191], 'luminance')], [191])).toBe(true)
      expect(near([await kept([0, 0, 255], 'luminance')], [0.0722 * 255])).toBe(
        true,
      )
      expect(await kept([0, 0, 255], 'red')).toBe(0)
    })

    test('inverse keeps 1 minus the ramp', async () => {
      const flipped = bytes(RAMP.map((a) => 1 - a))
      expect(near(await play(page, 'ramp', 'alpha', true), flipped)).toBe(true)
      expect(near(await play(page, 'ramp', 'red', true), flipped)).toBe(true)
    })

    test("two soft masks in one draw each keep their node (a pass's mask texture left bound once dropped the batch drawn into it)", async () => {
      const both = [...bytes(RAMP), ...bytes(RAMP.map((a) => 1 - a))]
      expect(near(await play(page, 'twoInOneDraw'), both)).toBe(true)
    })

    test('inside a shape mask over the left half: the ramp there, nothing on the right; inverse the other way', async () => {
      const [a, b, c] = bytes(RAMP)
      expect(near(await play(page, 'inShape', false), [a!, b!, 0])).toBe(true)
      expect(near(await play(page, 'inShape', true), [0, 0, c!])).toBe(true)
    })

    test('a shape mask inside an inverse soft mask works: 1 minus the ramp, on the left half', async () => {
      const [a, b] = bytes(RAMP.map((v) => 1 - v))
      expect(near(await play(page, 'shapeInInverse'), [a!, b!, 0])).toBe(true)
    })

    test('nested soft masks multiply: the ramp times a half, the ramp times its inverse', async () => {
      const half = bytes(RAMP.map((a) => (a * 128) / 255))
      expect(near(await play(page, 'nested', 'half'), half)).toBe(true)
      const both = bytes(RAMP.map((a) => a * (1 - a)))
      expect(near(await play(page, 'nested', 'inverse'), both)).toBe(true)
    })

    test('drawn into a framebuffer, the same ramp', async () => {
      expect(near(await play(page, 'inTarget'), bytes(RAMP))).toBe(true)
    })

    test('with an advanced blend mode, the mode mixes the masked picture: the backdrop on the left, all difference on the right', async () => {
      const [back, mixed] = [
        [0.2, 0.6, 0.8],
        [0.8, 0.6, 0.8], // |backdrop − red|
      ]
      const got = await play(page, 'blended', 'difference')
      RAMP.forEach((a, i) => {
        const want = back.map((b, c) => b * (1 - a) + mixed[c]! * a)
        expect(near(got[i], [...bytes(want), 255])).toBe(true)
      })
    })

    test('the soft masks picture draws', async () => {
      expect(await play(page, 'picture')).toBe(true)
      const picture = process.env.SOFT_MASK_PICTURE // a path, to look at the picture
      if (picture && name === 'chromium')
        await page.locator('canvas').last().screenshot({ path: picture }) // the canvas alone
    })
  })
}
