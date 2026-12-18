/** fitCanvas in real engines, on a display of density 2: the buffer, and a renderer's resolution, follow the CSS size and the density. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import {
  chromium,
  firefox,
  webkit,
  type Browser,
  type BrowserType,
  type Page,
} from 'playwright'

const engines: [string, BrowserType][] = [
  ['chromium', chromium],
  ['webkit', webkit],
  ['firefox', firefox],
]

const entry = new URL('./fit-canvas.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

/** Reads the size once the observer had a frame to report. */
async function sizeOf(page: Page): Promise<number[]> {
  await page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  )
  return page.evaluate(() => (window as any).fitTest.size())
}

for (const [name, engine] of engines) {
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  const browser = await engine.launch()
  describe(`fitCanvas in ${name}`, () => {
    afterAll(async () => {
      await browser?.close()
    })

    test('the buffer is the CSS size times the density, and follows it; abort stops it', async () => {
      const context = await browser.newContext({ deviceScaleFactor: 2 })
      const page = await context.newPage()
      await page.setContent(
        '<!doctype html><title>fit</title><body style="margin:0">',
      )
      await page.addScriptTag({ content: code })
      await page.evaluate(() => (window as any).fitTest.start())
      expect(await sizeOf(page)).toEqual([200, 100])
      await page.evaluate(() => (window as any).fitTest.grow())
      expect(await sizeOf(page)).toEqual([300, 100])
      await page.evaluate(() => {
        ;(window as any).stop.abort()
        ;(window as any).canvas.style.width = '50px'
      })
      expect(await sizeOf(page)).toEqual([300, 100])
      await context.close()
    })

    test('the buffer and the resolution are set when fitCanvas is called, not a frame later', async () => {
      const context = await browser.newContext({ deviceScaleFactor: 2 })
      const page = await context.newPage()
      await page.setContent(
        '<!doctype html><title>fit</title><body style="margin:0">',
      )
      await page.addScriptTag({ content: code })
      expect(
        await page.evaluate(() => (window as any).fitTest.startedSize()),
      ).toEqual([200, 100, 2])
      await context.close()
    })

    for (const [box, css, started, later] of [
      [
        'a border, padding and a transform',
        'display:block;width:100px;height:50px;border:5px solid;padding:3px;transform:scale(0.5)',
        [200, 100],
        [300, 150],
      ],
      [
        'box-sizing: border-box',
        'display:block;box-sizing:border-box;width:100px;height:50px;border:5px solid;padding:3px',
        [168, 68],
        [252, 102],
      ],
    ] as const)
      test(`with ${box}, the buffer is the content box times the density from the start, sized once, and after a change of density`, async () => {
        const context = await browser.newContext({ deviceScaleFactor: 2 })
        const page = await context.newPage()
        await page.setContent(
          '<!doctype html><title>fit</title><body style="margin:0">',
        )
        await page.addScriptTag({ content: code })
        expect(
          await page.evaluate(
            (css) => (window as any).fitTest.startedBoxed(css),
            css,
          ),
        ).toEqual([...started])
        expect(await sizeOf(page)).toEqual([...started])
        expect(
          await page.evaluate(() => (window as any).fitTest.resized().length),
        ).toBe(1)
        await page.evaluate(() => (window as any).fitTest.density(3))
        expect(await sizeOf(page)).toEqual([...later])
        await context.close()
      })

    test('a zoom changes the density and the CSS size in one step: the buffer is the new box times the new density at once, and onResize is told no other size', async () => {
      const context = await browser.newContext({ deviceScaleFactor: 2 })
      const page = await context.newPage()
      await page.setContent(
        '<!doctype html><title>fit</title><body style="margin:0">',
      )
      await page.addScriptTag({ content: code })
      await page.evaluate(() => (window as any).fitTest.start())
      await sizeOf(page)
      expect(
        await page.evaluate(() => (window as any).fitTest.zoom(3, '80px')),
      ).toEqual([240, 150])
      expect(await sizeOf(page)).toEqual([240, 150])
      expect(
        await page.evaluate(() => (window as any).fitTest.resized()),
      ).toEqual([
        { width: 200, height: 100, resolution: 2 },
        { width: 240, height: 150, resolution: 3 },
      ])
      await context.close()
    })

    test('a canvas sized in % inside a box not shown is sized from nothing, not from its percentages read as pixels', async () => {
      const context = await browser.newContext({ deviceScaleFactor: 2 })
      const page = await context.newPage()
      await page.setContent(
        '<!doctype html><title>fit</title><body style="margin:0">',
      )
      await page.addScriptTag({ content: code })
      expect(
        await page.evaluate(() => (window as any).fitTest.startedHidden()),
      ).toEqual([1, 1])
      await context.close()
    })

    test('onResize is called with the size and density on the first sizing and after each change of either, and only then', async () => {
      const context = await browser.newContext({ deviceScaleFactor: 2 })
      const page = await context.newPage()
      await page.setContent(
        '<!doctype html><title>fit</title><body style="margin:0">',
      )
      await page.addScriptTag({ content: code })
      const resized = () =>
        page.evaluate(() => (window as any).fitTest.resized())
      await page.evaluate(() => (window as any).fitTest.start())
      await sizeOf(page) // the observer's first answer: the same size, not told again
      expect(await resized()).toEqual([
        { width: 200, height: 100, resolution: 2 },
      ])
      await page.evaluate(() => (window as any).fitTest.grow())
      await sizeOf(page)
      await page.evaluate(() => (window as any).fitTest.density(3))
      expect(await resized()).toEqual([
        { width: 200, height: 100, resolution: 2 },
        { width: 300, height: 100, resolution: 2 },
        { width: 450, height: 150, resolution: 3 },
      ])
      await page.evaluate(() => (window as any).stop.abort())
      await page.evaluate(() => (window as any).fitTest.density(1))
      expect(await resized()).toHaveLength(3) // stopped: not told
      await context.close()
    })

    test('resolution: Math.max(dpr, 2) draws a page at density 1 at 2 (supersampled), and follows a higher density', async () => {
      const context = await browser.newContext({ deviceScaleFactor: 1 })
      const page = await context.newPage()
      await page.setContent(
        '<!doctype html><title>fit</title><body style="margin:0">',
      )
      await page.addScriptTag({ content: code })
      const resolution = () =>
        page.evaluate(() => (window as any).fitTest.resolution())
      await page.evaluate(() => (window as any).fitTest.start('atLeastTwo'))
      expect([await sizeOf(page), await resolution()]).toEqual([[200, 100], 2])
      await page.evaluate(() => (window as any).fitTest.density(3))
      expect([await sizeOf(page), await resolution()]).toEqual([[300, 150], 3])
      expect(
        await page.evaluate(() => (window as any).fitTest.resized()),
      ).toEqual([
        { width: 200, height: 100, resolution: 2 },
        { width: 300, height: 150, resolution: 3 },
      ])
      await context.close()
    })

    test("resolution: Math.min(dpr, 2) caps a denser display at 2, and the cap goes to a worker's message too", async () => {
      const context = await browser.newContext({ deviceScaleFactor: 3 })
      const page = await context.newPage()
      await page.setContent(
        '<!doctype html><title>fit</title><body style="margin:0">',
      )
      await page.addScriptTag({ content: code })
      const resolution = () =>
        page.evaluate(() => (window as any).fitTest.resolution())
      await page.evaluate(() => (window as any).fitTest.start('atMostTwo'))
      expect([await sizeOf(page), await resolution()]).toEqual([[200, 100], 2])
      expect(
        await page.evaluate(() => (window as any).fitTest.posted('atMostTwo')),
      ).toEqual([
        { type: 'cable:size', width: 200, height: 100, resolution: 2 },
      ])
      await page.evaluate(() => (window as any).fitTest.density(1))
      expect([await sizeOf(page), await resolution()]).toEqual([[100, 50], 1])
      await context.close()
    })

    test('a resolution that gives no number above 0 throws, at the start and at a later change of density', async () => {
      const context = await browser.newContext({ deviceScaleFactor: 2 })
      const page = await context.newPage()
      await page.setContent(
        '<!doctype html><title>fit</title><body style="margin:0">',
      )
      await page.addScriptTag({ content: code })
      const reported: string[] = []
      page.on('pageerror', (error) => reported.push(error.message))
      const thrown = (rule: string) =>
        page.evaluate((rule) => (window as any).fitTest.thrown(rule), rule)
      expect(await thrown('zero')).toBe(
        "cable: fitCanvas's resolution gave 0 for devicePixelRatio 2; it must be a number above 0",
      )
      expect(await thrown('notANumber')).toBe(
        "cable: fitCanvas's resolution gave NaN for devicePixelRatio 2; it must be a number above 0",
      )
      expect(await thrown('wrongAtThree')).toBeNull()
      await page.evaluate(() => (window as any).fitTest.density(3))
      expect(await sizeOf(page)).toEqual([200, 100]) // left as the last right density made it
      expect(reported).toContain(
        "cable: fitCanvas's resolution gave Infinity for devicePixelRatio 3; it must be a number above 0",
      ) // thrown in the density's listener: the page reports it
      await context.close()
    })

    test("a renderer's resolution starts at the density and follows its changes, the buffer with it", async () => {
      const context = await browser.newContext({ deviceScaleFactor: 2 })
      const page = await context.newPage()
      await page.setContent(
        '<!doctype html><title>fit</title><body style="margin:0">',
      )
      await page.addScriptTag({ content: code })
      const resolution = () =>
        page.evaluate(() => (window as any).fitTest.resolution())
      await page.evaluate(() => (window as any).fitTest.start())
      expect([await sizeOf(page), await resolution()]).toEqual([[200, 100], 2])
      await page.evaluate(() => (window as any).fitTest.density(3))
      expect([await sizeOf(page), await resolution()]).toEqual([[300, 150], 3])
      await page.evaluate(() => (window as any).stop.abort())
      await page.evaluate(() => (window as any).fitTest.density(1))
      expect([await sizeOf(page), await resolution()]).toEqual([[300, 150], 3]) // stopped: nothing follows
      await context.close()
    })
  })
}
