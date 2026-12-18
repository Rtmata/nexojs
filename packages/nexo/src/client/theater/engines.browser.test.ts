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

/** A page on https (fulfilled by the test): only a secure page has `getCoalescedEvents`, which a drag reads. */
async function securePage(browser: Browser, html: string): Promise<Page> {
  const page = await browser.newPage()
  await page.route('https://theater.test/', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><title>theater</title><body>${html}`,
    }),
  )
  await page.goto('https://theater.test/')
  await page.evaluate(async (code) => {
    const blob = new Blob([code], { type: 'text/javascript' })
    ;(window as any).theater = await import(URL.createObjectURL(blob))
  }, code)
  return page
}

/** Black and white, switching every `ms`: `count` switches, then `fill` holds the last. */
const BLINK = (ms: number) => ({
  frames: [
    { backgroundColor: '#000', easing: 'steps(1)' },
    { backgroundColor: '#fff', offset: 0.5, easing: 'steps(1)' },
    { backgroundColor: '#fff' },
  ],
  timing: { duration: 2 * ms, iterations: Infinity },
})

/** Turns the visitor's reduced-motion preference on or off, and waits until the page has heard it. */
async function preferReduced(page: Page, reduce: boolean): Promise<void> {
  const heard = page.evaluate(
    () =>
      new Promise((resolve) =>
        matchMedia('(prefers-reduced-motion: reduce)').addEventListener(
          'change',
          resolve,
          { once: true },
        ),
      ),
  )
  await page.emulateMedia({
    reducedMotion: reduce ? 'reduce' : 'no-preference',
  })
  await heard
}

/** A tall page: 3000 px of it, so the page scrolls 3000 − 720. */
const TALL =
  '<style>body { margin: 0 } #far { margin-top: 1000px; height: 100px } #rest { height: 1900px }</style><div id="far">far</div><div id="rest"></div>'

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

    test('predictFlashes passes over an animation with no keyframes (a call of animateElements)', async () => {
      const { page } = await clockedPage(browser, '<div id="b"></div>')
      const found = await page.evaluate((blink) => {
        const b = document.getElementById('b')!
        b.style.cssText = 'width: 900px; height: 600px'
        b.animate(blink.frames, blink.timing)
        b.animate([], { duration: 300 })
        return (window as any).theater
          .predictFlashes()
          .map((f: any) => f.perSecond)
      }, BLINK(100))
      expect(found).toEqual([5])
    })

    test("predictFlashes: an element between WCAG's quarter of a 10 degree field and the whole field fails", async () => {
      const { page } = await clockedPage(browser, '<div id="b"></div>')
      const found = await page.evaluate((blink) => {
        const b = document.getElementById('b')!
        b.style.cssText = 'width: 300px; height: 200px' // 6.5 % of 1280 × 720
        b.animate(blink.frames, blink.timing)
        return (window as any).theater.predictFlashes().map((f: any) => f.fails)
      }, BLINK(100))
      expect(found).toEqual([true])
    })

    /** Two 150 × 100 blocks (each under the safe area, together over it) blinking as `second` says. */
    const pair = (page: Page, left: number, top: number, together: boolean) =>
      page.evaluate(
        ([left, top, together, blink]) => {
          const place = (x: number, y: number) => {
            const b = document.createElement('div')
            b.style.cssText = `position: absolute; left: ${x}px; top: ${y}px; width: 150px; height: 100px`
            document.body.append(b)
            return b
          }
          const once = { duration: 200, iterations: 5 } // one second of blinking
          place(0, 0).animate(blink.frames, once)
          place(left as number, top as number).animate(blink.frames, {
            ...once,
            delay: together ? 0 : 1000,
          })
          return (window as any).theater
            .predictFlashes()
            .map((f: any) => [f.perSecond, f.fails])
        },
        [left, top, together, BLINK(100)] as const,
      )

    test('predictFlashes: small elements flashing together inside one 10 degree field add up and fail', async () => {
      const { page } = await clockedPage(
        browser,
        '<style>body { margin: 0 }</style>',
      )
      expect(await pair(page, 160, 0, true)).toEqual([
        [5, true],
        [5, true],
      ])
    })

    test('predictFlashes: the same two far apart (no field holds both) pass', async () => {
      const { page } = await clockedPage(
        browser,
        '<style>body { margin: 0 }</style>',
      )
      expect(await pair(page, 1100, 600, true)).toEqual([
        [5, false],
        [5, false],
      ])
    })

    test('predictFlashes: the same two side by side, one after the other, are judged apart and pass', async () => {
      const { page } = await clockedPage(
        browser,
        '<style>body { margin: 0 }</style>',
      )
      expect(await pair(page, 160, 0, false)).toEqual([
        [5, false],
        [5, false],
      ])
    })

    test('predictFlashes: two animations of one element count its surface once', async () => {
      const { page } = await clockedPage(browser, '<div id="b"></div>')
      const fails = await page.evaluate((blink) => {
        const b = document.getElementById('b')!
        b.style.cssText = 'width: 150px; height: 100px' // under the safe area alone
        b.animate(blink.frames, blink.timing)
        b.animate(blink.frames, blink.timing)
        return (window as any).theater
          .predictFlashes()
          .map((f: { fails: boolean }) => f.fails)
      }, BLINK(100))
      expect(fails).toEqual([false, false])
    })

    test('predictFlashes watches a very long finite animation only until its flashes repeat', async () => {
      const page = await securePage(browser, '<div id="b"></div>') // real time, to measure it
      const [perSecond, ms] = await page.evaluate(() => {
        const b = document.getElementById('b')!
        b.style.cssText = 'width: 900px; height: 600px'
        b.animate(
          [
            { backgroundColor: '#000', easing: 'steps(1)' },
            { backgroundColor: '#fff', offset: 0.5, easing: 'steps(1)' },
            { backgroundColor: '#fff' },
          ],
          { duration: 200, iterations: 99_999 }, // over 5 hours
        )
        const started = performance.now()
        const [found] = (window as any).theater.predictFlashes()
        return [found.perSecond, performance.now() - started]
      })
      expect(perSecond).toBe(5)
      expect(ms).toBeLessThan(250)
    })

    test('predictFlashes: an element mostly off screen counts only what shows', async () => {
      const { page } = await clockedPage(browser, '<div id="b"></div>')
      const found = await page.evaluate((blink) => {
        const b = document.getElementById('b')!
        b.style.cssText =
          'position: absolute; left: -2950px; top: 0; width: 3000px; height: 400px'
        b.animate(blink.frames, blink.timing)
        const [f] = (window as any).theater.predictFlashes()
        return [f.area * innerWidth * innerHeight, f.fails]
      }, BLINK(100))
      expect(found[0]).toBeCloseTo(50 * 400, 0)
      expect(found[1]).toBe(false)
    })

    test('predictFlashes reads colours and opacities from custom properties, as the browser does', async () => {
      const { page } = await clockedPage(
        browser,
        '<div id="b"></div><div id="c"></div>',
      )
      const found = await page.evaluate(() => {
        const step = { easing: 'steps(1)' }
        const b = document.getElementById('b')!
        b.style.cssText = 'width: 900px; height: 300px; --flash: #fff'
        b.animate(
          [
            { backgroundColor: '#000', ...step },
            { backgroundColor: 'var(--flash)', offset: 0.5, ...step },
            { backgroundColor: 'var(--flash)' },
          ],
          { duration: 200, iterations: Infinity },
        )
        const c = document.getElementById('c')!
        c.style.cssText =
          'width: 900px; height: 300px; background: #000; --gone: 0'
        c.animate(
          [
            { opacity: 1, ...step },
            { opacity: 'var(--gone)', offset: 0.5, ...step },
            { opacity: 'var(--gone)' },
          ],
          { duration: 200, iterations: Infinity },
        )
        return (window as any).theater
          .predictFlashes()
          .map((f: any) => f.perSecond)
      })
      expect(found).toEqual([5, 5])
    })

    test('predictFlashes counts at the speed the animation plays (playbackRate)', async () => {
      const { page } = await clockedPage(browser, '<div id="b"></div>')
      const found = await page.evaluate((blink) => {
        const b = document.getElementById('b')!
        b.style.cssText = 'width: 900px; height: 600px'
        b.animate(blink.frames, blink.timing).playbackRate = 4
        return (window as any).theater.predictFlashes()[0].perSecond
      }, BLINK(400))
      expect(found).toBe(5)
    })

    test('predictFlashes sees the whole of a finite animation, not only its first two seconds', async () => {
      const { page } = await clockedPage(browser, '<div id="b"></div>')
      const found = await page.evaluate(() => {
        const b = document.getElementById('b')!
        b.style.cssText = 'width: 900px; height: 600px'
        // black for 3 s, then black and white every 125 ms in the last second
        const frames: Keyframe[] = [{ backgroundColor: '#000', offset: 0 }]
        for (let k = 0; k <= 8; k++)
          frames.push({
            backgroundColor: k % 2 ? '#fff' : '#000',
            offset: 0.75 + k / 32,
            easing: 'steps(1)',
          })
        b.animate(frames, { duration: 4000 })
        return (window as any).theater.predictFlashes()[0].perSecond
      })
      expect(found).toBe(4)
    })

    test('a sequence whose value part fails still settles its element parts when they end', async () => {
      const { page, clock } = await clockedPage(browser, '<p id="p">p</p>')
      await page.evaluate(() => {
        window.addEventListener('error', (e) => e.preventDefault())
        const p = document.getElementById('p')!
        ;(window as any).theater.animate([
          [p, { opacity: [0, 1] }, { duration: 100 }],
          [
            [0, 1],
            (n: number) => {
              if (n > 0.5) throw new Error('boom')
            },
            { with: 'previous', duration: 100 },
          ],
        ])
      })
      await clock.advance(0)
      await clock.advance(200)
      await clock.advance(16)
      const left = await page.evaluate(() => {
        const p = document.getElementById('p')!
        return [p.getAnimations().length, p.style.opacity]
      })
      expect(left).toEqual([0, '1'])
    })

    test('drag: while dragging, the text under the pointer is not selected (Safari too)', async () => {
      const page = await securePage(
        browser,
        '<div id="shelf" style="width: 300px; height: 100px">titles</div>',
      )
      const seen = await page.evaluate(() => {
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
        const select = () => [
          shelf.style.userSelect,
          shelf.style.webkitUserSelect,
        ]
        shelf.dispatchEvent(at('pointerdown', 100))
        document.dispatchEvent(at('pointermove', 160))
        const during = select()
        document.dispatchEvent(at('pointerup', 160))
        return [during, select()]
      })
      expect(seen).toEqual([
        ['none', 'none'],
        ['', ''],
      ])
    })

    test('drag: a mouse that presses on text and drags selects none of it, during or after', async () => {
      const page = await securePage(
        browser,
        '<p id="shelf" style="font: 20px monospace; margin: 0; width: 400px">abcdefghijklmnop</p>',
      )
      await page.evaluate(() =>
        (window as any).theater.drag(document.getElementById('shelf'), {
          signal: new AbortController().signal,
          axis: 'x',
        }),
      )
      const selected = () => page.evaluate(() => String(getSelection()))
      await page.mouse.move(9, 15) // at the start of the a
      await page.mouse.down()
      await page.mouse.move(16, 15, { steps: 7 }) // past the a's middle, within the slop
      await page.mouse.move(75, 15, { steps: 6 })
      const during = await selected()
      await page.mouse.up()
      expect([during, await selected()]).toEqual(['', ''])
    })

    test("drag and pinch give back the element's touch-action when their signal aborts; an aborted one never takes it", async () => {
      const { page } = await clockedPage(
        browser,
        '<div id="a" style="touch-action: pan-y pinch-zoom"></div><div id="b"></div><div id="c"></div>',
      )
      const seen = await page.evaluate(() => {
        const { drag, pinch } = (window as any).theater
        const el = (id: string) => document.getElementById(id)!
        const stop = new AbortController()
        drag(el('a'), { signal: stop.signal })
        pinch(el('b'), { signal: stop.signal, pan: true })
        const taken = [el('a').style.touchAction, el('b').style.touchAction]
        stop.abort()
        drag(el('c'), { signal: AbortSignal.abort() })
        return [
          taken,
          [
            el('a').style.touchAction,
            el('b').style.touchAction,
            el('c').style.touchAction,
          ],
        ]
      })
      expect(seen).toEqual([
        ['none', 'none'],
        ['pan-y pinch-zoom', '', ''],
      ])
    })

    test('drag and pinch on one element with one signal give back its own touch-action, whichever listener runs first', async () => {
      const { page } = await clockedPage(
        browser,
        '<div id="a" style="touch-action: pan-y pinch-zoom"></div>',
      )
      const after = await page.evaluate(() => {
        const { drag, pinch } = (window as any).theater
        const a = document.getElementById('a')!
        const stop = new AbortController()
        drag(a, { signal: stop.signal })
        pinch(a, { signal: stop.signal, pan: true })
        stop.abort()
        return a.style.touchAction
      })
      expect(after).toBe('pan-y pinch-zoom')
    })

    test("drag.set and pinch.set stop when the caller's own signal aborts", async () => {
      const { page, clock } = await clockedPage(
        browser,
        '<div id="a"></div><div id="b"></div>',
      )
      await page.evaluate(() => {
        const w = window as any
        const { drag, pinch } = w.theater
        const signal = new AbortController().signal
        w.mine = new AbortController()
        w.d = drag(document.getElementById('a'), { signal, axis: 'x' })
        w.z = pinch(document.getElementById('b'), { signal })
        const timing = {
          duration: 1000,
          easing: 'linear',
          signal: w.mine.signal,
        }
        w.d.set({ x: 100 }, timing)
        w.z.set(3, timing)
      })
      await clock.advance(0)
      await clock.advance(500)
      await page.evaluate(() => (window as any).mine.abort())
      await clock.advance(600)
      const at = await page.evaluate(() => [
        (window as any).d.x,
        (window as any).z.scale,
      ])
      expect(at[0]).toBeCloseTo(50, -1)
      expect(at[1]).toBeCloseTo(2, 0)
    })

    test('drag: a press that moves less than the slop neither moves the element nor flings it', async () => {
      const page = await securePage(
        browser,
        '<div id="shelf" style="width: 300px; height: 100px"></div>',
      )
      const translate = await page.evaluate(async () => {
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
        document.dispatchEvent(at('pointermove', 105))
        document.dispatchEvent(at('pointerup', 105))
        for (let i = 0; i < 5; i++) await new Promise(requestAnimationFrame)
        return getComputedStyle(shelf).translate
      })
      expect(translate).toBe('none')
    })

    test('drag: a press that stops a spring past the bounds still brings it back on release, though it moved less than the slop', async () => {
      const page = await securePage(
        browser,
        '<div id="shelf" style="width: 300px; height: 100px"></div>',
      )
      const translate = await page.evaluate(async () => {
        const shelf = document.getElementById('shelf')!
        ;(window as any).theater.drag(shelf, {
          signal: new AbortController().signal,
          axis: 'x',
          bounds: { min: 0, max: 0 },
          release: { spring: { duration: 300 } },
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
        document.dispatchEvent(at('pointermove', 200))
        document.dispatchEvent(at('pointerup', 200))
        shelf.dispatchEvent(at('pointerdown', 100)) // stops the spring past the bound
        document.dispatchEvent(at('pointerup', 100))
        await new Promise((resolve) => setTimeout(resolve, 1000))
        return getComputedStyle(shelf).translate
      })
      expect(translate).toBe('0px')
    })

    test('drag: a press that stops a fling or a set() with snap points still lands it on one; a click on a shelf at rest moves nothing', async () => {
      const page = await securePage(
        browser,
        '<div id="shelf" style="width: 300px; height: 100px"></div>',
      )
      const [stopped, stoppedSet, still] = await page.evaluate(async () => {
        const shelf = document.getElementById('shelf')!
        const shelfDrag = (window as any).theater.drag(shelf, {
          signal: new AbortController().signal,
          axis: 'x',
          release: {
            inertia: {
              snap: (x: number) => Math.round(x / 220) * 220,
              timeConstant: 300,
            },
          },
        })
        const at = (type: string, x: number) =>
          new PointerEvent(type, {
            pointerId: 7,
            clientX: x,
            clientY: 50,
            button: 0,
            bubbles: true,
          })
        const frame = () => new Promise(requestAnimationFrame)
        const wait = (ms: number) =>
          new Promise((resolve) => setTimeout(resolve, ms))
        // A fling to the left, stopped by a press partway
        shelf.dispatchEvent(at('pointerdown', 250))
        for (const x of [230, 200, 160, 110]) {
          await frame()
          document.dispatchEvent(at('pointermove', x))
        }
        document.dispatchEvent(at('pointerup', 110))
        await frame()
        await frame()
        shelf.dispatchEvent(at('pointerdown', 100))
        document.dispatchEvent(at('pointerup', 100))
        await wait(2500)
        const stopped = shelfDrag.x
        // A slide of set(), stopped by a press partway
        shelfDrag.set({ x: -1000 }, { duration: 1000, easing: 'linear' })
        await wait(330)
        shelf.dispatchEvent(at('pointerdown', 100))
        document.dispatchEvent(at('pointerup', 100))
        await wait(2500)
        const stoppedSet = shelfDrag.x
        // At rest off the grid: a click is a click
        shelfDrag.set({ x: -100 }, { duration: 50 })
        await wait(200)
        shelf.dispatchEvent(at('pointerdown', 100))
        document.dispatchEvent(at('pointerup', 100))
        await wait(1000)
        return [stopped, stoppedSet, shelfDrag.x]
      })
      expect(stopped % 220).toBeCloseTo(0, 5)
      expect(stoppedSet % 220).toBeCloseTo(0, 5)
      expect(still).toBeCloseTo(-100, 5)
    }, 15_000) // three motions left to settle in real time

    test('flip: an element whose transform-origin is its corner starts where it was', async () => {
      const { page } = await clockedPage(
        browser,
        '<style>body { margin: 0 }</style><div id="a" style="width: 100px; height: 50px; transform-origin: 0 0"></div>',
      )
      const x = await page.evaluate(() => {
        const { measure, flip } = (window as any).theater
        const a = document.getElementById('a')!
        const before = measure([a])
        a.style.width = '200px'
        const p = flip(before, { duration: 1000 })
        p.pause()
        p.currentTime = 0
        return a.getBoundingClientRect().x
      })
      expect(x).toBeCloseTo(0, 5)
    })

    test('parallax lets go when the visitor asks for less motion, and links again when they stop asking', async () => {
      const { page } = await clockedPage(browser, TALL)
      const count = () =>
        page.evaluate(
          () => document.getElementById('far')!.getAnimations().length,
        )
      await page.evaluate(() =>
        (window as any).theater.parallax(document.getElementById('far'), {
          depth: 0.5,
          signal: new AbortController().signal,
        }),
      )
      const linked = await count()
      await preferReduced(page, true)
      const reduced = await count()
      const shown = await page.evaluate(
        () => getComputedStyle(document.getElementById('far')!).translate,
      )
      await preferReduced(page, false)
      expect([linked, reduced, shown, await count()]).toEqual([1, 0, 'none', 1])
    })

    test('smoothWheel leaves the wheel native while the visitor asks for less motion', async () => {
      const { page } = await clockedPage(browser, TALL)
      const prevented = async () =>
        page.evaluate(() => {
          const wheel = new WheelEvent('wheel', {
            deltaY: 100,
            bubbles: true,
            cancelable: true,
          })
          document.getElementById('rest')!.dispatchEvent(wheel)
          return wheel.defaultPrevented
        })
      await page.evaluate(() =>
        (window as any).theater.smoothWheel({
          signal: new AbortController().signal,
        }),
      )
      const smooth = await prevented()
      await page.emulateMedia({ reducedMotion: 'reduce' })
      expect([smooth, await prevented()]).toEqual([true, false])
    })

    test("smoothWheel glides a page whose body only hides its sideways overflow (it goes to the page's viewport)", async () => {
      const { page } = await clockedPage(
        browser,
        '<style>html, body { height: 100%; margin: 0 } body { overflow-x: hidden } #rest { height: 3000px }</style><div id="rest"></div>',
      )
      const prevented = await page.evaluate(() => {
        ;(window as any).theater.smoothWheel({
          signal: new AbortController().signal,
        })
        const wheel = new WheelEvent('wheel', {
          deltaY: 100,
          bubbles: true,
          cancelable: true,
        })
        document.getElementById('rest')!.dispatchEvent(wheel)
        return wheel.defaultPrevented
      })
      expect(prevented).toBe(true)
    })

    test("pinch writes only what it moves, and zooms from the element's own scale", async () => {
      const { page } = await clockedPage(
        browser,
        '<div id="z" style="width: 200px; height: 200px; rotate: 3deg; translate: 5px 0; scale: 2"></div>',
      )
      const seen = await page.evaluate(() => {
        const z = document.getElementById('z')!
        const zoom = (window as any).theater.pinch(z, {
          signal: new AbortController().signal,
        })
        z.dispatchEvent(
          new WheelEvent('wheel', {
            deltaY: -10,
            ctrlKey: true,
            bubbles: true,
            cancelable: true,
          }),
        )
        const style = getComputedStyle(z)
        return [style.rotate, style.translate, zoom.scale]
      })
      expect(seen[0]).toBe('3deg')
      expect(seen[1]).toBe('5px')
      expect(seen[2]).toBeCloseTo(2 * Math.exp(0.1), 5)
    })

    test("pinch with pan reports a translate from the page's CSS it can't read (a calc()) and still connects, from no offset", async () => {
      const { page } = await clockedPage(
        browser,
        '<div id="z" style="width: 200px; height: 100px; translate: calc(-50% + 4px) -50%"></div>',
      )
      const seen = await page.evaluate(() => {
        const z = document.getElementById('z')!
        let reported = ''
        const caught = (event: ErrorEvent) => {
          reported = event.error?.message ?? event.message
          event.preventDefault()
        }
        window.addEventListener('error', caught)
        let thrown = ''
        try {
          ;(window as any).theater.pinch(z, {
            signal: new AbortController().signal,
            pan: true,
          })
        } catch (error) {
          thrown = (error as Error).message
        }
        window.removeEventListener('error', caught)
        return { thrown, reported }
      })
      expect(seen.thrown).toBe('')
      expect(seen.reported).toStartWith('theater: pinch with pan')
    })

    test('pinch with pan starts from a translate in %, of its own box: a centred image does not jump', async () => {
      const { page } = await clockedPage(
        browser,
        '<div id="z" style="width: 200px; height: 100px; translate: -50% -50%"></div>',
      )
      const translate = await page.evaluate(() => {
        const z = document.getElementById('z')!
        ;(window as any).theater.pinch(z, {
          signal: new AbortController().signal,
          pan: true,
        })
        z.dispatchEvent(
          new WheelEvent('wheel', {
            deltaY: -10,
            ctrlKey: true,
            bubbles: true,
            cancelable: true,
          }),
        )
        return getComputedStyle(z).translate
      })
      expect(translate).toBe('-100px -50px')
    })

    test("pinch: a release spring whose stiffness is left undefined is a perceptual one, with pinch's bounce", async () => {
      const { page, clock } = await clockedPage(
        browser,
        '<div id="z" style="width: 200px; height: 200px"></div>',
      )
      await page.evaluate(() => {
        const w = window as any
        const z = document.getElementById('z')!
        w.zoom = w.theater.pinch(z, {
          signal: new AbortController().signal,
          scale: { max: 2 },
          release: { spring: { duration: 300, stiffness: undefined } },
        })
        const touch = (type: string, id: number, x: number) =>
          (type === 'pointerdown' ? z : document).dispatchEvent(
            new PointerEvent(type, {
              pointerId: id,
              clientX: x,
              clientY: 100,
              pointerType: 'touch',
              bubbles: true,
            }),
          )
        touch('pointerdown', 1, 100)
        touch('pointerdown', 2, 150)
        touch('pointermove', 2, 300) // past the max: it stretches
        touch('pointerup', 2, 300)
        touch('pointerup', 1, 100)
      })
      let lowest = Infinity
      for (let t = 0; t < 800; t += 16) {
        await clock.advance(16)
        lowest = Math.min(
          lowest,
          await page.evaluate(() => (window as any).zoom.scale),
        )
      }
      expect(lowest).toBeLessThan(1.99) // the bounce goes past the max on its way back
    })

    test('pinch: two fingers down on one point leave the zoom a number; set takes only a finite scale', async () => {
      const { page } = await clockedPage(
        browser,
        '<div id="z" style="width: 200px; height: 200px"></div>',
      )
      const seen = await page.evaluate(() => {
        const z = document.getElementById('z')!
        const zoom = (window as any).theater.pinch(z, {
          signal: new AbortController().signal,
        })
        const touch = (type: string, id: number, x: number) =>
          (type === 'pointerdown' ? z : document).dispatchEvent(
            new PointerEvent(type, {
              pointerId: id,
              clientX: x,
              clientY: 100,
              pointerType: 'touch',
              bubbles: true,
            }),
          )
        touch('pointerdown', 1, 100)
        touch('pointerdown', 2, 100)
        touch('pointermove', 2, 150)
        const afterOnePoint = zoom.scale
        touch('pointermove', 2, 200)
        let thrown = ''
        try {
          zoom.set(NaN)
        } catch (error) {
          thrown = (error as Error).message
        }
        return [afterOnePoint, zoom.scale, thrown]
      })
      expect(seen[0]).toBe(1)
      expect(seen[1]).toBeCloseTo(2, 5)
      expect(seen[2]).toBe("theater: pinch's set takes a finite scale, got NaN")
    })

    test('scrollTo past the end glides to the end: it is the last place it can go', async () => {
      const { page, clock } = await clockedPage(browser, TALL)
      await page.evaluate(() =>
        (window as any).theater.scrollTo(5000, {
          duration: 1000,
          easing: 'linear',
        }),
      )
      await clock.advance(0)
      await clock.advance(500)
      const half = await page.evaluate(
        () => scrollY / (document.documentElement.scrollHeight - innerHeight),
      )
      expect(half).toBeCloseTo(0.5, 1)
    })

    test('scrollTo refuses a position that is no number and an element with no box', async () => {
      const { page } = await clockedPage(
        browser,
        `${TALL}<p id="gone" hidden>gone</p>`,
      )
      const thrown = await page.evaluate(() => {
        const { scrollTo } = (window as any).theater
        const message = (run: () => void) => {
          try {
            run()
            return ''
          } catch (error) {
            return (error as Error).message
          }
        }
        return [
          message(() => scrollTo(NaN)),
          message(() => scrollTo(document.getElementById('gone'))),
        ]
      })
      expect(thrown).toEqual([
        'theater: scrollTo takes a finite position in px, got NaN',
        'theater: scrollTo: the element has no box (display: none, or not in the page); scroll to something shown',
      ])
    })

    test('scrollTo leaves the room the page keeps for its fixed header (scroll-padding)', async () => {
      const { page, clock } = await clockedPage(
        browser,
        `<style>html { scroll-padding-top: 64px }</style>${TALL}`,
      )
      await page.evaluate(() =>
        (window as any).theater.scrollTo(document.getElementById('far'), {
          duration: 100,
        }),
      )
      await clock.advance(0)
      await clock.advance(200)
      const top = await page.evaluate(
        () => document.getElementById('far')!.getBoundingClientRect().top,
      )
      expect(top).toBeCloseTo(64, 0)
    })

    test('scrollTo with a spring that bounces past the end finishes there: the browser holding it at the end is not the visitor', async () => {
      const { page, clock } = await clockedPage(browser, TALL)
      await page.evaluate(() => {
        const w = window as any
        w.ended = 'running'
        w.theater
          .scrollTo(5000, { spring: { duration: 300, bounce: 0.4 } })
          .finished.then(
            () => (w.ended = 'finished'),
            (error: Error) => (w.ended = error.name),
          )
      })
      await clock.advance(0)
      for (let t = 0; t < 1000; t += 16) await clock.advance(16)
      const seen = await page.evaluate(() => [
        (window as any).ended,
        scrollY === document.documentElement.scrollHeight - innerHeight,
      ])
      expect(seen).toEqual(['finished', true])
    })

    test('scrollTo in a right-to-left scroller reaches its left end, where scrollLeft is negative', async () => {
      const { page, clock } = await clockedPage(
        browser,
        '<div id="row" dir="rtl" style="width: 300px; overflow-x: auto; white-space: nowrap"><span style="display: inline-block; width: 1050px">wide</span></div>',
      )
      await page.evaluate(() =>
        (window as any).theater.scrollTo(-750, {
          container: document.getElementById('row'),
          axis: 'x',
          duration: 100,
        }),
      )
      await clock.advance(0)
      await clock.advance(200)
      expect(
        await page.evaluate(() => document.getElementById('row')!.scrollLeft),
      ).toBeCloseTo(-750, 0)
    })

    test('scrollTo reaches the far end of scrollers that count down from 0: sideways-lr text, a reversed flex column or row, but not a reversed row in rtl', async () => {
      const { page, clock } = await clockedPage(
        browser,
        `<div id="up" style="writing-mode: sideways-lr; height: 300px; width: 100px; overflow: auto"><span style="display: inline-block; inline-size: 1000px">x</span></div>
        <div id="chat" style="display: flex; flex-direction: column-reverse; height: 100px; overflow: auto"><div style="height: 1000px; flex: none">y</div></div>
        <div id="row" style="display: flex; flex-direction: row-reverse; width: 300px; overflow: auto"><div style="width: 1000px; flex: none">z</div></div>
        <div id="back" dir="rtl" style="display: flex; flex-direction: row-reverse; width: 300px; overflow: auto"><div style="width: 1000px; flex: none">z</div></div>`,
      )
      await page.evaluate(() => {
        const { scrollTo } = (window as any).theater
        const to = (id: string, at: number, axis: string) =>
          scrollTo(at, {
            container: document.getElementById(id),
            axis,
            duration: 100,
          })
        to('up', -700, 'y')
        to('chat', -700, 'y')
        to('row', -700, 'x')
        to('back', 700, 'x') // a reversed row in rtl runs left to right again: from 0 up
      })
      await clock.advance(0)
      await clock.advance(200)
      expect(
        await page.evaluate(() => {
          const el = (id: string) => document.getElementById(id)!
          return [
            el('up').scrollTop,
            el('chat').scrollTop,
            el('row').scrollLeft,
            el('back').scrollLeft,
          ]
        }),
      ).toEqual([-700, -700, -700, 700])
    })

    test('scrollTo reads a scroll-padding in % as a share of the scroller, as anchors do', async () => {
      const { page, clock } = await clockedPage(
        browser,
        `<style>html { scroll-padding-top: 10% }</style>${TALL}`,
      )
      await page.evaluate(() =>
        (window as any).theater.scrollTo(document.getElementById('far'), {
          duration: 100,
        }),
      )
      await clock.advance(0)
      await clock.advance(200)
      const [top, kept] = await page.evaluate(() => [
        document.getElementById('far')!.getBoundingClientRect().top,
        document.documentElement.clientHeight * 0.1,
      ])
      expect(top).toBeCloseTo(kept!, 0)
    })

    test('scrollTo lets go when the visitor scrolls during it', async () => {
      const { page, clock } = await clockedPage(browser, TALL)
      await page.evaluate(() =>
        (window as any).theater.scrollTo(2000, {
          duration: 1000,
          easing: 'linear',
        }),
      )
      await clock.advance(0)
      await clock.advance(200)
      await page.evaluate(() =>
        window.scrollTo({ top: 100, behavior: 'instant' }),
      )
      await clock.advance(200)
      expect(await page.evaluate(() => scrollY)).toBe(100)
    })

    test('scroll: a value follows a subject inside a positioned body from where it really is', async () => {
      const page = await securePage(
        browser,
        '<style>body { position: relative; margin: 100px 0 0 } #s { height: 200px } #rest { height: 3000px }</style><div id="s"></div><div id="rest"></div>',
      )
      const [value, expected] = await page.evaluate(async () => {
        const w = window as any
        const { animate, scroll } = w.theater
        const s = document.getElementById('s')!
        scroll(
          animate([0, 1], (v: number) => (w.value = v), { easing: 'linear' }),
          { subject: s, signal: new AbortController().signal },
        )
        window.scrollTo(0, 200)
        for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame)
        // cover: from the subject's top at the viewport's bottom to its bottom at the viewport's top
        const top = s.getBoundingClientRect().top + scrollY
        const start = top - innerHeight
        return [w.value, (scrollY - start) / (top + 200 - start)]
      })
      expect(value).toBeCloseTo(expected!, 2)
    })

    test("scroll: a subject with a source is refused (a view follows the subject's own scroller)", async () => {
      const { page } = await clockedPage(
        browser,
        '<div id="box"><p id="s">s</p></div>',
      )
      const thrown = await page.evaluate(() => {
        try {
          ;(window as any).theater.scroll(() => {}, {
            subject: document.getElementById('s'),
            source: document.getElementById('box'),
            signal: new AbortController().signal,
          })
          return ''
        } catch (error) {
          return (error as Error).message
        }
      })
      expect(thrown).toBe(
        "theater: scroll: a view follows its subject's nearest scroller, so subject and source can't go together; give the subject only, or a source without a subject",
      )
    })

    test("scroll: a range without a subject is refused from JavaScript too (a range is a view's)", async () => {
      const { page } = await clockedPage(browser, '<div id="box"></div>')
      const thrown = await page.evaluate(() => {
        try {
          ;(window as any).theater.scroll(() => {}, {
            source: document.getElementById('box'),
            rangeStart: 'entry 0%',
            signal: new AbortController().signal,
          })
          return ''
        } catch (error) {
          return (error as Error).message
        }
      })
      expect(thrown).toBe(
        "theater: scroll: rangeStart and rangeEnd are a view's; give a subject, or leave the range out",
      )
    })

    test("scroll refuses a sequence's functions: they run on time, not on a scroll position", async () => {
      const { page } = await clockedPage(browser, '<p id="p">p</p>')
      const thrown = await page.evaluate(() => {
        const { animate, scroll } = (window as any).theater
        const p = document.getElementById('p')!
        try {
          scroll(animate([[p, { opacity: [0, 1] }], [() => {}]]), {
            signal: new AbortController().signal,
          })
          return ''
        } catch (error) {
          return (error as Error).message
        }
      })
      expect(thrown).toBe(
        "theater: scroll: a sequence's functions (and animateElements' calls) run on time, not on a scroll position; link the parts without them, and run a function from scroll((p) => …)",
      )
    })

    test('a value that jumps under reduced motion writes nothing when its signal has already aborted', async () => {
      const { page } = await clockedPage(browser, '<p>p</p>')
      await page.emulateMedia({ reducedMotion: 'reduce' })
      const seen = await page.evaluate(() => {
        const written: number[] = []
        const a = (window as any).theater.animate(
          [0, 100],
          (v: number) => written.push(v),
          { reduce: 'jump', signal: AbortSignal.abort() },
        )
        return [written, a.playState]
      })
      expect(seen).toEqual([[], 'idle'])
    })

    test('animateView skips a transition already started when the visitor asks for less motion', async () => {
      const { page } = await clockedPage(browser, '<p>p</p>')
      await page.emulateMedia({ reducedMotion: 'reduce' })
      const seen = await page.evaluate(async () => {
        if (!document.startViewTransition) return 'skipped'
        const started = document.startViewTransition(() => {})
        const shown = (window as any).theater.animateView(started)
        const ready = await started.ready.then(
          () => 'animated',
          () => 'skipped',
        )
        await shown
        return ready
      })
      expect(seen).toBe('skipped')
    })

    test('animate names the target that is no element, before any animation starts', async () => {
      const { page } = await clockedPage(browser, '<p id="p">p</p>')
      const seen = await page.evaluate(() => {
        const p = document.getElementById('p')!
        let thrown = ''
        try {
          ;(window as any).theater.animate([p, null], { opacity: [0, 1] })
        } catch (error) {
          thrown = (error as Error).message
        }
        return [thrown, p.getAnimations().length]
      })
      expect(seen).toEqual([
        'theater: animate takes elements; item 1 of the list is null',
        0,
      ])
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
  }, 30_000) // each test's pages close with them
})
