/** island's smooth graphics in real engines: edges covered as the shape covers them, without multisampling. */
import { afterAll, describe, expect, test } from 'bun:test'
import type { Browser, Page } from 'playwright'
import { glEngines } from '../cable/gl.fixture'

const entry = new URL('./smooth.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

for (const [name, launch, skip] of glEngines) {
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  let browser: Browser
  if (!skip) browser = await launch()
  describe.skipIf(skip)(`smooth graphics in ${name}`, () => {
    afterAll(async () => {
      await browser?.close()
    })

    /** A page of its own per test: one that runs long can't spill into the next. */
    const play = async (call: string) => {
      const page: Page = await browser.newPage()
      try {
        await page.setContent(
          '<!doctype html><title>smooth</title><body style="margin:0">',
        )
        await page.addScriptTag({ content: code })
        return await page.evaluate(
          (call) => (window as any).smoothTest[call](),
          call,
        )
      } finally {
        await page.close()
      }
    }

    test('without multisampling, a smooth square covers its area with soft edges; graphics leave them hard', async () => {
      const { area, smooth, graphics } = await play('squareWithoutMsaa')
      expect(Math.abs(smooth.sum - area)).toBeLessThan(area * 0.01)
      expect(smooth.partial).toBeGreaterThan(60) // its four edges, about a pixel each
      expect(graphics.partial).toBe(0)
    })

    test('into a framebuffer made without antialias it is as smooth', async () => {
      const { area, sum, partial } = await play('squareInFramebuffer')
      expect(Math.abs(sum - area)).toBeLessThan(area * 0.01)
      expect(partial).toBeGreaterThan(60)
    })

    test('a turned line a pixel wide covers its length, spread over the pixels it crosses', async () => {
      const { sum, partial } = await play('thinLine')
      expect(Math.abs(sum - 50)).toBeLessThan(2) // 50 × 1, its butt ends square
      expect(partial).toBeGreaterThan(50)
    })

    test('a pixel line keeps its width in screen pixels in a node scaled 4', async () => {
      expect(await play('pixelLineRows')).toEqual([29, 30]) // y 10 + 5 × 4 = 30, one pixel either side of the middle
    })

    test('a gradient is read where each pixel lands', async () => {
      const { left, right } = await play('gradient')
      expect(left[0]).toBeGreaterThan(240)
      expect(left[2]).toBeLessThan(15)
      expect(right[2]).toBeGreaterThan(240)
      expect(right[0]).toBeLessThan(15)
    })

    test('after a lost context comes back it is recorded again and drawn the same', async () => {
      const { differ, lit } = await play('afterContextLoss')
      expect(lit).toBeGreaterThan(400)
      expect(differ).toBe(0)
    })
  })
}
