/** line's ticker in real engines, on requestAnimationFrame moved by theater's test clock. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import {
  chromium,
  firefox,
  webkit,
  type Browser,
  type BrowserType,
} from 'playwright'
import { testClock } from '../../shared/theater/test-clock'

const engines: [string, BrowserType][] = [
  ['chromium', chromium],
  ['webkit', webkit],
  ['firefox', firefox],
]

const entry = new URL('./ticker.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

for (const [name, engine] of engines) {
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  const browser = await engine.launch()
  describe(`ticker in ${name}`, () => {
    afterAll(async () => {
      await browser?.close()
    })

    test("ticks on the page's frames, which theater's test clock moves", async () => {
      const page = await browser.newPage()
      await page.setContent('<!doctype html><title>ticker</title>')
      await page.addScriptTag({ content: code })
      const clock = await testClock(page)
      await page.evaluate(() => (window as any).tickerTest.start())
      await clock.advance(100)
      const ticks: number[] = await page.evaluate(() => (window as any).ticks)
      expect(ticks.length).toBeGreaterThanOrEqual(5)
      expect(ticks.slice(1).every((dt) => dt > 0 && dt <= 40)).toBe(true)
      const before: number = await page.evaluate(() => {
        const w = window as any
        w.stop.abort() // stopped and counted in one step: no frame can slip in between
        return w.ticks.length
      })
      await clock.advance(100)
      expect(await page.evaluate(() => (window as any).ticks.length)).toBe(
        before,
      )
    })
  })
}
