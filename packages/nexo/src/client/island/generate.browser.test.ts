/** generateTexture and cable's readPixels in real engines. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Browser, Page } from 'playwright'
import { glEngines } from '../cable/gl.fixture'

const entry = new URL('./generate.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

const play = (page: Page, name: string, arg?: unknown) =>
  page.evaluate(
    ([name, arg]) => (window as any).generateTest[name as string](arg),
    [name, arg] as const,
  )

const RED = [255, 0, 0, 255]
const BLUE = [0, 0, 255, 255]

for (const [name, launch, skip] of glEngines) {
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  let browser: Browser
  if (!skip) browser = await launch()
  describe.skipIf(skip)(`generateTexture and readPixels in ${name}`, () => {
    let page: Page

    beforeAll(async () => {
      page = await browser.newPage()
      await page.setContent('<!doctype html><title>generate</title>')
      await page.addScriptTag({ content: code })
    })
    afterAll(async () => {
      await browser?.close()
    })

    test('readPixels gives the top row first from the canvas, a framebuffer and one storing its top row first', async () => {
      const { canvas, plain, upright, rect } = await play(
        page,
        'readEverywhere',
      )
      expect([canvas, plain, upright]).toEqual([
        [RED, BLUE],
        [RED, BLUE],
        [RED, BLUE],
      ])
      expect(rect).toEqual(BLUE) // y counted from the top
    })

    for (const antialias of [false, true])
      test(`a generated texture${antialias ? ', antialiased,' : ''} is its frame’s size, read top row first and upright as a sprite`, async () => {
        const { size, read, shown } = await play(
          page,
          'generatedUpright',
          antialias,
        )
        expect(size).toEqual([20, 20]) // its own place left out: what it covers, from its corner
        expect(read).toEqual([RED, BLUE])
        expect(shown).toEqual([RED, BLUE])
      })

    test('a texture generated at resolution 2 carries it: a sprite of it is the node’s size, on a renderer at 2 and at 1', async () => {
      const { texture, size, onHiDpi, onOne } = await play(
        page,
        'generatedAtTwo',
      )
      expect(texture).toEqual([40, 40, 2])
      expect(size).toEqual({ width: 20, height: 20 })
      expect(onHiDpi).toEqual([RED, BLUE])
      expect(onOne).toEqual([RED, BLUE, [0, 0, 0, 255]])
    })

    test('an advanced blend mode inside a generated texture mixes with what is below it, right way up', async () => {
      expect(await play(page, 'blendInside')).toEqual([
        [0, 255, 255, 255],
        [255, 255, 0, 255],
      ])
    })

    test('particles drawn into a generated texture land where they are', async () => {
      expect(await play(page, 'particlesInside')).toEqual([RED, [0, 0, 0, 0]])
    })

    test('a pixel-perfect scene upscaled into a framebuffer storing its top row first stays upright', async () => {
      expect(await play(page, 'upscaledInto')).toEqual([RED, BLUE])
    })

    test('a texture generated with wrap repeat tiles: a tiling of it repeats it; one generated without throws, saying to', async () => {
      const { wraps, column, refused } = await play(page, 'tiledRepeat')
      expect(wraps).toEqual(['repeat', 'repeat'])
      expect(column).toEqual([RED, RED, BLUE, BLUE, RED, RED, BLUE, BLUE])
      expect(refused).toStartWith(
        "island: tiling: a whole texture is repeated by the GPU's own wrap, and this one was made with wrapS: 'clamp' and wrapT: 'clamp'",
      )
    })

    test('its signal frees it', async () => {
      expect(await play(page, 'freed')).toEqual([true, false])
    })
  })
}
