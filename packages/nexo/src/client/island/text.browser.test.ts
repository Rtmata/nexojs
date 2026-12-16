/** island's text in real engines: browser-drawn text and signed-distance text, read back as pixels. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Browser, Page } from 'playwright'
import { glEngines } from '../cable/gl.fixture'

const entry = new URL('./text.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()
// DejaVu Sans Mono (Bitstream Vera license), served at http://island.test/late.ttf
const lateFont = await Bun.file(
  new URL('../glyph/fixtures/DejaVuSansMono.ttf', import.meta.url),
).bytes()

const play = (page: Page, name: string) =>
  page.evaluate((name) => (window as any).textTest[name](), name)

for (const [name, launch, skip] of glEngines) {
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  let browser: Browser
  if (!skip) browser = await launch()
  describe.skipIf(skip)(`text in ${name}`, () => {
    let page: Page

    beforeAll(async () => {
      page = await browser.newPage()
      await page.route('http://island.test/late.ttf', (route) =>
        route.fulfill({
          body: Buffer.from(lateFont),
          contentType: 'font/ttf',
          headers: { 'Access-Control-Allow-Origin': '*' },
        }),
      )
      await page.setContent(
        '<!doctype html><title>text</title><body style="margin:0">',
      )
      await page.addScriptTag({ content: code })
    })
    afterAll(async () => {
      await browser?.close()
    })

    test('a text the browser draws shows its fill where its glyph is, nothing past it', async () => {
      const { inside, outside } = await play(page, 'browserText')
      expect(inside).toEqual([255, 0, 0, 255])
      expect(outside).toEqual([0, 0, 0, 255])
    })

    test('a text not drawn yet is measured as a draw will paint it, and left as it was', async () => {
      const { unchanged, before, after } = await play(
        page,
        'measuredBeforeDrawn',
      )
      expect(unchanged).toEqual([0, 0])
      expect(before[0]).toBe(10)
      expect(before[1]).toBeGreaterThan(60)
      for (const i of [1, 2])
        // the drawn canvas is whole pixels: up to one more
        expect(after[i]! - before[i]!).toBeWithin(0, 1)
    })

    test('letterSpacing widens a text by each gap between its letters, none after the last, as Pixi; splitText places its letters with it', async () => {
      const { wider, moved, thrown } = await play(page, 'spaced')
      expect(wider).toBeWithin(9, 11) // the painted canvas is whole pixels: within one
      expect(moved).toBeCloseTo(10, 6)
      expect(thrown).toBe(
        "island: a text's letterSpacing is NaN; it's a number of CSS pixels",
      )
    })

    test('a text changed since its last draw is measured at its new size', async () => {
      const { stale, changed, drawn } = await play(page, 'measuredAfterChange')
      expect(changed).toBeGreaterThan(stale * 2)
      expect(drawn - changed).toBeWithin(0, 1) // the drawn canvas is whole pixels: up to one more
    })

    test('a text asked for its bounds again, nothing changed, is not measured again', async () => {
      const { measures, contexts } = await play(page, 'measuredOnce')
      expect(measures).toBe(0)
      expect(contexts).toBe(0)
    })

    test('a text drawn before its web font arrives loads the font, and is drawn in it once it has', async () => {
      const { arrived, before, drawn, expected } = await play(page, 'lateFont')
      expect(arrived).toBe(true)
      expect(Math.abs(expected - before)).toBeGreaterThan(10) // the fallback was another width
      expect(drawn - expected).toBeWithin(0, 1) // the drawn canvas is whole pixels: up to one more
    })

    test("a text drawn before glyph's loadFont has its font is drawn in it the frame after", async () => {
      const { before, drawn, expected } = await play(page, 'loadFontLate')
      expect(Math.abs(expected - before)).toBeGreaterThan(10) // the fallback was another width
      expect(drawn - expected).toBeWithin(0, 1) // the drawn canvas is whole pixels: up to one more
    })

    test('a text whose style is changed in place is measured at its new size before the next draw', async () => {
      const { before, changed, drawn } = await play(
        page,
        'measuredAfterStyleChange',
      )
      expect(changed / before).toBeCloseTo(2, 1)
      expect(drawn - changed).toBeWithin(0, 1) // the drawn canvas is whole pixels: up to one more
    })

    test("a text's own resolution paints its texture that many pixels per CSS pixel, its size unchanged; null takes the renderer's", async () => {
      const { painted, widths } = await play(page, 'ownResolution')
      expect(painted).toHaveLength(3)
      expect(painted[1]! / painted[0]!).toBeCloseTo(2, 1)
      expect(painted[2]).toBe(painted[0])
      expect(widths[1]! - widths[0]!).toBeWithin(-1, 1) // the painted canvas is whole real pixels: within one CSS pixel
      expect(widths[2]).toBe(widths[0]!)
    })

    test('text and bitmap text colours as CSS, 0xRRGGBB or arrays draw the same pixels', async () => {
      const { differing, red } = await play(page, 'colorForms')
      expect(red).toBeGreaterThan(0)
      expect(differing).toEqual([0, 0])
    })

    test("a text's shadow stays out of its size: its letters, size and bounds are where they are without it, at any anchor; a stroke adds its width", async () => {
      const { anchored, stroke } = await play(page, 'shadowKeptOut')
      for (const { plain, shadowed } of anchored) {
        expect(plain.red[1]).toBeGreaterThan(plain.red[0]) // something red was drawn
        expect(shadowed.red).toEqual(plain.red)
        expect(shadowed.size).toEqual(plain.size)
        expect(shadowed.bounds).toEqual(plain.bounds)
      }
      expect(stroke).toEqual([4, 4])
    })

    test('italics and small capitals draw other letters, in a text and in a font island draws', async () => {
      const { text, bitmap } = await play(page, 'fontStyles')
      for (const differing of [...text, ...bitmap])
        expect(differing).toBeGreaterThan(100)
    })

    test("a text's fill or outline takes graphics' gradients: global ones paint the colours graphics paints; a local one runs over each line; an outline's runs along it and the letters keep theirs", async () => {
      const { most, lines, outline } = await play(page, 'gradientText')
      expect(most).toBeLessThanOrEqual(2)
      expect(lines.worst).toBeLessThanOrEqual(2)
      expect(lines.topRed).toBeGreaterThan(200)
      expect(lines.bottomBlue).toBeGreaterThan(150)
      // along the outline, from red on the left toward blue on the right; no green: the letters' own colour stays inside
      expect(outline.left[0]).toBeGreaterThan(outline.right[0])
      expect(outline.right[2]).toBeGreaterThan(outline.left[2])
      expect(outline.left[1]).toBeLessThan(20)
    })

    test("trim cuts a text to its ink, as Pixi's: its size, anchor and bounds are the ink's, give or take a pixel, its outline included", async () => {
      const { whole, trimmed, outlined } = await play(page, 'trimmed')
      expect(trimmed.size[1]).toBeLessThan(whole.size[1] - 10) // capitals: no room above them or below the line
      for (const { size, bounds, ink } of [trimmed, outlined]) {
        // the box holds the ink, top to bottom exactly
        expect(Math.abs(ink[2] - 20)).toBeLessThanOrEqual(1)
        expect(Math.abs(ink[3] + 1 - 20 - size[1])).toBeLessThanOrEqual(2)
        expect(ink[0]).toBeGreaterThanOrEqual(20)
        expect(ink[1] + 1).toBeLessThanOrEqual(20 + size[0] + 1)
        // side to side too, where measureText gives the ink: WebKit's actualBoundingBoxLeft and Right are the letters' advance
        if (name !== 'webkit') {
          expect(Math.abs(ink[0] - 20)).toBeLessThanOrEqual(1)
          expect(Math.abs(ink[1] + 1 - 20 - size[0])).toBeLessThanOrEqual(2)
        }
        expect(bounds).toEqual([20, 20, size[0], size[1]])
      }
      expect(outlined.size[0]).toBeGreaterThan(trimmed.size[0] + 4) // the outline counts
    })

    test('runs: in one style they draw what one string draws, wrapped alike; each its own colour; a line as high as its tallest font, every run on one baseline', async () => {
      const { differing, colours, tall } = await play(page, 'runs')
      expect(differing).toBe(0)
      expect(colours.left).toEqual([255, 0, 0, 255])
      expect(colours.right).toEqual([0, 0, 255, 255])
      expect(tall.heights[0]).toBe(tall.heights[1])
      expect(Math.abs(tall.bottoms[0]! - tall.bottoms[1]!)).toBeLessThanOrEqual(
        1,
      )
    })

    test("a font island draws keeps its kerning pairs, each in its order, measured by the browser: its words are as wide as the browser's", async () => {
      const { font, browser, pairs } = await play(page, 'kerning')
      expect(pairs).toBeGreaterThan(0)
      expect(Math.abs(font - browser)).toBeLessThanOrEqual(1)
    })

    test("a plain font island draws (distance: false) and a text with scaleMode 'nearest' scale their pixels as blocks; the defaults smooth them", async () => {
      const { plainFont, distanceFont, nearestText, linearText } = await play(
        page,
        'nearest',
      )
      for (const picture of [plainFont, distanceFont, nearestText, linearText])
        expect(picture.lit).toBeGreaterThan(10)
      expect(plainFont.short).toBe(0)
      expect(nearestText.short).toBe(0)
      expect(distanceFont.short).toBeGreaterThan(10)
      expect(linearText.short).toBeGreaterThan(10)
    })

    test('breakWords cuts a word wider than the wrap width over several lines, each no wider than it; without it the word keeps one line', async () => {
      const { kept, broken, line } = await play(page, 'brokenWord')
      expect(kept.height).toBe(line)
      expect(kept.width).toBeGreaterThan(60)
      expect(broken.width).toBeLessThanOrEqual(61)
      expect(broken.height).toBeGreaterThanOrEqual(line * 3)
    })

    test('a signed-distance text four times its size keeps a hard edge', async () => {
      const { inside, outside, ramp, width } = await play(page, 'crisp')
      expect(width).toBeGreaterThan(0)
      expect(inside).toEqual([255, 0, 0, 255])
      expect(outside).toEqual([0, 0, 0, 255])
      expect(ramp).toBeLessThanOrEqual(4) // two edges, a pixel or two of fade each
    })

    test("a bitmap text four times its drawn size keeps a straight edge straight: the N's left stroke moves at most a pixel", async () => {
      const edges: number[] = await play(page, 'straightEdge')
      expect(edges.every((x) => x >= 0)).toBe(true)
      expect(Math.max(...edges) - Math.min(...edges)).toBeLessThanOrEqual(1)
    })

    test('a character the font lacks is reported once, and the rest still draws', async () => {
      expect(await play(page, 'missing')).toEqual([
        'island: bitmapText: "?" is not in the font monospace; add it to its characters',
      ])
    })

    test("a bitmap font's signal ends it: drawing with it afterwards says so", async () => {
      expect(await play(page, 'ended')).toBe(
        'island: the bitmap font monospace was ended (its signal aborted); make another to draw with it',
      )
    })

    test('a bitmap font whose glyph is wider than its atlas throws, saying to make it smaller, instead of writing over its other glyphs', async () => {
      expect(await play(page, 'glyphPastAtlas')).toMatch(
        /^island: bitmapFont: the glyph "█" is \d+ pixels wide with its padding, more than the atlas's 512; make the font with a smaller fontSize: a bitmap text is drawn at any size$/,
      )
    })

    test('a text of no runs measures and draws as an empty string', async () => {
      const { none, empty } = await play(page, 'emptyRuns')
      expect(none).toEqual(empty)
      expect(Number.isFinite(none.width + none.height)).toBe(true)
    })

    test('a bitmap text over sprites takes its own batch: two draw calls', async () => {
      expect(await play(page, 'calls')).toBe(2)
    })

    test('the text picture draws', async () => {
      expect(await play(page, 'picture')).toBe(true)
      const picture = process.env.TEXT_PICTURE // a path, to look at the picture
      if (picture && name === 'chromium')
        await page.locator('canvas').last().screenshot({ path: picture })
    })
  })
}
