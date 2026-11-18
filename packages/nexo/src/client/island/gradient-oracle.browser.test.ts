/**
 * Radial gradients against Canvas 2D's, pixel by pixel, in real engines:
 * circles inside each other, touching, and cones. Each run prints the
 * table.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Browser, Page } from 'playwright'
import { glEngines } from '../cable/gl.fixture'

const entry = new URL('./gradient-oracle.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

type Compared = { name: string; most: number; mean: number; over8: number }

for (const [name, launch, skip] of glEngines) {
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  let browser: Browser
  if (!skip) browser = await launch()
  describe.skipIf(skip)(`radial gradients against Canvas 2D in ${name}`, () => {
    let page: Page

    beforeAll(async () => {
      page = await browser.newPage()
      await page.setContent('<!doctype html><title>gradient oracle</title>')
      await page.addScriptTag({ content: code })
    })
    afterAll(async () => {
      await browser?.close()
    })

    test('every case within 2 of the canvas in every channel: circles inside each other, the focus on the outer circle, and cones', async () => {
      const compared: Compared[] = await page.evaluate(() =>
        (window as any).gradientOracle.compare(),
      )
      console.log(`radial gradients against Canvas 2D, ${name}:`)
      for (const c of compared)
        console.log(
          `  ${c.name.padEnd(42)} most ${String(c.most).padStart(3)}  mean ${c.mean.toFixed(2).padStart(5)}  over 8 ${(100 * c.over8).toFixed(1).padStart(5)} %`,
        )
      expect(Math.max(...compared.map((c) => c.most))).toBeLessThanOrEqual(2) // rounding apart, as measured (2 in Chromium, 1 elsewhere)
    })
  })
}
