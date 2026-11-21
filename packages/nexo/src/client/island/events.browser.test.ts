/**
 * line's events on an island scene in real engines, with real pointer
 * input from Playwright: the node an event reaches is the one drawn
 * under the pointer, at resolution 1 and 2, with pixelPerfect's zoom,
 * with a canvas shown at another size than its own; touches where the
 * engine gives them; the cursor; preventDefault reaching the page.
 */
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
} from 'bun:test'
import type { Browser, Page } from 'playwright'
import { glEngines, LAUNCH } from '../cable/gl.fixture'

const entry = new URL('./events.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

const call = (page: Page, name: string, ...args: unknown[]) =>
  page.evaluate(
    ([name, args]) =>
      (window as any).eventsTest[name as string](...(args as unknown[])),
    [name, args] as const,
  )
const log = (page: Page): Promise<string[]> =>
  page.evaluate(() => (window as any).eventsTest.log.splice(0))

/** The red square at scene (20, 20), 40 wide; the blue at (120, 20). */
const SQUARES = { red: [20, 20, 40], blue: [120, 20, 40] } as const

for (const [name, launch, skip] of glEngines) {
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  let browser: Browser
  if (!skip) browser = await launch()
  describe.skipIf(skip)(`scene events with real input in ${name}`, () => {
    let page: Page

    // A page of its own for each test: one that runs out of time keeps
    // going in the background, and on a shared page its clicks and
    // `start`s would land in the tests after it.
    beforeEach(async () => {
      page = await browser.newPage()
      await page.setContent(
        '<!doctype html><title>events</title><body style="margin:0;height:3000px">',
      )
      await page.addScriptTag({ content: code })
    })
    afterEach(async () => {
      await page.close()
    })
    afterAll(async () => {
      await browser?.close()
    })

    test('a click reaches the square drawn under the mouse, with enter, over and the cursor', async () => {
      await call(page, 'start', {
        css: [200, 100],
        real: [200, 100],
        ...SQUARES,
      })
      expect(await call(page, 'touchAction')).toBe('none')
      await page.mouse.move(40, 40)
      expect(await call(page, 'cursor')).toBe('pointer')
      await page.mouse.down()
      await page.mouse.up()
      expect(await log(page)).toEqual([
        'pointerover:red:mouse',
        'pointerenter:red:mouse',
        'pointerdown:red:mouse',
        'pointerup:red:mouse',
        'click:red:mouse',
        'pointertap:red:mouse',
      ])
      expect(await call(page, 'colorAt', 40, 40)).toBe('red')
      await page.mouse.move(140, 40, { steps: 4 })
      expect(await log(page)).toEqual([
        'pointerout:red:mouse',
        'pointerleave:red:mouse',
        'pointerover:blue:mouse',
        'pointerenter:blue:mouse',
      ])
      expect(await call(page, 'cursor')).toBe('') // blue asks for none: the canvas's own
    })

    test('resolution 2: the canvas has twice the pixels, the scene the same CSS ones', async () => {
      await call(page, 'start', {
        css: [200, 100],
        real: [400, 200],
        renderer: { resolution: 2 },
        ...SQUARES,
      })
      await page.mouse.click(140, 40)
      await page.mouse.click(70, 40) // past red's right edge (60): nothing
      expect(
        (await log(page)).filter((e) => e.startsWith('pointertap')),
      ).toEqual(['pointertap:blue:mouse'])
      expect(await call(page, 'colorAt', 140, 40)).toBe('blue')
      expect(await call(page, 'colorAt', 70, 40)).toBe('none')
    })

    test('pixelPerfect: a 40 × 20 scene zoomed 5 and centred on 300 × 100, shown at twice that', async () => {
      await call(page, 'start', {
        css: [600, 200],
        real: [300, 100],
        renderer: { pixelPerfect: { referenceResolution: [40, 20] } }, // zoom 5, the scene's (0, 0) at real (50, 0)
        red: [2, 2, 6],
        blue: [30, 10, 6],
      })
      const at = (x: number, y: number) =>
        [(50 + x * 5) * 2, y * 5 * 2] as const // a scene point on the page
      await page.mouse.click(...at(5, 5))
      await page.mouse.click(...at(33, 13))
      await page.mouse.click(...at(9, 5)) // past red's right edge (8)
      expect(
        (await log(page)).filter((e) => e.startsWith('pointertap')),
      ).toEqual(['pointertap:red:mouse', 'pointertap:blue:mouse'])
      expect(await call(page, 'colorAt', ...at(5, 5))).toBe('red')
      expect(await call(page, 'colorAt', ...at(33, 13))).toBe('blue')
      expect(await call(page, 'colorAt', ...at(9, 5))).toBe('none')
    })

    test('released off the canvas: upoutside, and no click', async () => {
      await call(page, 'start', {
        css: [200, 100],
        real: [200, 100],
        ...SQUARES,
      })
      await page.mouse.move(40, 40)
      await page.mouse.down()
      await page.mouse.move(40, 400, { steps: 4 })
      await page.mouse.up()
      const seen = await log(page)
      expect(seen).toContain('pointerupoutside:red:mouse')
      expect(seen.some((e) => e.startsWith('pointertap'))).toBe(false)
      expect(seen.at(-1)).toBe('pointerupoutside:red:mouse')
    })

    test('a right click: contextmenu on the square, its preventDefault keeps the menu shut', async () => {
      await call(page, 'start', {
        css: [200, 100],
        real: [200, 100],
        ...SQUARES,
      })
      await page.mouse.click(40, 40, { button: 'right' })
      expect(await log(page)).toContain('contextmenu:red:mouse')
      expect(await call(page, 'menuPrevented')).toBe(true)
    })

    test('a cancel from the browser reaches what was pressed, and the release clicks nothing', async () => {
      await call(page, 'start', {
        css: [200, 100],
        real: [200, 100],
        ...SQUARES,
      })
      await page.mouse.move(40, 40)
      await page.mouse.down()
      await call(page, 'cancel', await call(page, 'lastPointerId'))
      await page.mouse.up()
      const seen = await log(page)
      expect(seen).toContain('pointercancel:red:mouse')
      expect(seen.some((e) => e.startsWith('pointertap'))).toBe(false)
    })

    test('client and page are the DOM’s: the page scrolled, page moves and client doesn’t', async () => {
      await call(page, 'start', {
        css: [200, 100],
        real: [200, 100],
        ...SQUARES,
      })
      await page.evaluate(() => {
        document.querySelector('canvas')!.style.marginTop = '300px'
        scrollTo(0, 250)
      })
      await page.mouse.click(40, 90) // the canvas's (40, 40)
      const points = await page.evaluate(() =>
        (window as any).eventsTest.points.splice(0),
      )
      await page.evaluate(() => {
        document.querySelector('canvas')!.style.marginTop = ''
        scrollTo(0, 0)
      })
      expect(points).toEqual([{ client: [40, 90], page: [40, 340] }])
    })

    test('a wheel handler’s preventDefault keeps the page from scrolling', async () => {
      await call(page, 'start', {
        css: [200, 100],
        real: [200, 100],
        ...SQUARES,
      })
      // The canvas stays put while the page scrolls under it; every
      // position the page passes through is kept.
      await page.evaluate(() => {
        Object.assign(document.querySelector('canvas')!.style, {
          position: 'fixed',
          top: '0',
          left: '0',
        })
        scrollTo(0, 500)
        const w = window as any
        w.highest = scrollY
        addEventListener(
          'scroll',
          () => (w.highest = Math.max(w.highest, scrollY)),
        )
      })
      await page.mouse.move(40, 40)
      await log(page)
      await page.mouse.wheel(0, 120) // over the red square: its handler prevents it
      await page.mouse.move(40, 300)
      await page.mouse.wheel(0, -50) // beside the canvas: the page scrolls up
      // Wheels are handled in order: once the second has scrolled the page,
      // the first had its turn, and it never took the page down.
      await page.waitForFunction(() => scrollY <= 450)
      const wheels = (await log(page)).filter((e) => e.startsWith('wheel'))
      expect(wheels).toEqual(['wheel:red:120'])
      expect(await page.evaluate(() => (window as any).highest)).toBe(500)
    })

    test('off every node that asks for a cursor, the canvas shows its own, written in its own style; stopping keeps it', async () => {
      await call(page, 'start', {
        css: [200, 100],
        real: [200, 100],
        ...SQUARES,
        canvasCursor: 'crosshair',
      })
      await page.mouse.move(40, 40)
      expect(await call(page, 'cursor')).toBe('pointer')
      await page.mouse.move(140, 40, { steps: 4 })
      expect(await call(page, 'cursor')).toBe('crosshair') // blue asks for none
      await call(page, 'stop')
      expect(await call(page, 'cursor')).toBe('crosshair')
    })

    test('a cursor the page writes on the canvas after events started shows off every node too', async () => {
      await call(page, 'start', {
        css: [200, 100],
        real: [200, 100],
        ...SQUARES,
      })
      await page.evaluate(() => {
        document.querySelector('canvas')!.style.cursor = 'help'
      })
      await page.mouse.move(100, 90) // over the canvas, on no node: its own stays
      expect(await call(page, 'cursor')).toBe('help')
      await page.mouse.move(40, 40)
      expect(await call(page, 'cursor')).toBe('pointer')
      await page.mouse.move(140, 40, { steps: 4 })
      expect(await call(page, 'cursor')).toBe('help')
    })

    test('stopping gives the canvas its own touch-action and cursor back', async () => {
      await call(page, 'start', {
        css: [200, 100],
        real: [200, 100],
        ...SQUARES,
      })
      await page.mouse.move(40, 40)
      await call(page, 'stop')
      expect([
        await call(page, 'touchAction'),
        await call(page, 'cursor'),
      ]).toEqual(['', ''])
    })
  })

  describe.skipIf(skip)(`scene events with a touchscreen in ${name}`, () => {
    test(
      'a tap: touchstart’s pointer events, then tap and pointertap',
      async () => {
        const browser = await launch()
        try {
          const context = await browser.newContext({ hasTouch: true })
          const page = await context.newPage()
          await page.setContent(
            '<!doctype html><title>touch</title><body style="margin:0">',
          )
          await page.addScriptTag({ content: code })
          await call(page, 'start', {
            css: [200, 100],
            real: [200, 100],
            ...SQUARES,
          })
          await page.touchscreen.tap(40, 40)
          await page.waitForFunction(() =>
            (window as any).eventsTest.log.includes('pointertap:red:touch'),
          )
          const seen = await log(page)
          expect(seen).toContain('pointerdown:red:touch')
          expect(seen.filter((e) => /tap/.test(e))).toEqual([
            'tap:red:touch',
            'pointertap:red:touch',
          ])
        } finally {
          await browser.close()
        }
      },
      LAUNCH,
    )
  })
}
