/**
 * Radial gradients against Canvas 2D's, pixel by pixel, in real engines:
 * the baseline per-pixel gradients will be measured against. Each run
 * prints the table.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Browser, Page } from 'playwright'
import { glEngines, LAUNCH } from '../cable/gl.fixture'

const entry = new URL('./gradient-oracle.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

type Compared =
  | { name: string; most: number; mean: number; over8: number }
  | { name: string; refused: string }

for (const [name, launch, skip] of glEngines) {
  describe.skipIf(skip)(`radial gradients against Canvas 2D in ${name}`, () => {
    let browser: Browser
    let page: Page

    beforeAll(async () => {
      browser = await launch()
      page = await browser.newPage()
      await page.setContent('<!doctype html><title>gradient oracle</title>')
      await page.addScriptTag({ content: code })
    }, LAUNCH)
    afterAll(async () => {
      await browser?.close()
    })

    test("today's baseline: the circles inside each other within 4 of the canvas; the focus on the outer circle off behind it; the cones refused", async () => {
      const compared: Compared[] = await page.evaluate(() =>
        (window as any).gradientOracle.compare(),
      )
      console.log(`radial gradients against Canvas 2D, ${name}:`)
      for (const c of compared)
        console.log(
          'refused' in c
            ? `  ${c.name.padEnd(42)} refused: ${c.refused}`
            : `  ${c.name.padEnd(42)} most ${String(c.most).padStart(3)}  mean ${c.mean.toFixed(2).padStart(5)}  over 8 ${(100 * c.over8).toFixed(1).padStart(5)} %`,
        )
      const byName = new Map(compared.map((c) => [c.name, c]))
      for (const inside of [
        'equal centres, inner radius 0',
        'equal centres, inner radius 10',
        'focal inside, off the centre',
        'pad: a small circle in a large square',
      ]) {
        const c = byName.get(inside)!
        expect('most' in c && c.most).toBeLessThanOrEqual(4)
      }
      // the 8 columns behind the focus: Canvas 2D leaves them unpainted, island's picture reaches them with the colour at its edge
      const edge = byName.get('focal on the outer circle')!
      expect('over8' in edge && edge.over8).toBeCloseTo(8 / 64, 2)
      const refused =
        'island: radialGradient: the inner circle must lie inside the outer one, whose radius is above 0'
      for (const cone of [
        'cone: focal outside the circle',
        'cone: inner circle larger than the outer',
      ])
        expect(byName.get(cone)).toEqual({ name: cone, refused })
    })
  })
}
