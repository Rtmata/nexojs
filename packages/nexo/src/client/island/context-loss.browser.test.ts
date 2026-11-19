/** A lost context in real engines: the scene comes back as it was. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Browser, Page } from 'playwright'
import { glEngines } from '../cable/gl.fixture'

const entry = new URL('./context-loss.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

for (const [name, launch, skip] of glEngines) {
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  let browser: Browser
  if (!skip) browser = await launch()
  describe.skipIf(skip)(`a lost context in ${name}`, () => {
    let page: Page

    beforeAll(async () => {
      page = await browser.newPage()
      await page.setContent('<!doctype html><title>context loss</title>')
      await page.addScriptTag({ content: code })
    })
    afterAll(async () => {
      await browser?.close()
    })

    test('a scene of sprites, text, a filter, a cached group, a gradient, a graphics kept on the GPU, a render group and particles draws the same after the context comes back; nothing throws or logs while it is gone', async () => {
      const logged: string[] = []
      page.on('console', (message) => logged.push(message.text()))
      const read = await page.evaluate(() =>
        (window as any).contextLossTest.scene(),
      )
      expect(read.painted).toBeGreaterThan(5)
      expect(read).toMatchObject({
        differ: 0,
        whileLost: 'no error',
        calls: { lost: 1, restored: 1 },
        generatedBefore: true,
        generatedAfter: false, // drawn only into its framebuffer: gone with the context, remade by the app in onContextRestored
      })
      const start = logged.indexOf('lost: start')
      expect(logged.slice(start + 1, logged.indexOf('lost: end'))).toEqual([])
    })

    test('a kept graphics and a smooth graphics first recorded while the context was gone draw once it is back', async () => {
      expect(
        await page.evaluate(() =>
          (window as any).contextLossTest.firstRecordedWhileLost(),
        ),
      ).toEqual({ kept: [255, 0, 0, 255], smooth: [0, 255, 0, 255] })
    })

    test('a filter whose shaders were first made while the context was gone draws once it is back: a texture generated through it is right', async () => {
      const logged: string[] = []
      page.on('console', (message) => logged.push(message.text()))
      const middle = await page.evaluate(() =>
        (window as any).contextLossTest.generatedWhileLost(),
      )
      expect(middle).toEqual([255, 255, 255, 255])
      expect(logged.filter((line) => /feedback/i.test(line))).toEqual([])
    })
  })
}
