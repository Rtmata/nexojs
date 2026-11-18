/** Render groups in real engines. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Browser, Page } from 'playwright'
import { glEngines } from '../cable/gl.fixture'

const entry = new URL('./render-group.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

const play = (page: Page, name: string) =>
  page.evaluate((name) => (window as any).renderGroupTest[name](), name)

for (const [name, launch, skip] of glEngines) {
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  let browser: Browser
  if (!skip) browser = await launch()
  describe.skipIf(skip)(`render groups in ${name}`, () => {
    let page: Page

    beforeAll(async () => {
      page = await browser.newPage()
      await page.setContent('<!doctype html><title>render group</title>')
      await page.addScriptTag({ content: code })
    })
    afterAll(async () => {
      await browser?.close()
    })

    test('a render group draws the same pixels as the walked scene: sprites, a gradient and a stroke, triangles and text in a turned, tinted, faded group; a blurred, a masked, an added and a cached child drawn live between', async () => {
      const got = await play(page, 'asWalked')
      expect(got.painted).toBeGreaterThan(20)
      expect(got).toMatchObject({
        differ: 0,
        walkedRecordings: 0,
        groupRecordings: 2, // the run before the four live children, and the one after
      })
    })

    test('moving, turning, scaling and fading a render group records nothing again, and draws as the walked scene there', async () => {
      expect(await play(page, 'moved')).toEqual({ again: 0, differ: 0 })
    })

    test('a change inside a render group shows only after updateRenderGroup, then as the walked scene', async () => {
      expect(await play(page, 'explicit')).toEqual({
        staleDiffer: 0,
        updatedDiffer: 0,
        changedFromFirst: true,
      })
    })

    test('a text released inside a render group still drawn frees the recording that points at its texture; the next draw records the group again, binds nothing freed, and draws as the walked scene', async () => {
      expect(await play(page, 'released')).toEqual({
        textures: [1, 0, 1], // drawn, released, drawn again
        recordings: [2, 0, 2], // the run holding the text is freed with it, and the other run with it: the group is recorded whole
        recordedAgain: 2,
        freedBinds: { textures: 0, buffers: 0, vertexArrays: 0 },
        differ: 0,
      })
    })

    test('a bitmap font ended while a render group drawing its text is still drawn frees the recording that points at its atlas: the next draw records the group again and binds nothing freed, and with the text still in it throws as a walked draw does', async () => {
      expect(await play(page, 'fontEnded')).toEqual({
        textures: [2, 1], // the scene's text and the atlas; the atlas freed with the font
        recordings: [2, 0], // freed with the atlas: the group is recorded whole again
        recordedAgain: 2,
        freedBinds: { textures: 0, buffers: 0, vertexArrays: 0 },
        differ: 0,
        thrown:
          'island: the bitmap font monospace was ended (its signal aborted); make another to draw with it',
      })
    })
  })
}
