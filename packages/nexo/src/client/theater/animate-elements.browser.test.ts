/**
 * `animateElements` in the three engines, on the test clock: what
 * `animate` does to an element, WAAPI only.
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
import { testClock, type TestClock } from '../../shared/theater/test-clock'
import { animateElements } from './animate-elements'

const engines: [string, BrowserType][] = [
  ['chromium', chromium],
  ['webkit', webkit],
  ['firefox', firefox],
]

const entry = new URL('./animate-elements.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'esm' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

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

const style = (page: Page, id: string, property: string) =>
  page.evaluate(
    ([id, property]) =>
      getComputedStyle(document.getElementById(id!)!).getPropertyValue(
        property!,
      ),
    [id, property],
  )

const inline = (page: Page, id: string) =>
  page.evaluate((id) => document.getElementById(id)!.getAttribute('style'), id)

// Launched outside any hook or test: when a test times out,
// bun kills every process they started.
const browsers = await Promise.all(engines.map(([, engine]) => engine.launch()))

for (const [i, [name]] of engines.entries()) {
  const browser = browsers[i]!
  describe(`animateElements in ${name}`, () => {
    test('its end stays, written inline, and the animation is retired; finished resolves', async () => {
      const { page, clock } = await clockedPage(browser, '<p id="a">a</p>')
      await page.evaluate(() => {
        const w = window as any
        w.anim = w.theater.animateElements(
          document.getElementById('a'),
          { opacity: [0, 1] },
          { duration: 400, easing: 'linear' },
        )
        w.anim.finished.then(() => (w.done = true))
      })
      await clock.advance(200)
      expect(Number(await style(page, 'a', 'opacity'))).toBeCloseTo(0.5, 1)
      await clock.advance(220)
      expect(await inline(page, 'a')).toBe('opacity: 1;')
      const left = await page.evaluate(() => ({
        animations: document.getElementById('a')!.getAnimations().length,
        done: (window as any).done,
      }))
      expect(left).toEqual({ animations: 0, done: true })
    })

    test('aborting stops it where it is; cancel() goes back to the start', async () => {
      const { page, clock } = await clockedPage(
        browser,
        '<p id="a">a</p><p id="b">b</p>',
      )
      await page.evaluate(() => {
        const w = window as any
        const { animateElements } = w.theater
        w.stop = new AbortController()
        animateElements(
          document.getElementById('a'),
          { opacity: [0, 1] },
          { duration: 400, easing: 'linear', signal: w.stop.signal },
        )
        w.b = animateElements(
          document.getElementById('b'),
          { opacity: [0, 1] },
          { duration: 400, easing: 'linear' },
        )
      })
      await clock.advance(200)
      await page.evaluate(() => {
        ;(window as any).stop.abort()
        ;(window as any).b.cancel()
      })
      expect(Number(await style(page, 'a', 'opacity'))).toBeCloseTo(0.5, 1)
      expect(await inline(page, 'b')).toBeNull()
      expect(await style(page, 'b', 'opacity')).toBe('1')
    })

    test("reduced motion: what moves jumps, opacity still fades; reduce: 'jump' ends it all at once", async () => {
      const { page, clock } = await clockedPage(
        browser,
        '<p id="a">a</p><p id="b">b</p>',
      )
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.evaluate(() => {
        const { animateElements } = (window as any).theater
        animateElements(
          document.getElementById('a'),
          { opacity: [0, 1], translate: ['0 24px', '0 0'] },
          { duration: 400, easing: 'linear' },
        )
        animateElements(
          document.getElementById('b'),
          { opacity: [0, 1] },
          { duration: 400, reduce: 'jump' },
        )
      })
      await clock.advance(200)
      expect(await style(page, 'a', 'translate')).toBe('0px')
      expect(Number(await style(page, 'a', 'opacity'))).toBeCloseTo(0.5, 1)
      expect(await style(page, 'b', 'opacity')).toBe('1')
    })

    test('a delay function gives each element its own (stagger), and a list answers as one Animation', async () => {
      const { page, clock } = await clockedPage(
        browser,
        '<p class="c" id="c0">0</p><p class="c" id="c1">1</p>',
      )
      await page.evaluate(() => {
        const w = window as any
        w.group = w.theater.animateElements(
          document.querySelectorAll('.c'),
          { opacity: [0, 1] },
          {
            duration: 400,
            easing: 'linear',
            delay: (i: number, count: number) => (i * 400) / count,
          },
        )
        w.group.finished.then(() => (w.done = true))
      })
      await clock.advance(300)
      expect(Number(await style(page, 'c0', 'opacity'))).toBeCloseTo(0.75, 1)
      expect(Number(await style(page, 'c1', 'opacity'))).toBeCloseTo(0.25, 1)
      await page.evaluate(() => (window as any).group.pause())
      expect(await page.evaluate(() => (window as any).group.playState)).toBe(
        'paused',
      )
      await page.evaluate(() => (window as any).group.play())
      await clock.advance(320)
      expect(await page.evaluate(() => (window as any).done)).toBe(true)
    })

    test("its timing is animate's for the same options, the speed below the element included", async () => {
      const { page } = await clockedPage(
        browser,
        '<main style="--theater-speed: 0.5"><p id="a">a</p><p id="b">b</p></main>',
      )
      const [mine, animates] = await page.evaluate(() => {
        const { animate, animateElements } = (window as any).theater
        const options = {
          duration: 400,
          delay: 100,
          easing: 'cubic-bezier(0.2, 0, 0, 1)',
          iterations: 3,
          direction: 'alternate',
        }
        const keyframes = { opacity: [0, 1] }
        const timing = (a: Animation) => {
          const t = (a.effect as KeyframeEffect).getTiming()
          return [
            t.duration,
            t.delay,
            t.easing,
            t.iterations,
            t.direction,
            t.fill,
          ]
        }
        return [
          timing(
            animateElements(document.getElementById('a'), keyframes, options),
          ),
          timing(animate(document.getElementById('b'), keyframes, options)),
        ]
      })
      expect(mine).toEqual(animates)
      expect(mine[0]).toBe(800)
    })

    test("the page's getAnimations sees it, so omino's exits and bridge wait for it", async () => {
      const { page, clock } = await clockedPage(browser, '<p id="a">a</p>')
      await page.evaluate(() => {
        const w = window as any
        const a = document.getElementById('a')!
        w.theater.animateElements(a, { opacity: [0, 1] }, { duration: 400 })
        w.seen = document.getAnimations().length
        w.theater.finished(a).then(() => (w.waited = true))
      })
      await clock.advance(200)
      expect(await page.evaluate(() => (window as any).waited)).toBeUndefined()
      await clock.advance(220)
      const got = await page.evaluate(() => ({
        seen: (window as any).seen,
        waited: (window as any).waited,
      }))
      expect(got).toEqual({ seen: 1, waited: true })
    })
  })
}

describe('animateElements: closing', () => {
  test('the browsers close', async () => {
    await Promise.all(browsers.map((browser) => browser.close()))
  })
})

/** Never called: the compiler checks what animateElements refuses. */
export function refused(el: Element): void {
  // @ts-expect-error — a value target is animate's: elements only here
  animateElements([0, 1], (v: number) => v)
  // @ts-expect-error — a spring needs theater's curves: animate has them
  animateElements(el, { opacity: [0, 1] }, { spring: { bounce: 0.2 } })
  // @ts-expect-error — a sequence is animate's
  animateElements([[el, { opacity: [0, 1] }]])
  // @ts-expect-error — repeatDelay needs theater's curves: animate has it
  animateElements(el, { opacity: [0, 1] }, { repeatDelay: 200 })
  // @ts-expect-error — a function easing is sampled by animate; here a CSS easing only
  animateElements(el, { opacity: [0, 1] }, { easing: (t: number) => t })
}
