/** island's graphics in real engines: shapes where their paths say. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Browser, Page } from 'playwright'
import { glEngines } from '../cable/gl.fixture'

const entry = new URL('./graphics.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

const play = (page: Page, name: string) =>
  page.evaluate((name) => (window as any).graphicsTest[name](), name)

for (const [name, launch, skip] of glEngines) {
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  let browser: Browser
  if (!skip) browser = await launch()
  describe.skipIf(skip)(`graphics in ${name}`, () => {
    let page: Page

    beforeAll(async () => {
      page = await browser.newPage()
      await page.setContent(
        '<!doctype html><title>graphics</title><body style="margin:0">',
      )
      await page.addScriptTag({ content: code })
    })
    afterAll(async () => {
      await browser?.close()
    })

    test("a pixel line covers what a GL line covers on a smooth surface (Pixi's pixel lines are GL lines), at any scale, on whole pixels or between", async () => {
      const cases: {
        scale: number
        ox: number
        differ: number
        lit: number
      }[] = await play(page, 'pixelLineAsGlLines')
      for (const { lit } of cases) expect(lit).toBeGreaterThan(1000) // the lines were drawn
      // Firefox here draws GL lines with Mesa's software rasterizer, whose
      // smooth lines move with the canvas's size (measured: the same lines
      // 0 pixels apart at 400 × 300, 100 at 520 × 520): no oracle
      if (name === 'firefox') return
      expect(cases.map(({ scale, ox, differ }) => [scale, ox, differ])).toEqual(
        cases.map(({ scale, ox }) => [scale, ox, 0]),
      )
    })

    test('a filled rectangle covers its area and nothing else', async () => {
      expect(await play(page, 'filledRect')).toEqual({
        inside: [255, 0, 0, 255],
        outside: [0, 0, 0, 255],
      })
    })

    test("a cut leaves the donut's hole empty", async () => {
      expect(await play(page, 'donut')).toEqual({
        hole: [0, 0, 0, 255],
        ring: [255, 0, 0, 255],
      })
    })

    test('a stroke draws its line as wide as asked', async () => {
      expect(await play(page, 'strokeLine')).toEqual({
        line: [255, 255, 255, 255],
        off: [0, 0, 0, 255],
      })
    })

    test('a shape and a sprite share one batch and keep zIndex order', async () => {
      expect(await play(page, 'sharedBatch')).toEqual({
        top: [0, 0, 255, 255],
        calls: 1,
      })
    })

    test('a linear gradient runs across its shape, painted once for every draw, root and equal gradient, however its colours are written', async () => {
      const { paintings, left, middle, right } = await play(page, 'linearFill')
      expect(paintings).toBe(1)
      expect(left[0]).toBeGreaterThan(240)
      expect(left[2]).toBeLessThan(15)
      expect(right[0]).toBeLessThan(15)
      expect(right[2]).toBeGreaterThan(240)
      expect(Math.abs(middle[0] - middle[2])).toBeLessThan(20) // halfway: as much red as blue
    })

    test('svgOf writes what svg reads back as it was drawn', async () => {
      const { straight, arcs } = await play(page, 'svgRoundTrip')
      expect(straight.lit).toBeGreaterThan(3000) // the shapes were drawn
      expect(straight.apart).toBe(0)
      // svg reads an SVG arc back as Bézier curves, cut a little apart from
      // island's arcs: a few edge pixels of the circle and ellipse flip
      expect(arcs.apart).toBeLessThanOrEqual(20)
    })

    test('image draws a texture as a sprite with the same place and tint does', async () => {
      const { differ, corner } = await play(page, 'imageAsSprite')
      expect(differ).toBe(0)
      // the texture's red corner, tinted: drawn, not left black
      expect(corner!.slice(0, 3)).toEqual([255, 0, 0])
    })

    test('a gradient to a fully see-through CSS colour fades evenly, not through black', async () => {
      const [top, middle, bottom] = await play(page, 'fadeToClear')
      // pink over black fades with its alpha alone: a straight line
      expect(Math.abs(middle! - (top! + bottom!) / 2)).toBeLessThanOrEqual(2)
      expect(top).toBeGreaterThan(65)
    })

    test('a radial gradient fades from its centre to its outer circle', async () => {
      const { centre, corner } = await play(page, 'radialFill')
      expect(centre).toBeGreaterThan(230)
      expect(corner).toBe(0)
    })

    test('a pattern repeats across only; a global texture fill is placed by its matrix and wraps as made; a local one stretches over the shape', async () => {
      expect(await play(page, 'patternFill')).toEqual({
        wraps: ['repeat', 'clamp'],
        tiled: [255, 0, 255, 0, 255, 0],
        placed: [255, 255, 0, 0, 255, 255, 0, 0],
        stretched: [255, 255, 255, 255, 0, 0, 0, 0],
      })
    })

    test("svg draws a file's shapes, holes, gradients and opacities; what it can't draw is reported", async () => {
      const got = await play(page, 'svgFile')
      expect(got.left[0]).toBeGreaterThan(240)
      expect(got.right[2]).toBeGreaterThan(240)
      expect(got.ring).toEqual([0, 255, 0, 255])
      expect(got.hole).toEqual([0, 255, 0, 255]) // winds as its outline: nonzero fills it, as a browser does
      expect(Math.abs(got.circle[0] - 128)).toBeLessThanOrEqual(2)
      expect(got.line).toEqual([255, 255, 0, 255])
      expect(got.reported).toEqual([
        "island: svg: <text> isn't read; it is skipped",
      ])
    })

    test("svg: a gradient over its shape's box spans the whole path, stroked or filled, as a browser paints it", async () => {
      const got = await play(page, 'svgBoxGradient')
      // across 1 to 19 (the stroke's geometry, not its band), and 0 to 20
      for (const left of [got.strokeLeft, got.fillLeft])
        expect(left[0]).toBeGreaterThan(left[2]! + 100)
      for (const right of [got.strokeRight, got.fillRight])
        expect(right[2]).toBeGreaterThan(right[0]! + 100)
      // the path's two bars are one fill; corner to corner of 20 × 10, both bars: the box's 0 to 1 laid over it, so the stripes stay square to the line in the box's 0 to 1
      expect(got.paints[0]).toMatchObject({
        start: [0, 0],
        end: [1, 1],
        matrix: [20, 0, 0, 10, 0, 0],
        textureSpace: 'global',
      })
      // a circle's box is square; an oval's is not, and its circles are ellipses over it (within the hundredth of a pixel its curves are cut to)
      expect(got.paints[1]).toMatchObject({
        center: [0.5, 0.5],
        outerRadius: 0.5,
        textureSpace: 'global',
      })
      const [circle, oval] = [got.paints[1].matrix, got.paints[2].matrix]
      expect(circle.map((n: number) => +n.toFixed(1))).toEqual([
        10, 0, 0, 10, 0, 0,
      ])
      expect(oval.map((n: number) => +n.toFixed(1))).toEqual([
        20, 0, 0, 10, 0, 0,
      ])
      expect(got.reported).toEqual([])
    })

    test("svg paints a linear gradient whose line has no length with its last stop's colour, as SVG says", async () => {
      const got = await play(page, 'svgZeroLengthGradient')
      expect(got.drawn).toEqual([
        { color: [0, 0, 0.5, 0.5], paint: null }, // premultiplied
        { color: [0, 1, 0, 1], paint: null },
      ])
      expect(Math.abs(got.box[2] - 128)).toBeLessThanOrEqual(1) // half a blue over black, rounded either way
      expect(got.file).toEqual([0, 255, 0, 255])
    })

    test("svg places gradients as the browser does: over a box that isn't square, through a gradientTransform, in the file's units stretched", async () => {
      const { most, reported } = await play(page, 'svgGradientsAsBrowser')
      expect(most).toBeLessThanOrEqual(2) // every channel of every pixel: rounding apart, as measured (1)
      expect(reported).toEqual([])
    })

    test('svg fills a path by its fill-rule as the browser does: a hole that winds as its outline, squares that overlap, an outline that crosses itself', async () => {
      const files = await play(page, 'svgFillRulesAsBrowser')
      for (const { most, reported } of files) {
        expect(most).toBeLessThanOrEqual(2) // every channel of every pixel: rounding apart
        expect(reported).toEqual([])
      }
    })

    test('svg reads what a gradient leaves out from the one its href names, as SVG says, and paints a radial one of radius 0 in its last stop', async () => {
      const { most, reported } = await play(page, 'svgGradientsInherited')
      expect(reported).toEqual([])
      expect(most).toBeLessThanOrEqual(2) // every channel of every pixel: rounding apart
    })

    test('svg paints cones, focal circles larger than the circle, radial repeat and reflect, and a focal circle equal to the circle, as the browser does', async () => {
      const { most, reported } = await play(page, 'svgConesAsBrowser')
      expect(reported).toEqual([])
      expect(most).toBeLessThanOrEqual(2) // every channel of every pixel: rounding apart, as measured (1)
    })

    test("svg paints a focal circle equal to the circle in its last stop's colour with pad, and in the stops' average with repeat and reflect", async () => {
      const { drawn, reported } = await play(page, 'svgEqualCircles')
      const blue = [0, 0, 255, 255]
      expect(drawn[0]).toEqual({ inside: blue, outside: blue })
      // lime, red and blue at 0, 0.5 and 1: half red, a quarter lime, a quarter blue
      for (const { inside, outside } of drawn.slice(1)) {
        expect(inside).toEqual(outside)
        const apart = inside.map((n: number, i: number) =>
          Math.abs(n - [127.5, 63.75, 63.75, 255][i]!),
        )
        expect(Math.max(...apart)).toBeLessThanOrEqual(1) // rounding either way
      }
      expect(reported).toEqual([])
    })

    // Firefox paints the last stop's colour with every spread; the SVG Working Group voted for the average
    test.skipIf(name === 'firefox')(
      "svg paints a focal circle equal to the circle in the stops' average with repeat and reflect, as the browser does",
      async () => {
        const { most, reported } = await play(page, 'svgEqualCirclesAsBrowser')
        expect(reported).toEqual([])
        expect(most).toBeLessThanOrEqual(2) // every channel of every pixel: rounding apart
      },
    )

    test('svg paints nothing with a gradient that has no stops, as SVG says', async () => {
      expect(await play(page, 'svgNoStops')).toEqual({
        drawn: 0,
        top: [0, 0, 0, 255],
        bottom: [0, 0, 0, 255],
        reported: [],
      })
    })

    test("svg strokes with the file's linecap, linejoin and miterlimit, SVG's own when unset; a join it can't draw is reported", async () => {
      expect(await play(page, 'svgStrokeEnds')).toEqual({
        styles: [
          { width: 4, cap: 'square', join: 'round', miterLimit: 2 },
          { width: 1, cap: 'butt', join: 'miter', miterLimit: 4 },
          { width: 1, cap: 'butt', join: 'miter', miterLimit: 4 },
        ],
        squareEnd: [255, 0, 0, 255],
        past: [0, 0, 0, 255],
        reported: [
          "island: svg: a <polyline>'s stroke-linejoin is arcs, which isn't drawn; its corners are drawn miter",
        ],
      })
    })

    test('svg fits a viewBox into its width and height as a browser does; a rect with rx ≠ ry and shapes past the viewport are reported, an even-odd hole is not', async () => {
      expect(await play(page, 'svgViewBox')).toEqual({
        red: [255, 0, 0, 255],
        blue: [0, 0, 255, 255],
        beside: [0, 0, 0, 255],
        reported: [
          "island: svg: a <rect>'s corners are 1 wide and 2 high, which isn't read; they are drawn 1 round",
          'island: svg: some shapes reach past the 10 × 8 viewport, which a browser clips; they are drawn whole',
        ],
      })
    })

    test('svg applies transforms down the tree, with the viewBox and to gradients; one that is no transform list is reported and left out, as a browser does', async () => {
      const got = await play(page, 'svgTransforms')
      expect(got.gradientStart[0]).toBeGreaterThan(200)
      expect(got.gradientEnd[2]).toBeGreaterThan(200)
      expect(got).toEqual({
        moved: [255, 0, 0, 255],
        notMoved: [0, 0, 0, 255],
        slanted: [0, 0, 255, 255],
        unslanted: [0, 0, 0, 255],
        upright: [0, 255, 0, 255],
        across: [0, 0, 0, 255],
        unturned: [255, 255, 255, 255],
        gradientStart: expect.any(Array),
        gradientEnd: expect.any(Array),
        reported: [
          `island: svg: <rect>'s transform "rotate(45deg)" isn't a transform list; it is drawn without it, as a browser does`,
        ],
      })
    })

    test("svg skips a path with nothing in it: the shapes after it draw, and the one before isn't painted again in its colour", async () => {
      expect(await play(page, 'svgEmptyPaths')).toEqual({
        first: [
          [255, 0, 0, 255],
          [255, 255, 255, 255],
        ],
        afterStroke: [
          [255, 0, 0, 255],
          [255, 255, 255, 255],
        ],
      })
    })

    test("svg reports a length it doesn't read as a number (a percentage, inherit) and reads an opacity's percentage as a fraction", async () => {
      const got = await play(page, 'svgUnreadNumbers')
      expect(Math.abs(got.half[0] - 128)).toBeLessThanOrEqual(1) // white at half over black
      expect(got).toEqual({
        empty: [0, 0, 0, 255],
        half: expect.any(Array),
        lime: [0, 255, 0, 255],
        reported: [
          `island: svg: <rect width="100%"> isn't read; it is read as 0`,
          `island: svg: <rect height="100%"> isn't read; it is read as 0`,
          `island: svg: <rect stroke-width="inherit"> isn't read; it is drawn with 1`,
        ],
      })
    })

    test('graphics kept on the GPU draw the same pixels as batched: tint, alpha, a turned parent, a gradient, a mask, a blend, a cache, a filter, and sprites before and after', async () => {
      const got = await play(page, 'keptAsBatched')
      expect(got.painted).toBeGreaterThan(20)
      expect(got).toMatchObject({
        differ: 0,
        batchedRecordings: 0,
        keptRecordings: 6, // the turned shapes, the mask's shape, the masked one, the blended, cached and blurred ones
      })
    })

    test('batchMode: auto keeps a large shape on the GPU and not a small one; batch and no-batch decide alone; a kept shape is recorded once per size, and changed it is recorded again into a recording it had', async () => {
      expect(await play(page, 'keptByMode')).toEqual({
        modes: { auto: 1, batch: 0, noBatch: 2 },
        again: 0,
        larger: 1,
        back: 1,
        changed: 1,
        newShape: [0, 0, 255, 255],
      })
    })

    test('a kept shape changed before every draw, never larger, is recorded again into the one recording it had, with no bufferData after its first draw, and shows where it is now; a size no longer drawn is freed at the change after', async () => {
      expect(await play(page, 'keptChanged')).toEqual({
        recordings: 1,
        replayed: 1,
        bufferData: 0,
        where: [0, 0, 0, 255],
        now: [0, 0, 255, 255],
        twoSizes: 2,
        oneSize: 2,
        afterNextChange: 1,
      })
    })

    test('the graphics picture draws', async () => {
      expect(await play(page, 'picture')).toBe(true)
      const picture = process.env.GRAPHICS_PICTURE // a path, to look at the picture
      if (picture && name === 'chromium')
        await page.locator('canvas').last().screenshot({ path: picture }) // the canvas alone
    })
  })
}
