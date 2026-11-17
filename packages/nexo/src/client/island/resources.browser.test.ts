/** What a renderer holds on a real GPU, in real engines. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Browser, Page } from 'playwright'
import { glEngines, LAUNCH } from '../cable/gl.fixture'

const entry = new URL('./resources.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

const play = (page: Page, name: string) =>
  page.evaluate((name) => (window as any).resourcesTest[name](), name)

const none = {
  textures: 0,
  recordings: 0,
  framebuffers: 0,
  particleBuffers: 0,
  gradients: 0,
}

for (const [name, launch, skip] of glEngines) {
  describe.skipIf(skip)(`a renderer's resources in ${name}`, () => {
    let browser: Browser
    let page: Page

    beforeAll(async () => {
      browser = await launch()
      page = await browser.newPage()
      await page.setContent('<!doctype html><title>resources</title>')
      await page.addScriptTag({ content: code })
    }, LAUNCH)
    afterAll(async () => {
      await browser?.close()
    })

    test('resourcesOf counts what the renderer made as it is made, and as it is freed', async () => {
      const read = await play(page, 'counted')
      const one = { ...none, textures: 1, recordings: 1, framebuffers: 1 }
      const all = { ...one, particleBuffers: 1, gradients: 1 }
      expect(read.before).toEqual(none)
      expect(read.drawn).toEqual(all)
      expect(read.grown).toEqual(all) // a new texture for the new size, the old one freed
      expect(read.twoSizes).toEqual({ ...all, recordings: 2 }) // each size drawn is kept
      expect(read.uncached).toEqual({ ...all, recordings: 2, framebuffers: 0 })
      expect(read.ended).toEqual(none)
    })
  })
}
