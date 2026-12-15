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
      expect(read.half).toEqual([255, 99, 71, 128])
      expect(read.premultiplied).toEqual([128, 0, 0, 128])
    })

    test('a see-through CSS colour keeps its red, green and blue, alpha 0 too', async () => {
      const { clear, faint } = await play(page, 'seeThrough')
      expect(clear).toEqual([1, 94 / 255, 168 / 255, 0])
      expect(faint).toEqual([1, 94 / 255, 168 / 255, 0.32])
    })

    test('oklch, lab and color() are read as this browser paints them opaque, their alpha apart', async () => {
      const got = await play(page, 'wide')
      expect(got.opaque).toEqual(got.painted)
      expect(got.half).toEqual([...got.painted.slice(0, 3), 0.5])
      expect(got.clear).toEqual([...got.labOpaque.slice(0, 3), 0])
    })

    test('a CSS colour is read once: the next read is the same result', async () => {
      expect(await play(page, 'cached')).toBe(true)
    })

    test('the colours read are bounded: a text that changes every frame never grows memory without end', async () => {
      expect(await play(page, 'bounded')).toBe(true)
    })

    test('a colour the canvas writes as its probe colour is still a colour', async () => {
      expect(await play(page, 'nearBlack')).toEqual([1, 2, 3, 255])
    })

    test("a text that isn't a colour throws, naming it and the module", async () => {
      expect(await play(page, 'wrong')).toStartWith(
        'island: "nope" is not a colour',
      )
    })
  })
}
