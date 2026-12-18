/** What a renderer holds on a real GPU, in real engines. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Browser, Page } from 'playwright'
import { glEngines } from '../cable/gl.fixture'

const entry = new URL('./resources.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

const play = (page: Page, name: string, argument?: unknown) =>
  page.evaluate(
    ([name, argument]) => (window as any).resourcesTest[name](argument),
    [name, argument] as const,
  )

const none = {
  textures: 0,
  recordings: 0,
  framebuffers: 0,
  particleBuffers: 0,
  gradients: 0,
}

for (const [name, launch, skip] of glEngines) {
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  let browser: Browser
  if (!skip) browser = await launch()
  describe.skipIf(skip)(`a renderer's resources in ${name}`, () => {
    let page: Page

    beforeAll(async () => {
      page = await browser.newPage()
      await page.setContent('<!doctype html><title>resources</title>')
      await page.addScriptTag({ content: code })
    })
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

    test('release frees what the renderer made for a node, everything in it and its mask; drawn again, it is made again and looks the same', async () => {
      const read = await play(page, 'released')
      const all = {
        textures: 1,
        recordings: 2, // the kept graphics and the mask's
        framebuffers: 1,
        particleBuffers: 1,
        gradients: 1,
      }
      expect(read.drawn.counts).toEqual(all)
      expect(read.freed.counts).toEqual({ ...none, gradients: 1 }) // equal gradients share theirs: freed with the renderer
      expect(read.drawn.alive).toBeGreaterThan(0)
      expect(read.freed.alive).toBe(1) // the gradient's texture: every other GL object is deleted
      expect(read.redrawn).toEqual(all)
      expect(read.painted).toBeGreaterThan(4)
      expect(read.differ).toBe(0)
    })

    test('gradients with the same stops share one strip, linear or radial, however placed or wrapped; other stops get their own', async () => {
      // the gradient strips held after each ten frames of new gradients
      expect(await play(page, 'gradients')).toEqual({
        moved: 1,
        grown: 1,
        focalMoved: 1,
        focalTurnedAndGrown: 1,
        linearMovedAndTurned: 1,
        linearSameLook: 1,
        linearOtherStops: 2,
        linearRepeated: 2,
      })
    })

    test('a gradient whose colours change every frame keeps 256 strips at most: the least recently used are freed', async () => {
      expect(await play(page, 'animatedColours')).toBe(256)
    })

    test('a graphics kept on the GPU whose gradient changes every frame keeps 256 strips at most too: each recording again lets go of the strips it read', async () => {
      expect(await play(page, 'animatedColours', 'no-batch')).toBe(256)
    })

    test('more gradients than the renderer keeps, all read in one draw, stay painted for the next: none is painted again', async () => {
      expect(await play(page, 'manyGradientsDrawnAgain')).toBe(0)
    })

    test('one batched smooth node with more gradients than the renderer keeps draws: none is freed before its batch draws it', async () => {
      expect(await play(page, 'manyGradientsInOneSmoothNode')).toBeNull()
    })

    test('what reads a gradient without asking for it again (a render group, a kept graphics, a batched smooth node) still draws it after more gradients than the renderer keeps', async () => {
      const { differ, painted } = await play(page, 'recordedAfterManyGradients')
      expect(painted).toBeGreaterThan(30)
      expect(differ).toBe(0)
    })
  })
}
