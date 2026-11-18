/** Particles in real engines: pixels where their columns say. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Browser, Page } from 'playwright'
import { glEngines } from '../cable/gl.fixture'

const entry = new URL('./particles.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

const play = (page: Page, name: string, arg?: unknown) =>
  page.evaluate(([name, arg]) => (window as any).particlesTest[name](arg), [
    name,
    arg,
  ] as const)

const near = (got: number[], want: number[]) =>
  got.every((c, i) => Math.abs(c - want[i]!) <= 1)

for (const [name, launch, skip] of glEngines) {
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  let browser: Browser
  if (!skip) browser = await launch()
  describe.skipIf(skip)(`particles in ${name}`, () => {
    let page: Page

    beforeAll(async () => {
      page = await browser.newPage()
      await page.setContent('<!doctype html><title>particles</title>')
      await page.addScriptTag({ content: code })
    })
    afterAll(async () => {
      await browser?.close()
    })

    test('each particle lands where its columns and the container put it, in its tint', async () => {
      expect(await play(page, 'placed')).toEqual({
        first: [255, 0, 0, 255],
        second: [0, 255, 0, 255],
        outside: [0, 0, 0, 255],
      })
    })

    test("a particle's alpha and the container's multiply its tint", async () => {
      expect(near(await play(page, 'tinted'), [0, 64, 0, 255])).toBe(true)
    })

    test('rotation and scale turn a particle around its anchor', async () => {
      expect(await play(page, 'turned')).toEqual({
        wide: [255, 255, 255, 255],
        tallGone: [0, 0, 0, 255],
      })
    })

    test('a particle shows its frame, and a changed column shows on the next draw', async () => {
      expect(await play(page, 'framed')).toEqual({
        before: [
          [0, 0, 255, 255],
          [0, 0, 0, 255],
        ],
        after: [
          [0, 0, 0, 255],
          [0, 0, 255, 255],
        ],
      })
    })

    for (const roundPixels of [false, true])
      test(`turned, scaled, anchored, tinted particles land where the CPU's quads did${roundPixels ? ', with roundPixels' : ''}`, async () => {
        const { differing, lit } = await play(page, 'sameAsQuads', roundPixels)
        expect(lit).toBeGreaterThan(200) // they drew something
        expect(differing).toBeLessThanOrEqual(2) // none here in all three; an edge pixel where another GPU rounds otherwise
      })

    test('a static column changed in place shows only after updateParticles', async () => {
      expect(await play(page, 'staticAfterUpdate')).toEqual({
        unchanged: [255, 0, 0, 255],
        updated: [0, 0, 255, 255],
      })
    })

    test('removeParticle keeps the order: the later of two overlapping stays on top', async () => {
      expect(await play(page, 'orderKept')).toEqual({
        before: [0, 255, 0, 255],
        after: [0, 255, 0, 255],
        removed: [0, 0, 0, 255],
      })
    })

    test("the container keeps a node's zIndex, mask and filters", async () => {
      expect(await play(page, 'honoured')).toEqual({
        inside: [0, 255, 0, 255],
        outside: [0, 0, 0, 255],
        covered: [255, 255, 255, 255],
        inverted: [255, 0, 255, 255],
      })
    })

    test('the spiral picture draws', async () => {
      expect(await play(page, 'picture')).toBe(true)
      const picture = process.env.PARTICLES_PICTURE // a path, to look at the picture
      if (picture && name === 'chromium')
        await page.locator('canvas').last().screenshot({ path: picture }) // the canvas alone
    })
  })
}
