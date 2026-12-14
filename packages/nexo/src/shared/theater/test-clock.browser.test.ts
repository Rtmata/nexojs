/** The test clock in Chrome: what the page does to its animations between advances. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { chromium, type Browser, type Page } from 'playwright'
import { bundle, chrome, clockedPage } from '../../client/theater/page.fixture'
import { testClock } from './test-clock'

let browser: Browser
// Launched outside any hook or test: when a test times out,
// bun kills every process they started.
if (chrome) browser = await chromium.launch({ channel: 'chrome' })
let code: string

/** The current time of `#a`'s first animation. */
const timeOfA = (page: Page) =>
  page.evaluate(
    () => document.getElementById('a')!.getAnimations()[0]!.currentTime,
  )

/**
 * Frames rendered until the document's real timeline has moved `ms`, as
 * the page renders while the measured flash checker takes screenshots:
 * only then does that timeline move a playing animation. Each screenshot
 * renders a frame. (Chrome sometimes refuses a page's first capture; a
 * frame is all this needs.)
 */
async function framesFor(page: Page, ms: number): Promise<void> {
  const now = () => page.evaluate(() => Number(document.timeline.currentTime))
  const start = await now()
  do await page.screenshot().catch(() => undefined)
  while ((await now()) - start < ms)
}

describe.skipIf(!chrome)('testClock in Chrome', () => {
  beforeAll(async () => {
    code = await bundle()
  })

  afterAll(async () => {
    await browser?.close()
  })

  test('after the page plays an animation, the real time until the next advance does not count', async () => {
    const { page, clock } = await clockedPage(browser, code, '<p id="a">a</p>')
    await page.evaluate(() => {
      document.getElementById('a')!.animate({ opacity: [0, 1] }, 1000)
    })
    await clock.advance(160)
    await page.evaluate(() => {
      const a = document.getElementById('a')!.getAnimations()[0]!
      a.pause()
      a.play()
    })
    await framesFor(page, 200)
    await clock.advance(16)
    expect(await timeOfA(page)).toBeCloseTo(176, 0)
  })

  test("between advances, real time doesn't move the page's clock: performance.now and theater's values stay put", async () => {
    const { page } = await clockedPage(browser, code, '<p id="a">a</p>')
    const before = await page.evaluate(() => performance.now())
    await page.waitForTimeout(200)
    expect(await page.evaluate(() => performance.now())).toBe(before)
  })

  test('a WAAPI animation made after the last advance is held at its start until the next one', async () => {
    const { page, clock } = await clockedPage(browser, code, '<p id="a">a</p>')
    await clock.advance(16)
    await page.evaluate(() => {
      document.getElementById('a')!.animate({ opacity: [0, 1] }, 1000)
    })
    await framesFor(page, 200)
    expect(await timeOfA(page)).toBe(0)
    await clock.advance(16)
    expect(await timeOfA(page)).toBeCloseTo(16, 0)
  })

  test('advance(0) holds a CSS transition that just started at its start', async () => {
    const { page, clock } = await clockedPage(
      browser,
      code,
      '<style>#a { transition: translate 1000ms linear }</style><p id="a">a</p>',
    )
    await page.evaluate(() => {
      const a = document.getElementById('a')!
      a.getBoundingClientRect() // the start style, before the change
      a.style.translate = '0 100px'
    })
    await framesFor(page, 200)
    await clock.advance(0)
    expect(await timeOfA(page)).toBe(0)
    await clock.advance(16)
    expect(await timeOfA(page)).toBeCloseTo(16, 0)
  })

  test("theater's scroll animation follows the page scroll, and advance leaves it to the scroll", async () => {
    const { page, clock } = await clockedPage(
      browser,
      code,
      '<style>body { margin: 0 } #a { margin-top: 1500px; height: 200px } #rest { height: 2300px }</style><p id="a">a</p><div id="rest"></div>',
    )
    await page.evaluate(() => {
      const { animate, scroll } = (window as any).theater
      const a = document.getElementById('a')!
      scroll(animate(a, { opacity: [0, 1] }, { easing: 'linear' }), {
        subject: a,
        signal: new AbortController().signal,
      })
    })
    const opacity = () =>
      page.evaluate(() =>
        Number(getComputedStyle(document.getElementById('a')!).opacity),
      )
    // The scroll moves the animation on a frame of its own: render frames
    // until it has, then advance the clock, which leaves it to the scroll.
    const opacityAt = async (y: number) => {
      const before = await opacity()
      await page.evaluate((y) => window.scrollTo(0, y), y)
      do await page.screenshot().catch(() => undefined)
      while ((await opacity()) === before)
      await clock.advance(16)
      return opacity()
    }
    // the view's cover runs from 1500 − 720 = 780 to 1700: 920 px
    expect(await opacityAt(780 + 460)).toBeCloseTo(0.5, 1)
    expect(await opacityAt(780 + 230)).toBeCloseTo(0.25, 1)
  })

  test('testClock pauses the page however long the way to the page takes', async () => {
    // Playwright's clock follows real time until paused and syncs at least
    // every 100 ms: a slow trip to pauseAt lets it run past any time read before
    const page = await browser.newPage()
    const slowPage = Object.assign(Object.create(page), {
      clock: Object.assign(Object.create(page.clock), {
        pauseAt: async (time: number) => {
          await Bun.sleep(150)
          await page.clock.pauseAt(time)
        },
      }),
    }) as Page
    await testClock(slowPage)
    const before = await page.evaluate(() => performance.now())
    await page.waitForTimeout(200)
    expect(await page.evaluate(() => performance.now())).toBe(before)
  })

  test('advance refuses a negative or NaN time', async () => {
    const { clock } = await clockedPage(browser, code, '<p id="a">a</p>')
    for (const ms of [-16, NaN])
      await expect(clock.advance(ms)).rejects.toThrow(
        'theater: advance needs a finite number of ms, 0 or more',
      )
  })

  test('a CSS animation paused by animation-play-state stays put until CSS lets it go', async () => {
    const css =
      '<style>@keyframes rise { to { translate: 0 40px } } #a { animation: rise 400ms linear; animation-play-state: paused }</style>'
    const { page, clock } = await clockedPage(
      browser,
      code,
      `${css}<p id="a">a</p>`,
    )
    await clock.advance(160)
    expect(await timeOfA(page)).toBe(0)
    const playState = (state: string) =>
      page.evaluate((state) => {
        document.getElementById('a')!.style.animationPlayState = state
      }, state)
    await playState('running')
    await clock.advance(96)
    expect(await timeOfA(page)).toBeCloseTo(96, 0)
    await playState('paused')
    await clock.advance(96)
    expect(await timeOfA(page)).toBeCloseTo(96, 0)
  })

  test('a finish or a seek before the first advance is where the clock goes on from', async () => {
    const { page, clock } = await clockedPage(
      browser,
      code,
      '<p id="a">a</p><p id="b">b</p>',
    )
    await page.evaluate(() => {
      document
        .getElementById('a')!
        .animate({ opacity: [0, 1] }, { duration: 300, fill: 'forwards' })
        .finish()
      const b = document.getElementById('b')!.animate({ opacity: [0, 1] }, 1000)
      b.currentTime = 100
    })
    await framesFor(page, 50)
    await clock.advance(16)
    const [a, b] = await page.evaluate(() =>
      ['a', 'b'].map((id) => {
        const el = document.getElementById(id)!
        const animation = el.getAnimations()[0]
        return [
          animation?.playState,
          animation?.currentTime,
          getComputedStyle(el).opacity,
        ]
      }),
    )
    expect(a![0]).toBe('finished')
    expect(a![2]).toBe('1') // at its end, whatever its time reads past it
    expect(b![1]).toBeCloseTo(116, 0)
  })

  test("a page's finish stays finished at once: its finished resolves without an advance", async () => {
    const { page } = await clockedPage(browser, code, '<p id="a">a</p>')
    const seen = await page.evaluate(async () => {
      const a = document.getElementById('a')!.animate({ opacity: [0, 1] }, 300)
      a.finish()
      const state = a.playState
      await a.finished
      return state
    })
    expect(seen).toBe('finished')
  })

  test('a finished animation keeps its finished promise across advances', async () => {
    const { page, clock } = await clockedPage(browser, code, '<p id="a">a</p>')
    await page.evaluate(() => {
      const w = window as any
      w.a = document
        .getElementById('a')!
        .animate({ opacity: [0, 1] }, { duration: 100, fill: 'forwards' })
    })
    await clock.advance(120)
    await page.evaluate(() => ((window as any).p = (window as any).a.finished))
    await clock.advance(100)
    expect(
      await page.evaluate(
        () => (window as any).p === (window as any).a.finished,
      ),
    ).toBe(true)
  })

  test('an animation at playback rate 0 stands still, and the others still move', async () => {
    const { page, clock } = await clockedPage(
      browser,
      code,
      '<p id="a">a</p><p id="b">b</p>',
    )
    await page.evaluate(() => {
      const still = document
        .getElementById('b')!
        .animate({ opacity: [0, 1] }, 1000)
      still.playbackRate = 0
      document.getElementById('a')!.animate({ opacity: [0, 1] }, 1000)
    })
    await clock.advance(32)
    expect(await timeOfA(page)).toBeCloseTo(32, 0)
  })
})
