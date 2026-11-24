/** island's filters in real engines: pixels where they should be. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Browser, Page } from 'playwright'
import { glEngines } from '../cable/gl.fixture'

const entry = new URL('./filters.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

const play = (page: Page, name: string, arg?: unknown) =>
  page.evaluate(
    ([name, arg]) => (window as any).filtersTest[name as string](arg),
    [name, arg] as const,
  )

const near = (value: number, expected: number) =>
  Math.abs(value - expected) <= 3
const near1 = (value: number, expected: number) =>
  Math.abs(value - expected) <= 1 // a scene pixel either way: a filter at half resolution draws in steps of two
const [CYAN, BLACK, RED] = [
  [0, 255, 255, 255],
  [0, 0, 0, 255],
  [255, 0, 0, 255],
]

for (const [name, launch, skip] of glEngines) {
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  let browser: Browser
  if (!skip) browser = await launch()
  describe.skipIf(skip)(`filters in ${name}`, () => {
    let page: Page

    beforeAll(async () => {
      page = await browser.newPage()
      await page.setContent(
        '<!doctype html><title>filters</title><body style="margin:0">',
      )
      await page.addScriptTag({ content: code })
    })
    afterAll(async () => {
      await browser?.close()
    })

    test('a filter draws over its node only', async () => {
      expect(await play(page, 'inverted')).toEqual([CYAN, BLACK])
    })

    test('padding gives a filter room around the node', async () => {
      expect(await play(page, 'padded', 4)).toEqual([255, 0])
      expect((await play(page, 'padded', 0))[0]).toBe(0) // without it, nothing leaves the node's own area
    })

    test("the node's mask cuts what its filters drew", async () => {
      expect(await play(page, 'masked')).toEqual([CYAN, BLACK])
    })

    test('a filter with antialias smooths the edges drawn into it', async () => {
      const smooth = await play(page, 'edge', { antialias: true })
      if (smooth.samples < 2) {
        console.warn(
          `${name} gives no multisampling here (MAX_SAMPLES ${smooth.samples}): its smooth edge is not checked`,
        )
      } else expect(smooth.grey).toBeGreaterThan(5)
      const sharp = { antialias: false, surface: true } // false wins, even on an antialiased surface
      expect((await play(page, 'edge', sharp)).grey).toBe(0) // every pixel is in or out
    })

    test("a filter's antialias 'inherit' follows the surface: smooth on an antialiased one, sharp on one that isn't", async () => {
      const inherit = 'inherit'
      const smooth = await play(page, 'edge', {
        antialias: inherit,
        surface: true,
      })
      if (!smooth.surface || smooth.samples < 2) {
        console.warn(
          `${name} gives no antialiased surface here (MAX_SAMPLES ${smooth.samples}): its smooth edge is not checked`,
        )
      } else expect(smooth.grey).toBeGreaterThan(5)
      const sharp = await play(page, 'edge', { antialias: inherit })
      expect([sharp.surface, sharp.grey]).toEqual([false, 0])
    })

    test('a node drawn apart by an advanced blend mode or a soft mask alone is as smooth as the surface', async () => {
      for (const apart of ['blend', 'soft']) {
        const smooth = await play(page, 'edge', { apart, surface: true })
        if (!smooth.surface || smooth.samples < 2)
          console.warn(
            `${name} gives no antialiased surface here (MAX_SAMPLES ${smooth.samples}): its smooth ${apart} edge is not checked`,
          )
        else expect(smooth.grey).toBeGreaterThan(5)
        const sharp = await play(page, 'edge', { apart })
        expect([apart, sharp.surface, sharp.grey]).toEqual([apart, false, 0]) // apart: which one failed
      }
    })

    test("'inherit' follows where the node is drawn: a framebuffer given to draw, a parent filter's room", async () => {
      const cases = [
        { into: false, surface: true }, // a sharp framebuffer on a smooth surface: sharp
        { parent: false, surface: true }, // a parent filter that says false: sharp
      ]
      for (const where of cases)
        expect([where, (await play(page, 'edge', where)).grey]).toEqual([
          where,
          0,
        ])
      const smooth = await play(page, 'edge', { into: true }) // a smooth framebuffer on a sharp surface
      if (smooth.samples < 2)
        console.warn(
          `${name} gives no multisampling here (MAX_SAMPLES ${smooth.samples}): its smooth framebuffer is not checked`,
        )
      else expect(smooth.grey).toBeGreaterThan(5)
    })

    test("an antialiased filter's node is still cut by its mask", async () => {
      expect(await play(page, 'masked', true)).toEqual([CYAN, BLACK])
    })

    test('the alpha filter fades a group as one picture', async () => {
      const [single, overlap] = await play(page, 'flattened')
      expect([near(single, 128), near(overlap, 128)]).toEqual([true, true])
    })

    test('filters nest: inverted twice is the colour again', async () => {
      expect(await play(page, 'nested')).toEqual(RED)
    })

    test('filters work while drawing into a framebuffer', async () => {
      expect(await play(page, 'inTarget')).toEqual(CYAN)
    })

    test("a filter's passes find each pixel's place in the draw's whole target in uGlobalFrame: alone, inside a filtered group, drawn into a framebuffer", async () => {
      const seen = await play(page, 'wherePixels')
      const expected = [
        [7, 8],
        [14, 5],
      ]
      expect(seen.alone).toEqual(expected)
      expect(seen.nested).toEqual(expected)
      expect(seen.inTarget).toEqual(expected)
    })

    for (const resolution of [1, 2])
      test(`a Pixi shader finds its place on the screen at vTextureCoord * uInputSize.xy + uOutputFrame.xy, the last pass drawn straight there (resolution ${resolution})`, async () => {
        const BLUE = [0, 0, 255, 255]
        expect(await play(page, 'screenPlaced', resolution)).toEqual([
          RED,
          BLUE,
        ])
      })

    test("a filter measures its distances in scene pixels at any resolution, its own or the renderer's", async () => {
      const cases = [
        { resolution: 1 },
        { resolution: 2 },
        { resolution: 1, filterResolution: 0.5 },
        { resolution: 2, filterResolution: 0.5 },
      ]
      let blurAt1: { total: number; start: number; end: number } | undefined
      for (const at of cases) {
        const k = at.resolution
        const row = (kind: string) => play(page, 'spread', { kind, ...at })
        // the outline 4 thick: from 11 to 29, the square's 15 to 25 grown by 4
        const outlined: number[] = await row('outline')
        const lined = outlined.flatMap((a, i) => (a > 127 ? [i] : []))
        const [left, right] = [lined[0]! / k, (lined.at(-1)! + 1) / k]
        expect([at, near1(left, 11), near1(right, 29)]).toEqual([
          at,
          true,
          true,
        ])
        // the shadow alone, 6 to the right: from 21 to 31
        const shadowed: number[] = await row('shadow')
        const dark = shadowed.flatMap((a, i) => (a > 127 ? [i] : []))
        const [from, to] = [dark[0]! / k, (dark.at(-1)! + 1) / k]
        expect([at, near1(from, 21), near1(to, 31)]).toEqual([at, true, true])
        // a blur of 4 across spreads as far, and as much, as at resolution 1
        const blurred: number[] = await row('blur')
        const total = blurred.reduce((sum, a) => sum + a / 255, 0) / k
        const reach = blurred.flatMap((a, i) => (a > 12 ? [i] : []))
        const [start, end] = [reach[0]! / k, (reach.at(-1)! + 1) / k]
        blurAt1 ??= { total, start, end }
        const same = [
          Math.abs(total - blurAt1.total) < 0.5,
          near1(start, blurAt1.start),
          near1(end, blurAt1.end),
        ]
        expect([at, ...same]).toEqual([at, true, true, true])
      }
    })

    test('the filters picture draws', async () => {
      expect(await play(page, 'picture')).toBe(true)
      const picture = process.env.FILTERS_PICTURE // a path, to look at the picture
      if (picture && name === 'chromium')
        await page.locator('canvas').last().screenshot({ path: picture }) // the canvas alone
    })
  })
}
