/** island's meshes in real engines: triangles, a pinned grid, a strip along a path. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Browser, Page } from 'playwright'
import { glEngines } from '../cable/gl.fixture'

const entry = new URL('./mesh.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

const play = (page: Page, name: string) =>
  page.evaluate((name) => (window as any).meshTest[name](), name)

const RED = [220, 40, 40, 255]
const GREEN = [0, 200, 0, 255]

for (const [name, launch, skip] of glEngines) {
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  let browser: Browser
  if (!skip) browser = await launch()
  describe.skipIf(skip)(`meshes in ${name}`, () => {
    let page: Page

    beforeAll(async () => {
      page = await browser.newPage()
      await page.setContent(
        '<!doctype html><title>mesh</title><body style="margin:0">',
      )
      await page.addScriptTag({ content: code })
    })
    afterAll(async () => {
      await browser?.close()
    })

    test("a shaderMesh node draws with its own program, given Pixi's matrices and its tint, in its place and in order with the nodes around it; in a render group and a cached group too", async () => {
      const { plain, renderGroup, cached } = await play(page, 'shadedInTree')
      for (const got of [plain, renderGroup, cached]) {
        // half red over blue (premultiplied red at 0.5 over blue), then green over its right half
        expect(Math.abs(got.left[0]! - 128)).toBeLessThanOrEqual(2)
        expect(Math.abs(got.left[2]! - 127)).toBeLessThanOrEqual(2)
        expect(got.right).toEqual([0, 255, 0, 255])
        expect(got.outside).toEqual([0, 0, 255, 255])
      }
    })

    test('a triangles node draws its own triangle with its texture', async () => {
      expect(await play(page, 'oneTriangle')).toEqual({
        inside: [0, 0, 255, 255],
        outside: [0, 0, 0, 255],
      })
    })

    test('a pinned bendable shows its texture on the quad, warped; outside stays clear', async () => {
      expect(await play(page, 'pinned')).toEqual({
        topLeft: RED,
        topRight: GREEN,
        bottomRight: RED,
        outside: [0, 0, 0, 255],
      })
    })

    test('a path strip covers its path, its width across', async () => {
      expect(await play(page, 'strip')).toEqual({
        on: [255, 255, 255, 255],
        above: [0, 0, 0, 255],
        below: [0, 0, 0, 255],
      })
    })

    test('the mesh picture draws', async () => {
      expect(await play(page, 'picture')).toBe(true)
      const picture = process.env.MESH_PICTURE // a path, to look at the picture
      if (picture && name === 'chromium')
        await page.locator('canvas').last().screenshot({ path: picture })
    })
  })
}
