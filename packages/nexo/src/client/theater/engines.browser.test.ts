/**
 * theater in the three engines, on the test clock: `finished`'s waits,
 * a synthetic pointer, the test clock and the flash checker under a
 * strict CSP.
 */
import { describe, expect, test } from 'bun:test'
import {
  chromium,
  firefox,
  webkit,
  type Browser,
  type BrowserType,
  type Page,
} from 'playwright'
import { flashes } from '../../shared/theater/flashes'
import { testClock, type TestClock } from '../../shared/theater/test-clock'
import { bundle } from './page.fixture'

const engines: [string, BrowserType][] = [
  ['chromium', chromium],
  ['webkit', webkit],
  ['firefox', firefox],
]

const code = await bundle()

/** A fresh page with `window.theater`, `html` in its body, time moving only on `advance`. */
async function clockedPage(
  browser: Browser,
  html: string,
): Promise<{ page: Page; clock: TestClock }> {
  const page = await browser.newPage()
  const clock = await testClock(page)
  await page.setContent(`<!doctype html><title>theater</title><body>${html}`)
  await page.evaluate(async (code) => {
    const blob = new Blob([code], { type: 'text/javascript' })
    ;(window as any).theater = await import(URL.createObjectURL(blob))
  }, code)
  return { page, clock }
}

const done = (page: Page) => page.evaluate(() => (window as any).done === true)

/** A page that allows no script but its own: no inline code, no eval. */
const STRICT =
  '<!doctype html><meta http-equiv="Content-Security-Policy" content="script-src \'self\'"><title>strict</title><p>still</p>'

// Launched outside any hook or test: when a test times out,
// bun kills every process they started.
const browsers = await Promise.all(engines.map(([, engine]) => engine.launch()))

for (const [i, [name]] of engines.entries()) {
  const browser = browsers[i]!
  describe(`theater in ${name}`, () => {
    test('finished with a name waits for that animation to end, past 4 s', async () => {
      const { page, clock } = await clockedPage(
        browser,
        '<style>@keyframes long { to { opacity: 0.5 } } #p { animation: long 10s linear }</style><p id="p">p</p>',
      )
      await clock.advance(0)
      await page.evaluate(() => {
        const w = window as any
        w.theater
          .finished(document.getElementById('p'), { name: 'long' })
          .then(() => (w.done = true))
      })
      await clock.advance(5000)
      expect(await done(page)).toBe(false)
      await clock.advance(5100)
      expect(await done(page)).toBe(true)
    }, 60_000)

    test('finished waits for a reversed animation to go back to its start', async () => {
      const { page, clock } = await clockedPage(browser, '<p id="p">p</p>')
      await page.evaluate(() => {
        const w = window as any
        w.a = document
          .getElementById('p')!
          .animate({ opacity: [0, 1] }, { duration: 2000 })
      })
      await clock.advance(1904)
      await page.evaluate(() => {
        const w = window as any
        w.a.reverse()
        w.theater
          .finished(document.getElementById('p'))
          .then(() => (w.done = true))
      })
      await clock.advance(800)
      expect(await done(page)).toBe(false)
      await clock.advance(1200)
      expect(await done(page)).toBe(true)
    }, 60_000)

    test('a synthetic pointer moves a drag (a secure page, where getCoalescedEvents exists)', async () => {
      const page = await browser.newPage()
      await page.route('https://theater.test/', (route) =>
        route.fulfill({
          contentType: 'text/html',
          body: '<!doctype html><title>theater</title><div id="shelf" style="width: 300px; height: 100px"></div>',
        }),
      )
      await page.goto('https://theater.test/')
      await page.evaluate(async (code) => {
        const blob = new Blob([code], { type: 'text/javascript' })
        ;(window as any).theater = await import(URL.createObjectURL(blob))
      }, code)
      const translate = await page.evaluate(() => {
        const shelf = document.getElementById('shelf')!
        ;(window as any).theater.drag(shelf, {
          signal: new AbortController().signal,
          axis: 'x',
        })
        const at = (type: string, x: number) =>
          new PointerEvent(type, {
            pointerId: 7,
            clientX: x,
            clientY: 50,
            button: 0,
            bubbles: true,
          })
        shelf.dispatchEvent(at('pointerdown', 100))
        document.dispatchEvent(at('pointermove', 160))
        return getComputedStyle(shelf).translate
      })
      expect(translate).toBe('60px')
    })

    test('an animation a timer makes partway through a step gets only the rest of it', async () => {
      const { page, clock } = await clockedPage(browser, '<p id="p">p</p>')
      await page.evaluate(() => {
        const w = window as any
        setTimeout(() => {
          w.a = document
            .getElementById('p')!
            .animate({ opacity: [0, 1] }, { duration: 100 })
        }, 8)
      })
      await clock.advance(16)
      const time = await page.evaluate(() => (window as any).a.currentTime)
      expect(time).toBeCloseTo(8, 0)
    })

    test('the test clock and the flash checker work on a page whose CSP forbids eval', async () => {
      const page = await browser.newPage()
      await page.setContent(STRICT)
      const clock = await testClock(page)
      const report = await flashes(page, { seconds: 0.1, clock })
      expect(report.failures).toEqual([])
    }, 60_000)
  })
}

describe('theater in the engines: closing', () => {
  test('the browsers close', async () => {
    await Promise.all(browsers.map((browser) => browser.close()))
  })
})
