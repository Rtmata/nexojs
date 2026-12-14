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
import { animate } from './animate'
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

    test("with a delay and fill: 'backwards' an element shows the first frame before its turn; animate the same", async () => {
      const { page, clock } = await clockedPage(
        browser,
        '<p id="a">a</p><p id="b">b</p>',
      )
      await page.evaluate(() => {
        const { animate, animateElements } = (window as any).theater
        const options = { duration: 200, delay: 300, fill: 'backwards' }
        animateElements(
          document.getElementById('a'),
          { opacity: [0, 1] },
          options,
        )
        animate(document.getElementById('b'), { opacity: [0, 1] }, options)
      })
      await clock.advance(100)
      expect(await style(page, 'a', 'opacity')).toBe('0')
      expect(await style(page, 'b', 'opacity')).toBe('0')
    })

    test('without fill, during its delay an element shows its own style; animate the same', async () => {
      const { page, clock } = await clockedPage(
        browser,
        '<p id="a">a</p><p id="b">b</p>',
      )
      await page.evaluate(() => {
        const { animate, animateElements } = (window as any).theater
        const options = { duration: 200, delay: 300 }
        animateElements(
          document.getElementById('a'),
          { opacity: [0, 1] },
          options,
        )
        animate(document.getElementById('b'), { opacity: [0, 1] }, options)
      })
      await clock.advance(100)
      expect(await style(page, 'a', 'opacity')).toBe('1')
      expect(await style(page, 'b', 'opacity')).toBe('1')
    })

    test('whatever fill says, the end stays inline, the animation is retired, and exits wait for it; animate the same', async () => {
      const fills = ['none', 'backwards', 'forwards', 'both']
      const ids = fills.flatMap((fill) => [`e-${fill}`, `a-${fill}`])
      const { page, clock } = await clockedPage(
        browser,
        ids.map((id) => `<p id="${id}">${id}</p>`).join(''),
      )
      await page.evaluate((fills) => {
        const w = window as any
        const { animate, animateElements, finished } = w.theater
        for (const fill of fills) {
          const options = { duration: 200, delay: 100, fill }
          const e = document.getElementById(`e-${fill}`)!
          const a = document.getElementById(`a-${fill}`)!
          animateElements(e, { opacity: [0.5, 0] }, options)
          animate(a, { opacity: [0.5, 0] }, options)
        }
        w.seen = document.getAnimations().length
        finished(document.body, { subtree: true }).then(() => (w.waited = true))
      }, fills)
      await clock.advance(200)
      expect(await page.evaluate(() => (window as any).waited)).toBeUndefined()
      await clock.advance(120)
      for (const id of ids) expect(await inline(page, id)).toBe('opacity: 0;')
      const left = await page.evaluate(() => ({
        seen: (window as any).seen,
        animations: document.getAnimations().length,
        waited: (window as any).waited,
      }))
      expect(left).toEqual({ seen: 8, animations: 0, waited: true })
    })

    test('a call runs at its ms from the start, delay included, not before; pause holds it', async () => {
      const { page, clock } = await clockedPage(browser, '<p id="a">a</p>')
      await page.evaluate(() => {
        const w = window as any
        w.log = []
        w.anim = w.theater.animateElements(
          document.getElementById('a'),
          { opacity: [0, 1] },
          {
            duration: 400,
            delay: 100,
            calls: [[300, () => w.log.push('show')]],
          },
        )
      })
      const log = () => page.evaluate(() => (window as any).log)
      await clock.advance(150)
      await page.evaluate(() => (window as any).anim.pause())
      await clock.advance(400)
      expect(await log()).toEqual([])
      await page.evaluate(() => (window as any).anim.play())
      await clock.advance(140)
      expect(await log()).toEqual([])
      await clock.advance(20)
      expect(await log()).toEqual(['show'])
    })

    test('a call follows the speed below the element: at half speed, at twice its ms', async () => {
      const { page, clock } = await clockedPage(
        browser,
        '<main style="--theater-speed: 0.5"><p id="a">a</p></main>',
      )
      await page.evaluate(() => {
        const w = window as any
        w.log = []
        w.theater.animateElements(
          document.getElementById('a'),
          { opacity: [0, 1] },
          { duration: 400, calls: [[200, () => w.log.push('show')]] },
        )
      })
      const log = () => page.evaluate(() => (window as any).log)
      await clock.advance(390)
      expect(await log()).toEqual([])
      await clock.advance(20)
      expect(await log()).toEqual(['show'])
    })

    test('finish() runs the calls still to come at once, in order, and finished resolves after the last', async () => {
      const { page, clock } = await clockedPage(browser, '<p id="a">a</p>')
      await page.evaluate(() => {
        const w = window as any
        w.log = []
        w.anim = w.theater.animateElements(
          document.getElementById('a'),
          { opacity: [0, 1] },
          {
            duration: 400,
            calls: [
              [300, () => w.log.push('c')],
              [50, () => w.log.push('a')],
              [200, () => w.log.push('b')],
            ],
          },
        )
        w.anim.finished.then(() => w.log.push('finished'))
      })
      await clock.advance(100)
      await page.evaluate(() => (window as any).anim.finish())
      expect(await page.evaluate(() => (window as any).log)).toEqual([
        'a',
        'b',
        'c',
        'finished',
      ])
    })

    test('cancel() runs none of the calls still to come', async () => {
      const { page, clock } = await clockedPage(browser, '<p id="a">a</p>')
      await page.evaluate(() => {
        const w = window as any
        w.log = []
        w.anim = w.theater.animateElements(
          document.getElementById('a'),
          { opacity: [0, 1] },
          { duration: 400, calls: [[200, () => w.log.push('show')]] },
        )
      })
      await clock.advance(100)
      await page.evaluate(() => (window as any).anim.cancel())
      await clock.advance(400)
      expect(await page.evaluate(() => (window as any).log)).toEqual([])
    })

    test('a call runs only moving forwards: not on the way back, nor on a seek', async () => {
      const { page, clock } = await clockedPage(
        browser,
        '<p id="a">a</p><p id="b">b</p>',
      )
      await page.evaluate(() => {
        const w = window as any
        const { animateElements } = w.theater
        w.log = []
        w.back = animateElements(
          document.getElementById('a'),
          { opacity: [0, 1] },
          { duration: 400, calls: [[200, () => w.log.push('back')]] },
        )
        w.seek = animateElements(
          document.getElementById('b'),
          { opacity: [0, 1] },
          { duration: 400, calls: [[200, () => w.log.push('seek')]] },
        )
      })
      await clock.advance(100)
      await page.evaluate(() => {
        const w = window as any
        w.back.reverse()
        w.seek.currentTime = 300
      })
      await clock.advance(400)
      expect(await page.evaluate(() => (window as any).log)).toEqual([])
    })

    test('a seek past a call and back before it leaves the call to run when the clock passes it', async () => {
      const { page, clock } = await clockedPage(browser, '<p id="a">a</p>')
      await page.evaluate(() => {
        const w = window as any
        w.log = []
        w.run = w.theater.animateElements(
          document.getElementById('a'),
          { opacity: [0, 1] },
          { duration: 400, calls: [[100, () => w.log.push('ran')]] },
        )
        w.run.pause()
        w.run.currentTime = 200
        w.run.currentTime = 0
        w.run.play()
      })
      await clock.advance(0)
      await clock.advance(150)
      expect(await page.evaluate(() => (window as any).log)).toEqual(['ran'])
    })

    test("reduced motion: the calls keep their time; reduce: 'jump' runs them all at once, in order", async () => {
      const { page, clock } = await clockedPage(
        browser,
        '<p id="a">a</p><p id="b">b</p>',
      )
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.evaluate(() => {
        const w = window as any
        const { animateElements } = w.theater
        w.log = []
        animateElements(
          document.getElementById('a'),
          { opacity: [0, 1] },
          { duration: 400, calls: [[200, () => w.log.push('kept')]] },
        )
        animateElements(
          document.getElementById('b'),
          { opacity: [0, 1] },
          {
            duration: 400,
            reduce: 'jump',
            calls: [
              [300, () => w.log.push('second')],
              [100, () => w.log.push('first')],
            ],
          },
        )
      })
      await clock.advance(16)
      expect(await page.evaluate(() => (window as any).log)).toEqual([
        'first',
        'second',
      ])
      await clock.advance(200)
      expect(await page.evaluate(() => (window as any).log)).toEqual([
        'first',
        'second',
        'kept',
      ])
    })

    test('a call that throws is reported, and the next still runs', async () => {
      const { page, clock } = await clockedPage(browser, '<p id="a">a</p>')
      await page.evaluate(() => {
        const w = window as any
        w.log = []
        w.errors = []
        addEventListener('error', (e: ErrorEvent) => {
          e.preventDefault()
          w.errors.push(e.message)
        })
        w.theater.animateElements(
          document.getElementById('a'),
          { opacity: [0, 1] },
          {
            duration: 400,
            calls: [
              [
                100,
                () => {
                  throw new Error('boom')
                },
              ],
              [100, () => w.log.push('next')],
            ],
          },
        )
      })
      await clock.advance(120)
      const seen = await page.evaluate(() => ({
        log: (window as any).log,
        errors: (window as any).errors,
      }))
      expect(seen.log).toEqual(['next'])
      // one report; WebKit hides its message ("Script error.") as the bundle is a blob URL
      expect(seen.errors).toHaveLength(1)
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
  // @ts-expect-error — a call is [ms, function]
  animateElements(el, { opacity: [0, 1] }, { calls: [[() => {}, 100]] })
}

/** Never called: the compiler checks where animate takes fill. */
export function fillOnlyOnElements(el: Element): void {
  animate(el, { opacity: [0, 1] }, { delay: 100, fill: 'backwards' })
  animateElements(el, { opacity: [0, 1] }, { delay: 100, fill: 'backwards' })
  // @ts-expect-error — a value has no first frame to show: nothing on the page holds it
  animate([0, 1], (v: number) => v, { fill: 'backwards' })
  // @ts-expect-error — a sequence holds its first frame already (fill 'both')
  animate([[el, { opacity: [0, 1] }]], { fill: 'backwards' })
  // @ts-expect-error — nor a part of one
  animate([[el, { opacity: [0, 1] }, { fill: 'backwards' }]])
}
