/** cable's passes, filter chains and pool in real engines: pixels read back. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Browser, Page } from 'playwright'
import { glEngines } from './gl.fixture'

const entry = new URL('./filter.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

const play = (page: Page, name: string) =>
  page.evaluate((name) => (window as any).filterTest[name](), name)

const [RED, BLUE] = [
  [255, 0, 0, 255],
  [0, 0, 255, 255],
]

for (const [name, launch, skip] of glEngines) {
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  let browser: Browser
  if (!skip) browser = await launch()
  describe.skipIf(skip)(`passes and filters in ${name}`, () => {
    let page: Page

    beforeAll(async () => {
      page = await browser.newPage()
      await page.setContent('<!doctype html><title>filters</title>')
      await page.addScriptTag({ content: code })
    })
    afterAll(async () => {
      await browser?.close()
    })

    test('pass, applyFilters and upscale refuse a top-row-first framebuffer or texture, saying what to do', async () => {
      const said = await play(page, 'refusedTopRowFirst')
      expect(said.marks).toEqual([true, false, false])
      expect(said.pass).toBe(
        'cable: pass: passes draw bottom row first, as filters read them; give it a framebuffer made without topRowFirst',
      )
      expect(said.applyFilters).toBe(
        'cable: applyFilters: filters draw bottom row first; give them a framebuffer made without topRowFirst, and draw its texture into yours',
      )
      expect(said.passInput).toBe(
        'cable: pass: passes read their input bottom row first, as filters draw it; this texture stores its top row first: draw it with a sprite into a framebuffer made without topRowFirst first',
      )
      expect(said.passFilterInput).toBe(
        'cable: pass: passes read their filterInput bottom row first, as filters draw it; this texture stores its top row first: draw it with a sprite into a framebuffer made without topRowFirst first',
      )
      expect(said.applyFiltersInput).toBe(
        'cable: applyFilters: filters read their input bottom row first; this one stores its top row first: draw its texture with a sprite into a framebuffer made without topRowFirst first',
      )
      expect(said.upscale).toBe(
        'cable: upscale reads its input bottom row first, as a framebuffer draws it; this texture stores its top row first: draw it with a sprite instead',
      )
    })

    test('a pass draws its input through its fragment', async () => {
      expect(await play(page, 'inverted')).toEqual([
        [0, 255, 255, 255],
        [255, 255, 0, 255],
      ])
    })

    test('uInputSize is the input texture size', async () => {
      expect(await play(page, 'inputSize')).toEqual([2, 1, 0, 255])
    })

    test('filters run in order, each reading the last', async () => {
      expect(await play(page, 'chained')).toEqual([
        [0, 255, 255, 255],
        [0, 255, 0, 255],
      ])
    })

    test("a filter's passes run in order too", async () => {
      expect(await play(page, 'passes')).toEqual(await play(page, 'chained'))
    })

    test('a pass declaring uFilterInput reads what its filter received, after other passes changed it', async () => {
      expect(await play(page, 'received')).toEqual([RED, BLUE])
      expect(await play(page, 'receivedAfter')).toEqual([
        RED,
        [255, 0, 255, 255],
      ])
    })

    test('with no plans, the input is copied', async () => {
      expect(await play(page, 'disabled')).toEqual([RED, BLUE])
    })

    test("a filter's uniforms reach its passes", async () => {
      const [r, g, b] = await play(page, 'sharedUniforms')
      expect([r, g, b].every((v: number) => Math.abs(v - 128) <= 1)).toBe(true)
    })

    test('a pass draws only its area, and uInputClamp keeps reads inside it', async () => {
      expect(await play(page, 'clamped')).toEqual([RED, [0, 0, 0, 0]])
    })

    test('framebuffers are lent at a power of two, or the surface side when that fits', async () => {
      expect(await play(page, 'fitted')).toEqual([
        [4, 4],
        [8, 2],
        [1, 1],
      ])
    })

    test('a surface of a new size frees the framebuffers waiting', async () => {
      expect(await play(page, 'resized')).toBe(false)
    })

    test('a framebuffer given back is lent again; one lent out is not', async () => {
      expect(await play(page, 'pooled')).toEqual([true, false])
    })
  })
}
