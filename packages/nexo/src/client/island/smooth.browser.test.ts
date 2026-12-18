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
    const play = async (call: string, argument?: unknown) => {
      const page: Page = await browser.newPage()
      try {
        await page.setContent(
          '<!doctype html><title>smooth</title><body style="margin:0">',
        )
        await page.addScriptTag({ content: code })
        return await page.evaluate(
          ([call, argument]) => (window as any).smoothTest[call](argument),
          [call, argument] as const,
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

    test('a pixel line keeps its width in CSS pixels in a node scaled 4', async () => {
      expect(await play('pixelLineRows')).toEqual([29, 30]) // y 10 + 5 × 4 = 30, one pixel either side of the middle
    })

    test('a gradient is read where each pixel lands', async () => {
      const { left, right } = await play('gradient')
      expect(left[0]).toBeGreaterThan(240)
      expect(left[2]).toBeLessThan(15)
      expect(right[2]).toBeGreaterThan(240)
      expect(right[0]).toBeLessThan(15)
    })

    test("dashes cover each pixel as Pixi's DashLineShader does, batched or kept", async () => {
      for (const mode of ['batch', 'no-batch']) {
        const { red, expected } = await play('dashedRow', mode)
        const off = red.map((r: number, x: number) =>
          Math.abs(r - expected[x]!),
        )
        expect(Math.max(...off)).toBeLessThanOrEqual(2)
        expect(red.filter((r: number) => r === 255).length).toBeGreaterThan(50) // the dashes' middles fully covered
      }
    })

    test('round a curve the dashes keep their share of the line', async () => {
      const { solid, dashed } = await play('dashedCircle')
      expect(Math.abs(dashed / solid - 0.5)).toBeLessThan(0.04) // 6 on, 6 off
    })

    test('drawn again with other dashes, the line changes', async () => {
      const { differ, lit } = await play('dashChanged')
      expect(differ).toBeGreaterThan(40) // a 70-pixel line 2 rows thick: where one is lit and the other isn't
      expect(lit[1] / lit[0]).toBeGreaterThan(1.4) // 8 of 10 against 4 of 8
    })

    test("a pixel line's dashes are in CSS pixels in a node scaled 4", async () => {
      const runs = await play('dashedPixelLine')
      expect(runs.length).toBe(10) // 80 CSS pixels, a dash every 8
      for (const run of runs) expect(Math.abs(run - 4)).toBeLessThanOrEqual(1)
    })

    test("the node's dash draws what erasing and drawing again with the dashes draws, batched or kept, a pixel line's dashes in CSS pixels at any resolution", async () => {
      for (const mode of ['batch', 'no-batch'])
        for (const resolution of [1, 2]) {
          const { differ, lit } = await play('dashFieldLikeRedrawn', {
            batchMode: mode,
            resolution,
          })
          expect(lit).toBeGreaterThan(100)
          expect(differ).toBe(0)
        }
    })

    test('solid and dashed smooth nodes in a render group draw as they do walked', async () => {
      const { differ, most, lit } = await play('dashedAmongSolidInRenderGroup')
      expect(lit).toBeGreaterThan(100)
      // as inRenderGroup: an edge pixel may land a level apart (64-bit floats on the CPU, 32 on the GPU)
      expect(most).toBeLessThanOrEqual(1)
      expect(differ).toBeLessThan(20)
    })

    test("a replay with dashes that throws leaves them off: a smooth batch's solid line after it is drawn whole", async () => {
      expect(await play('solidAfterReplayThrew')).toEqual({
        threw: true,
        notRed: 0,
      })
    })

    test('dashes into a smooth batch or recording made without them throw, saying how to make one with them', async () => {
      const said = await play('dashesWithoutDashes')
      expect(said.shapeIntoSolid).toContain('{ dashes: true }')
      expect(said.dashIntoSolid).toContain('{ dashes: true }')
      expect(said.replaySolid).toContain('{ dashes: true }')
      expect(said.replayDashed).toBeNull()
    })

    test('after a lost context comes back it is drawn the same, batched or recorded again', async () => {
      for (const mode of ['batch', 'no-batch']) {
        const { differ, lit } = await play('afterContextLoss', mode)
        expect(lit).toBeGreaterThan(400)
        expect(differ).toBe(0)
      }
    })

    test('batched (moved on the CPU) it draws what kept (moved on the GPU) draws: fills, joins, caps, a pixel line, a gradient, turned, skewed, see-through', async () => {
      const { differ, most, lit } = await play('batchedAndKept')
      expect(lit).toBeGreaterThan(1500)
      // the CPU moves the points in 64-bit floats, the GPU in 32: an edge pixel may land a level apart (seen: 5 bytes of 57 600), never more
      expect(most).toBeLessThanOrEqual(1)
      expect(differ).toBeLessThan(20)
    })

    test('in a render group, recorded in its space, it draws what it draws on its own', async () => {
      const { differ, most, lit } = await play('inRenderGroup')
      expect(lit).toBeGreaterThan(1500)
      // moved into the group's space on the CPU (64-bit floats), then by the group on the GPU (32): an edge pixel may land a level apart
      expect(most).toBeLessThanOrEqual(1)
      expect(differ).toBeLessThan(20)
    })
  })
}
