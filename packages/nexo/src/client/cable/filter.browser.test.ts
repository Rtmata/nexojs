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

    test("a pass and applyFilters read top row first, as Pixi's filters: a framebuffer whose rows run bottom up is refused, saying what to do", async () => {
      const said = await play(page, 'refusedBottomUp')
      expect(said.marks).toEqual([false, true, false]) // which rows run bottom up: only the plain framebuffer's
      const pass = (name: string) =>
        `cable: pass: passes read their ${name} top row first, as Pixi's filters do (vTextureCoord y 0 at the top); this is a framebuffer made without topRowFirst: make it with topRowFirst, or draw its texture with a sprite into one that is`
      expect(said.passInput).toBe(pass('input'))
      expect(said.passFilterInput).toBe(pass('filterInput'))
      expect(said.applyFiltersInput).toBe(
        "cable: applyFilters: filters read their input top row first, as Pixi's do; make the input framebuffer with topRowFirst (borrowed ones are)",
      )
      expect(said.fine).toEqual([null, null]) // an image in, a target of either kind (or the surface) out
    })

    test('a pass, a copy and an upscale keep a picture upright into either row order and the surface', async () => {
      const seen = await play(page, 'upright')
      const redOverBlue = [255, 0]
      expect(seen.passes).toEqual([redOverBlue, redOverBlue, redOverBlue])
      expect(seen.copies).toEqual([redOverBlue, redOverBlue])
      expect(seen.upscaled).toEqual(redOverBlue)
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

    test("uGlobalFrame is where the area sits in the whole target, and the whole's size, in real pixels: as given, in every pass of applyFilters; the pass's own target when not given", async () => {
      const seen = await play(page, 'globalFrame')
      expect(seen.given).toEqual([30, 40, 200, 100])
      expect(seen.own).toEqual([0, 0, 3, 2])
      expect(seen.filters).toEqual([30, 40, 200, 100])
    })

    test("uOutputFrame.xy is 0 on the earlier passes, and on the last the area's corner in the target, where it draws: Pixi's", async () => {
      expect(await play(page, 'outputFrame')).toEqual([0, 0, 3, 2])
    })

    test('the last pass draws straight into the target at its own resolution, mixed by blend over what it holds', async () => {
      const [BLUE, MAGENTA] = [
        [0, 0, 255, 255],
        [255, 0, 255, 255],
      ]
      expect(await play(page, 'straightIn')).toEqual([BLUE, MAGENTA, BLUE])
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

    test('a later pass reads uFilterInput at its own points even when the filter received a picture of another size than the framebuffers lent', async () => {
      expect(await play(page, 'receivedOtherSize')).toEqual([RED, BLUE])
    })

    test('a pass that throws gives back the framebuffers its filters borrowed: a broken filter on every frame makes no new ones', async () => {
      expect(await play(page, 'brokenPassGivesBack')).toEqual({
        compiles: [false, false, false],
        made: 1,
      })
    })

    test('a resolution or targetResolution that is not a number above 0 throws, saying so', async () => {
      expect(await play(page, 'resolutionMistakes')).toEqual({
        resolution:
          "cable: pass: resolution is 0; it's real pixels per unit, a number above 0",
        targetResolution:
          "cable: pass: targetResolution is NaN; it's real pixels per unit, a number above 0",
      })
    })

    test('a framebuffer given back twice, or never lent by the pool, throws, saying so', async () => {
      expect(await play(page, 'giveBackMistakes')).toEqual({
        twice:
          'cable: giveBack: this framebuffer was given back already; borrow it again before giving it back',
        notLent:
          "cable: giveBack: this pool didn't lend this framebuffer; give back only what borrow gave",
      })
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
