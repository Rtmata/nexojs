/** The colour reader in real engines: CSS colours read by each browser's own canvas. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import {
  chromium,
  firefox,
  webkit,
  type Browser,
  type BrowserType,
  type Page,
} from 'playwright'

const engines: [string, BrowserType][] = [
  ['chromium', chromium],
  ['webkit', webkit],
  ['firefox', firefox],
]

const entry = new URL('./css.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

const play = (page: Page, name: string) =>
  page.evaluate((name) => (window as any).colorTest[name](), name)

const near = (a: readonly number[], b: readonly number[]) =>
  a.every((value, i) => Math.abs(value - b[i]!) <= 1)

for (const [name, engine] of engines) {
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  const browser = await engine.launch()
  describe(`colour reader in ${name}`, () => {
    let page: Page

    beforeAll(async () => {
      page = await browser.newPage()
      await page.setContent('<!doctype html><title>colour</title>')
      await page.addScriptTag({ content: code })
    }, 30_000)
    afterAll(async () => {
      await browser?.close()
    })

    test('a named, a hex and a see-through CSS colour read as the browser paints them', async () => {
      const read = await play(page, 'read')
      expect([read.named, read.hex]).toEqual([
        [255, 99, 71, 255],
        [255, 99, 71, 255],
      ])
      // a see-through pixel is kept premultiplied in 8 bits: a step off, read back
      expect(near(read.half, [255, 99, 71, 128])).toBe(true)
      expect(near(read.premultiplied, [128, 0, 0, 128])).toBe(true)
    })

    test('a CSS colour is read once: the next read is the same result', async () => {
      expect(await play(page, 'cached')).toBe(true)
    })

    test("a text that isn't a colour throws, naming it and the module", async () => {
      expect(await play(page, 'wrong')).toStartWith(
        'island: "nope" is not a colour',
      )
    })
  })
}
