/** island's roundPixels and pixelPerfect in real engines: pixels where they should be. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { homedir } from 'node:os'
import type { Browser, Page } from 'playwright'
import { glEngines } from '../cable/gl.fixture'

const entry = new URL('./pixel-perfect.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

const play = (page: Page, name: string, arg?: unknown) =>
  page.evaluate(
    ([name, arg]) => (window as any).pixelPerfectTest[name as string](arg),
    [name, arg] as const,
  )

/** A 35 × 25 grid of reds: 255 inside `[left, top, right, bottom)`, 0 elsewhere. */
const white = ([left, top, right, bottom]: number[]) =>
  Array.from({ length: 25 }, (_, y) =>
    Array.from({ length: 35 }, (_, x) =>
      x >= left! && x < right! && y >= top! && y < bottom! ? 255 : 0,
    ),
  )

/** The lengths of the runs of one value in a row. */
function runs(row: number[]): number[] {
  const lengths = [1]
  for (let x = 1; x < row.length; x++)
    if (row[x] === row[x - 1]) lengths[lengths.length - 1]!++
    else lengths.push(1)
  return lengths
}

for (const [name, launch, skip] of glEngines) {
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  let browser: Browser
  if (!skip) browser = await launch()
  describe.skipIf(skip)(`pixel-art scaling in ${name}`, () => {
    let page: Page

    beforeAll(async () => {
      page = await browser.newPage()
      await page.setContent(
        '<!doctype html><title>pixel perfect</title><body style="margin:0">',
      )
      await page.addScriptTag({ content: code })
    })
    afterAll(async () => {
      await browser?.close()
    })

    test('roundPixels draws a sprite at x = 10.4 on the same pixels as at x = 10', async () => {
      const atTen = await play(page, 'rounded', [10, true])
      expect(await play(page, 'rounded', [10.4, true])).toEqual(atTen)
      expect(await play(page, 'rounded', [10.4, false])).not.toEqual(atTen) // without it, the linear texels land between pixels
    })

    test('a 10 × 10 reference on 35 × 25: zoom 2, the area at (7, 2)', async () => {
      expect(await play(page, 'zoomed')).toEqual(white([7, 2, 9, 4]))
    })

    test('cropFrame cuts what lies outside the reference area', async () => {
      expect(await play(page, 'cropped', 'none')).toEqual(white([0, 0, 35, 25]))
      expect(await play(page, 'cropped', 'windowbox')).toEqual(
        white([7, 2, 27, 22]),
      )
      expect(await play(page, 'cropped', 'pillarbox')).toEqual(
        white([7, 0, 27, 25]),
      )
      expect(await play(page, 'cropped', 'letterbox')).toEqual(
        white([0, 2, 35, 22]),
      )
    })

    test('stretchFill fills the height, aspect kept; with point every reference pixel is 2 or 3 wide', async () => {
      const rows: number[][] = await play(page, 'stretched')
      const row = rows[12]!
      expect([row[4], row[30]]).toEqual([0, 0]) // outside the 25 × 25 at (5, 0)
      const blocks = runs(row.slice(5, 30))
      expect(blocks.length).toBe(10)
      expect(blocks.every((n) => n === 2 || n === 3)).toBe(true)
      expect(runs(rows.map((r) => r[17]!)).length).toBe(10) // top to bottom too
    })

    test('upscaleRenderTexture draws the same pixels as drawing straight, through a lent target', async () => {
      const [straight, upscaled] = await play(page, 'upscaled')
      expect(upscaled).toEqual(straight)
    })

    test('upscaleRenderTexture at zoom 1 covers an odd-sized target to its last row and column', async () => {
      const rows: number[][] = await play(page, 'oddAtZoom1')
      expect(rows.flat().every((red) => red === 255)).toBe(true)
    })

    test('the pixel-art scaling picture draws', async () => {
      expect(await play(page, 'picture')).toBe(true)
      const picture = process.env.PIXEL_PERFECT_PICTURE // a path, to look at the picture
      if (picture && name === 'chromium')
        await page
          .locator('canvas')
          .last()
          .screenshot({ path: picture.replace(/^~/, homedir()) }) // the canvas alone
    })
  })
}
