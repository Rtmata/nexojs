/** Batch d of glass's filters in real engines, those that read the filter's own input (`uFilterInput`): each does its job, as pixi-filters' does. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Browser, Page } from 'playwright'
import { glEngines } from '../cable/gl.fixture'

const entry = new URL('./batch-d.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

const play = (page: Page, name: string, ...args: unknown[]) =>
  page.evaluate(
    ([name, args]) =>
      (window as any).glassTest[name as string](...(args as unknown[])),
    [name, args] as const,
  )

for (const [name, launch, skip] of glEngines) {
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  let browser: Browser
  if (!skip) browser = await launch()
  describe.skipIf(skip)(`glass filters, batch d, in ${name}`, () => {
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

    test('bloom brightens the dark beside a bright shape more than far from it', async () => {
      const [[near, far], [nearBloom, farBloom]] = await play(
        page,
        'bloomed',
        'bloom',
      )
      expect(nearBloom - near).toBeGreaterThan(20)
      expect(nearBloom - near).toBeGreaterThan(farBloom - far)
    })

    test("bloom's halo lightens what is below it: red over blue keeps the blue", async () => {
      const row: number[][] = await play(page, 'haloOverBlue')
      const halo = row.filter((_, i) => i < 5 || i >= 15) // outside the red square
      const lit = halo.filter(([r]) => r! > 10)
      expect(lit.some(([r]) => r! > 60)).toBe(true) // the halo reaches past the square
      expect(lit.map(([, , b]) => b! >= 250)).toEqual(lit.map(() => true)) // none of it darkens the blue
      expect(row[10]!.slice(0, 3)).toEqual([255, 0, 0]) // inside: the opaque red, drawn as it is
    })

    test('advancedBloom brightens beside a bright shape as Pixi does; it leaves a dark sprite under its threshold as it is', async () => {
      const [[near, far], [nearBloom, farBloom]] = await play(
        page,
        'bloomed',
        'advancedBloom',
      )
      // Pixi 8.23 gives 30 to 40 beside the square and 30 to 46 in the corner, at the area's edge, where the blur reads the empty texture past it
      expect(Math.abs(nearBloom - 40)).toBeLessThanOrEqual(2)
      expect(Math.abs(farBloom - 46)).toBeLessThanOrEqual(2)
      expect([near, far]).toEqual([30, 30])
      expect(await play(page, 'darkAdvancedBloom')).toEqual([60, 80, 40, 255])
    })

    test('backdropBlur turns a hard edge behind the node into a ramp; the node stays sharp', async () => {
      const plain: number[][] = await play(page, 'frosted', false)
      const frosted: number[][] = await play(page, 'frosted', true)
      const between = (row: number[][]) =>
        row.filter(([r]) => r! > 5 && r! < 185).length
      expect(between(plain)).toBe(0)
      expect(between(frosted)).toBeGreaterThan(3)
      expect(frosted.slice(0, 3)).toEqual(Array(3).fill([255, 0, 0, 255]))
      const [r, g] = frosted[3]!
      expect(r).toBe(g) // no red past the stripe: only the backdrop's grey
    })

    test("dropShadow draws the node's own colour over its shadow; shadowOnly leaves the node out", async () => {
      const [inside, shadow, before] = await play(page, 'shadowed', false)
      expect(inside).toEqual([255, 0, 0, 255])
      expect(shadow[1]).toBeGreaterThan(100)
      expect(before[1]).toBeLessThan(20)
      const [alone] = await play(page, 'shadowed', true)
      expect(alone[0]).toBe(0)
    })

    test('the batch d picture draws', async () => {
      expect(await play(page, 'picture')).toBe(true)
      const picture = process.env.BATCH_D_PICTURE // a path, to look at the picture
      if (picture && name === 'chromium')
        await page.locator('canvas').last().screenshot({ path: picture })
    })
  })
}
