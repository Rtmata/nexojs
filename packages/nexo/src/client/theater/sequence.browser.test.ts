/** Sequences and stagger in Chrome, on the test clock. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { chromium, type Browser, type Page } from 'playwright'
import { bundle, chrome, clockedPage } from './page.fixture'

let browser: Browser
// Launched outside any hook or test: when a test times out,
// bun kills every process they started.
if (chrome) browser = await chromium.launch({ channel: 'chrome' })
let code: string

const ROOM =
  '<h1 id="title">Arcade</h1><ul id="shelves"><li>1</li></ul><output id="count"></output>'

/** The museum room of the sequence preview: title, shelves 200 ms after it starts, counter 100 ms before they end. */
function enterRoom(page: Page): Promise<number> {
  return page.evaluate(() => {
    const w = window as any
    const $ = (id: string) => document.getElementById(id)!
    w.room = w.theater.animate([
      [$('title'), { opacity: [0, 1] }, { duration: 300, easing: 'linear' }],
      [
        $('shelves'),
        { translate: ['0 40px', '0 0'] },
        { duration: 400, easing: 'linear', with: 'previous', delay: 200 },
      ],
      [
        [0, 1200],
        (n: number) => ($('count').textContent = String(Math.round(n))),
        { duration: 800, easing: 'linear', delay: -100 },
      ],
    ])
    return w.room.duration
  })
}

/** Two paragraphs, and `fade(id)`: a 100 ms linear fade-in segment. */
const PAIR =
  '<p id="a">a</p><p id="b">b</p><script>window.fade = (id) => [document.getElementById(id), { opacity: [0, 1] }, { duration: 100, easing: "linear" }]</script>'

/** Both opacities, to a hundredth. */
const both = (page: Page) =>
  page.evaluate(() =>
    ['a', 'b'].map(
      (id) =>
        Math.round(
          Number(getComputedStyle(document.getElementById(id)!).opacity) * 100,
        ) / 100,
    ),
  )

/** PAIR, and `mark(name)`: a function segment's function, which writes its name in `calls`. */
const MARKED = `${PAIR}<script>window.calls = []; window.mark = (name) => () => calls.push(name)</script>`

/** The names the function segments wrote so far. */
const calls = (page: Page) =>
  page.evaluate((): string[] => (window as any).calls)

/** `items` played as `window.room`, with `options`; each `['mark', name]` is `[mark(name), …rest]`, each `['fade', id]` is `fade(id)`. */
function play(page: Page, items: unknown[], options: object = {}) {
  return page.evaluate(
    ([items, options]) => {
      const w = window as any
      const made = (item: any): any =>
        typeof item === 'string'
          ? item
          : item[0] === 'mark'
            ? [w.mark(item[1]), ...item.slice(2)]
            : item[0] === 'fade'
              ? w.fade(item[1])
              : [item[0].map(made), ...item.slice(1)] // a nested sequence
      w.room = w.theater.animate(items.map(made), options)
    },
    [items, options] as const,
  )
}

const opacity = (page: Page) =>
  page.evaluate(() =>
    Number(getComputedStyle(document.getElementById('title')!).opacity),
  )
const translate = (page: Page) =>
  page.evaluate(
    () => getComputedStyle(document.getElementById('shelves')!).translate,
  )
const count = (page: Page) =>
  page.evaluate(() => Number(document.getElementById('count')!.textContent))

describe.skipIf(!chrome)('sequences in Chrome', () => {
  beforeAll(async () => {
    code = await bundle()
  })

  afterAll(async () => {
    await browser?.close()
  })

  test('segments are placed after, or with the previous + delay, and a delay may be negative', async () => {
    const { page, clock } = await clockedPage(browser, code, ROOM)
    expect(await enterRoom(page)).toBe(1300)
    await clock.advance(100)
    expect(await translate(page)).toBe('0px 40px') // waits in its first state
    await clock.advance(450) // 550
    expect(await opacity(page)).toBe(1)
    expect(await translate(page)).toBe('0px 5px') // 350 of 400
    expect(await count(page)).toBeGreaterThan(50)
    expect(await count(page)).toBeLessThan(100) // 50 of 800
  })

  test('at its end every part is settled: inline styles, no animations left', async () => {
    const { page, clock } = await clockedPage(browser, code, ROOM)
    await enterRoom(page)
    await clock.advance(1340)
    const left = await page.evaluate(() => document.getAnimations().length)
    expect(left).toBe(0)
    expect(
      await page.evaluate(
        () => document.getElementById('title')!.style.opacity,
      ),
    ).toBe('1')
    expect(await count(page)).toBe(1200)
  })

  test('the whole sequence pauses, seeks and reverses as one', async () => {
    const { page, clock } = await clockedPage(browser, code, ROOM)
    await enterRoom(page)
    await page.evaluate(() => {
      const room = (window as any).room
      room.pause()
      room.currentTime = 450
    })
    expect(await opacity(page)).toBe(1)
    expect(await translate(page)).toBe('0px 15px') // 250 of 400
    await page.evaluate(() => (window as any).room.reverse())
    await clock.advance(304)
    expect(await opacity(page)).toBeCloseTo(0.5, 1) // 146 ms of the title left
  })

  test('labels: with a label starts where the segment before it ended', async () => {
    const { page, clock } = await clockedPage(
      browser,
      code,
      '<p id="a">a</p><p id="b">b</p>',
    )
    await page.evaluate(() => {
      const w = window as any
      const $ = (id: string) => document.getElementById(id)!
      w.theater.animate([
        [$('a'), { opacity: [0, 1] }, { duration: 200, easing: 'linear' }],
        'lights',
        [$('a'), { scale: [1, 2] }, { duration: 500, easing: 'linear' }],
        [
          $('b'),
          { opacity: [0, 1] },
          { duration: 200, easing: 'linear', with: 'lights' },
        ],
      ])
    })
    await clock.advance(300)
    const b = await page.evaluate(() =>
      Number(getComputedStyle(document.getElementById('b')!).opacity),
    )
    expect(b).toBeCloseTo(0.5, 1)
  })

  test('a nested sequence is one segment', async () => {
    const { page, clock } = await clockedPage(
      browser,
      code,
      '<p id="a">a</p><p id="b">b</p><p id="c">c</p>',
    )
    const duration = await page.evaluate(() => {
      const $ = (id: string) => document.getElementById(id)!
      const fade = (id: string) => [
        $(id),
        { opacity: [0, 1] },
        { duration: 100, easing: 'linear' },
      ]
      return (window as any).theater.animate([
        fade('a'),
        [[fade('b'), fade('c')]],
      ]).duration
    })
    expect(duration).toBe(300)
    await clock.advance(250)
    const c = await page.evaluate(() =>
      Number(getComputedStyle(document.getElementById('c')!).opacity),
    )
    expect(c).toBeCloseTo(0.5, 1)
  })

  test('aborting stops every part where it is', async () => {
    const { page, clock } = await clockedPage(browser, code, ROOM)
    await page.evaluate(() => ((window as any).stop = new AbortController()))
    await page.evaluate(() => {
      const w = window as any
      const $ = (id: string) => document.getElementById(id)!
      w.theater.animate(
        [
          [
            $('title'),
            { opacity: [0, 1] },
            { duration: 300, easing: 'linear' },
          ],
        ],
        { signal: w.stop.signal },
      )
    })
    await clock.advance(150)
    await page.evaluate(() => (window as any).stop.abort())
    await clock.advance(200)
    expect(await opacity(page)).toBeCloseTo(0.5, 1)
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
  })

  test('aborting after one part was cancelled still settles the others', async () => {
    const { page, clock } = await clockedPage(browser, code, ROOM)
    await page.evaluate(() => {
      const w = window as any
      const $ = (id: string) => document.getElementById(id)!
      w.stop = new AbortController()
      w.theater.animate(
        [
          [$('title'), { opacity: [0, 1] }, { duration: 1000 }],
          [
            $('count'),
            { opacity: [0, 1] },
            { duration: 1000, with: 'previous' },
          ],
        ],
        { signal: w.stop.signal },
      )
    })
    await clock.advance(400)
    await page.evaluate(() =>
      document.getElementById('title')!.getAnimations()[0]!.cancel(),
    )
    await clock.advance(0) // a step for the group's finished to reject
    const count = await page.evaluate(() => {
      ;(window as any).stop.abort()
      const count = document.getElementById('count')!
      return { left: count.getAnimations().length, inline: count.style.opacity }
    })
    expect(count.left).toBe(0)
    expect(count.inline).not.toBe('')
  })

  test('stagger: each element of a list starts later, from where it says', async () => {
    const { page, clock } = await clockedPage(
      browser,
      code,
      '<p class="c">1</p><p class="c">2</p><p class="c">3</p>',
    )
    await page.evaluate(() => {
      const w = window as any
      w.theater.animate(
        document.querySelectorAll('.c'),
        { opacity: [0, 1] },
        {
          duration: 200,
          easing: 'linear',
          delay: w.theater.stagger(100, { from: 'last' }),
        },
      )
    })
    await clock.advance(200)
    const opacities = await page.evaluate(() =>
      [...document.querySelectorAll('.c')].map((el) =>
        Number(getComputedStyle(el).opacity),
      ),
    )
    expect(opacities[0]).toBe(0)
    expect(opacities[1]).toBeCloseTo(0.5, 1)
    expect(opacities[2]).toBe(1)
  })

  test('a staggered group runs while any member runs, at the furthest time', async () => {
    const { page, clock } = await clockedPage(
      browser,
      code,
      '<p class="c">1</p><p class="c">2</p><p class="c">3</p>',
    )
    await page.evaluate(() => {
      const w = window as any
      w.group = w.theater.animate(
        document.querySelectorAll('.c'),
        { opacity: [0, 1] },
        { duration: 200, easing: 'linear', delay: w.theater.stagger(100) },
      )
    })
    await clock.advance(250) // the first ended at 200, the last runs until 400
    const now = await page.evaluate(() => {
      const w = window as any
      return {
        state: w.group.playState,
        time: w.group.currentTime,
        first: w.group.members[0].playState,
      }
    })
    expect(now.first).not.toBe('running') // done: what it showed stays inline
    expect(now.state).toBe('paused') // the test clock holds the members it moves; not the first one's idle
    expect(now.time).toBeGreaterThanOrEqual(250)
  })

  test('iterations repeat the whole sequence: every part goes back to its start', async () => {
    const { page, clock } = await clockedPage(browser, code, PAIR)
    await page.evaluate(() => {
      const w = window as any
      w.seen = []
      w.theater.animate(
        [
          w.fade('a'),
          w.fade('b'),
          [
            [0, 100],
            (v: number) => w.seen.push(v),
            { duration: 100, easing: 'linear', with: 'previous' },
          ],
        ],
        { iterations: 3 },
      )
    })
    await clock.advance(50)
    expect(await both(page)).toEqual([0.5, 0])
    await clock.advance(200) // 250: the second time through
    expect(await both(page)).toEqual([0.5, 0])
    await clock.advance(100) // 350
    expect(await both(page)).toEqual([1, 0.5])
    // the value is written on frame-loop ticks: the last one is at most a frame behind
    const seen = await page.evaluate(() => (window as any).seen.at(-1))
    expect(Math.abs(seen - 50)).toBeLessThan(17)
    await clock.advance(100) // 450: the third
    expect(await both(page)).toEqual([0.5, 0])
    await clock.advance(200) // 650: ended, kept inline
    expect(await both(page)).toEqual([1, 1])
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
  })

  test('two parts moving one value: each writes from its place on, so the later one waits without undoing the first', async () => {
    const { page, clock } = await clockedPage(browser, code, '')
    await page.evaluate(() => {
      const w = window as any
      w.room = w.theater.animate(
        [
          [
            [0, 10],
            (v: number) => (w.value = v),
            { duration: 100, easing: 'linear' },
          ],
          [
            [10, 20],
            (v: number) => (w.value = v),
            { duration: 100, easing: 'linear', delay: 100 },
          ],
        ],
        { iterations: 2 },
      )
      w.room.pause()
    })
    const at = (ms: number) =>
      page.evaluate((ms) => {
        const w = window as any
        w.room.currentTime = ms
        return Math.round(w.value)
      }, ms)
    // 300 ms each time through: the first part, a wait, the second
    expect([await at(50), await at(150), await at(250)]).toEqual([5, 10, 15])
    expect([await at(350), await at(450), await at(550)]).toEqual([5, 10, 15])
    await clock.advance(0)
  })

  test('delay waits before the whole sequence, counted in its currentTime; duration stays one time through', async () => {
    const { page, clock } = await clockedPage(browser, code, PAIR)
    const duration = await page.evaluate(() => {
      const w = window as any
      w.room = w.theater.animate(
        [
          w.fade('a'),
          [
            [0, 100],
            (v: number) => (w.value = v),
            { duration: 100, easing: 'linear', with: 'previous' },
          ],
        ],
        { delay: 100 },
      )
      return w.room.duration
    })
    expect(duration).toBe(100)
    await clock.advance(50)
    expect(await both(page)).toEqual([0, 1]) // a waits in its first state
    expect(await page.evaluate(() => (window as any).value)).toBeUndefined()
    await clock.advance(100) // 150
    expect((await both(page))[0]).toBe(0.5)
    await page.evaluate(() => {
      const room = (window as any).room
      room.pause()
      room.currentTime = 175
    })
    expect((await both(page))[0]).toBe(0.75)
    expect(await page.evaluate(() => (window as any).value)).toBe(75)
  })

  test("repeatDelay rests between times through, at both ends with 'alternate': gsap's timeline, elements and values alike", async () => {
    const { page } = await clockedPage(browser, code, PAIR)
    const seen = await page.evaluate(() => {
      const w = window as any
      const whole = {
        delay: 100,
        iterations: 3,
        direction: 'alternate',
        repeatDelay: 50,
      }
      const elements = w.theater.animate([w.fade('a'), w.fade('b')], whole)
      w.v = { a: 0, b: 0 }
      const value = (key: string) => [
        [0, 1],
        (x: number) => (w.v[key] = x),
        { duration: 100, easing: 'linear' },
      ]
      const values = w.theater.animate([value('a'), value('b')], whole)
      elements.pause()
      values.pause()
      const opacity = (id: string) =>
        Number(getComputedStyle(document.getElementById(id)!).opacity)
      const round = (x: number) => Math.round(x * 1000) / 1000
      return [150, 250, 320, 370, 420, 470, 520, 575, 650, 720, 800].map(
        (ms) => {
          elements.currentTime = ms
          values.currentTime = ms
          return [
            [round(opacity('a')), round(opacity('b'))],
            [round(w.v.a), round(w.v.b)],
          ]
        },
      )
    })
    // gsap.timeline({ delay: 0.1, repeat: 2, yoyo: true, repeatDelay: 0.05 }), two 0.1 s tweens
    const GSAP = [
      [0.5, 0],
      [1, 0.5],
      [1, 1],
      [1, 0.8],
      [1, 0.3],
      [0.8, 0],
      [0.3, 0],
      [0, 0],
      [0.5, 0],
      [1, 0.2],
      [1, 1],
    ]
    expect(seen.map(([elements]) => elements)).toEqual(GSAP)
    expect(seen.map(([, values]) => values)).toEqual(GSAP)
  })

  test('a segment with its own repeatDelay rests between its times through, and the next one waits for all of it', async () => {
    const { page } = await clockedPage(browser, code, PAIR)
    const seen = await page.evaluate(() => {
      const w = window as any
      const a = document.getElementById('a')!
      const room = w.theater.animate([
        [
          a,
          { opacity: [0, 1] },
          { duration: 100, easing: 'linear', iterations: 2, repeatDelay: 50 },
        ],
        w.fade('b'),
      ])
      room.pause()
      const opacity = (id: string) =>
        Number(getComputedStyle(document.getElementById(id)!).opacity)
      return {
        duration: room.duration,
        at: [50, 125, 175, 260, 300].map((ms) => {
          room.currentTime = ms
          return [opacity('a'), opacity('b')].map(
            (x) => Math.round(x * 1000) / 1000,
          )
        }),
      }
    })
    // gsap: .to(a, { duration: 0.1, repeat: 1, repeatDelay: 0.05 }).to(b, { duration: 0.1 })
    expect(seen.duration).toBe(350)
    expect(seen.at).toEqual([
      [0.5, 0],
      [1, 0],
      [0.25, 0],
      [1, 0.1],
      [1, 0.5],
    ])
  })

  test('a value part the clock leaves behind writes its start: on the next time through, the first part shows, not the end of the second', async () => {
    const { page, clock } = await clockedPage(browser, code, '')
    await page.evaluate(() => {
      const w = window as any
      const write = (v: number) => (w.value = v)
      w.theater.animate(
        [
          [[0, 10], write, { duration: 100, easing: 'linear', delay: 50 }],
          [[10, 20], write, { duration: 100, easing: 'linear' }],
        ],
        { iterations: 2 },
      )
    })
    await clock.advance(240)
    expect(await page.evaluate(() => (window as any).value)).toBeGreaterThan(18)
    // 272: the second time through, 22 ms in, before either part's place: gsap
    // rewinds the last part to its start, then the first, which ends on top
    await clock.advance(32)
    expect(await page.evaluate(() => (window as any).value)).toBe(0)
  })

  test("direction 'alternate': a value part comes back to its start once the way back passes its place", async () => {
    const { page, clock } = await clockedPage(browser, code, '')
    await page.evaluate(() => {
      const w = window as any
      w.theater.animate(
        [
          [[0, 1], () => {}, { duration: 100, easing: 'linear' }],
          [
            [0, -100],
            (x: number) => (w.x = x),
            { duration: 100, easing: w.theater.elasticOut },
          ],
        ],
        { iterations: Infinity, direction: 'alternate' },
      )
    })
    // the way back passes the part's place 300 ms in; the last frame may be up to 16 ms back
    await clock.advance(280)
    expect(await page.evaluate(() => (window as any).x)).not.toBe(0)
    await clock.advance(50)
    expect(await page.evaluate(() => (window as any).x)).toBe(0)
  })

  test('a nested sequence placed late, alternating: its value comes back to its start too', async () => {
    const { page, clock } = await clockedPage(browser, code, '')
    await page.evaluate(() => {
      const w = window as any
      w.theater.animate(
        [
          [
            [
              [
                [0, 180],
                (turn: number) => (w.turn = turn),
                { duration: 200, easing: w.theater.elasticOut },
              ],
            ],
            { at: 100 },
          ],
        ],
        { iterations: Infinity, direction: 'alternate' },
      )
    })
    // 300 long: back through 100 between 496 (at 104) and 512 (at 88)
    await clock.advance(496)
    expect(await page.evaluate(() => (window as any).turn)).not.toBe(0)
    await clock.advance(16)
    expect(await page.evaluate(() => (window as any).turn)).toBe(0)
  })

  test('seeking back: the same moment gives the same value, whatever was seeked before', async () => {
    const { page, clock } = await clockedPage(browser, code, '')
    const seen = await page.evaluate(() => {
      const w = window as any
      const room = w.theater.animate([
        [[0, 1], () => {}, { duration: 100, easing: 'linear' }],
        [
          [0, 100],
          (v: number) => (w.value = v),
          { duration: 100, easing: 'linear' },
        ],
      ])
      room.pause()
      return [120, 177, 200].map((before) => {
        room.currentTime = before
        room.currentTime = 50
        return w.value
      })
    })
    expect(seen).toEqual([0, 0, 0])
    await clock.advance(0)
  })

  test("direction 'alternate' plays every other time through backwards", async () => {
    const { page, clock } = await clockedPage(browser, code, PAIR)
    await page.evaluate(() => {
      const w = window as any
      w.theater.animate([w.fade('a'), w.fade('b')], {
        iterations: 2,
        direction: 'alternate',
      })
    })
    await clock.advance(250) // 50 into the way back: at 150
    expect(await both(page)).toEqual([1, 0.5])
    await clock.advance(100) // 350: at 50
    expect(await both(page)).toEqual([0.5, 0])
    await clock.advance(100) // 450: ended where it began
    expect(await both(page)).toEqual([0, 0])
  })

  test('iterations: Infinity repeats until the signal stops it where it is', async () => {
    const { page, clock } = await clockedPage(browser, code, PAIR)
    await page.evaluate(() => {
      const w = window as any
      w.stop = new AbortController()
      w.theater.animate([w.fade('a'), w.fade('b')], {
        iterations: Infinity,
        signal: w.stop.signal,
      })
    })
    await clock.advance(10_050)
    expect(await both(page)).toEqual([0.5, 0])
    await clock.advance(100) // 10 150
    await page.evaluate(() => (window as any).stop.abort())
    await clock.advance(100)
    expect(await both(page)).toEqual([1, 0.5])
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
  })

  test('a nested sequence repeats inside the one that holds it', async () => {
    const { page, clock } = await clockedPage(browser, code, PAIR)
    const duration = await page.evaluate(() => {
      const w = window as any
      return w.theater.animate([
        w.fade('a'),
        [[w.fade('b')], { iterations: 2 }],
      ]).duration
    })
    expect(duration).toBe(300)
    await clock.advance(150)
    expect(await both(page)).toEqual([1, 0.5])
    await clock.advance(100) // 250: b's second time
    expect(await both(page)).toEqual([1, 0.5])
  })

  test('a sequence checks its iterations and direction as WAAPI does', async () => {
    const { page } = await clockedPage(browser, code, PAIR)
    const errors = await page.evaluate(() => {
      const w = window as any
      return [
        { iterations: -1 },
        { iterations: NaN },
        { direction: 'sideways' },
      ].map((options) => {
        try {
          w.theater.animate([w.fade('a')], options)
        } catch (error) {
          return (error as Error).name
        }
      })
    })
    expect(errors).toEqual(['TypeError', 'TypeError', 'TypeError'])
  })

  test('a value segment is checked as animate checks a value', async () => {
    const { page } = await clockedPage(browser, code, '')
    const errors = await page.evaluate(() =>
      [
        [[5], () => {}],
        [[], () => {}],
        [[0, 1], () => {}, { iterations: Infinity }],
        [[0, 1], () => {}, { duration: NaN }],
      ].map((segment) => {
        try {
          ;(window as any).theater.animate([segment])
        } catch (error) {
          return (error as Error).name
        }
      }),
    )
    expect(errors).toEqual([
      'RangeError',
      'RangeError',
      'RangeError',
      'TypeError',
    ])
  })

  test("under reduced motion, a value segment with reduce: 'jump' ends at once", async () => {
    const { page } = await clockedPage(browser, code, '')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const value = await page.evaluate(() => {
      const w = window as any
      w.theater.animate([
        [
          [0, 100],
          (v: number) => (w.value = v),
          { duration: 400, reduce: 'jump' },
        ],
      ])
      return w.value
    })
    expect(value).toBe(100)
  })

  test('the page speed scales an inertia segment, delay and at, as it scales durations', async () => {
    const { page } = await clockedPage(browser, code, '<p id="a">a</p>')
    const lengths = await page.evaluate(() => {
      const { animate, setSpeed } = (window as any).theater
      const a = document.getElementById('a')!
      const fling = [[0], () => {}, { inertia: { velocity: 2000 } }]
      const fade = { opacity: [0, 1] }
      const measure = () => [
        animate([fling]).duration,
        animate([
          [a, fade, { duration: 400 }],
          [a, fade, { duration: 400, delay: 200 }],
        ]).duration,
        animate([[a, fade, { duration: 400, at: 1000 }]]).duration,
      ]
      const one = measure()
      setSpeed(document.documentElement, 2)
      return { one, two: measure() }
    })
    expect(lengths.two[0]).toBeCloseTo(lengths.one[0] / 2, 0)
    expect(lengths.one.slice(1)).toEqual([1000, 1400])
    expect(lengths.two.slice(1)).toEqual([500, 700])
  })

  test('an empty list of elements is a part that takes no time', async () => {
    const { page } = await clockedPage(browser, code, '<p id="a">a</p>')
    const duration = await page.evaluate(() => {
      const a = document.getElementById('a')!
      const fade = { opacity: [0, 1] }
      return (window as any).theater.animate([
        [a, fade, { duration: 100 }],
        [document.querySelectorAll('.none'), fade, { duration: 100 }],
        [[], fade],
        [a, fade, { duration: 100 }],
      ]).duration
    })
    expect(duration).toBe(200)
  })

  test('one part that cannot be settled is reported; the others still are', async () => {
    const { page, clock } = await clockedPage(
      browser,
      code,
      '<p id="a">a</p><p id="b">b</p>',
    )
    await page.evaluate(() => {
      const w = window as any
      const $ = (id: string) => document.getElementById(id)!
      w.errors = []
      addEventListener('error', (e: ErrorEvent) =>
        w.errors.push(e.error?.message),
      )
      const room = w.theater.animate([
        [$('a'), { opacity: [0, 1] }, { duration: 100 }],
        [$('b'), { opacity: [0, 1] }, { duration: 100, with: 'previous' }],
      ])
      room.members[0].commitStyles = () => {
        throw new Error('boom')
      }
    })
    await clock.advance(150)
    const seen = await page.evaluate(() => ({
      errors: (window as any).errors,
      b: document.getElementById('b')!.style.opacity,
      left: document.getElementById('b')!.getAnimations().length,
    }))
    expect(seen).toEqual({ errors: ['boom'], b: '1', left: 0 })
  })

  test('two parts moving one property of one element: each shows only from its place on, every time through', async () => {
    const { page } = await clockedPage(browser, code, '<p id="a">a</p>')
    await page.evaluate(() => {
      const w = window as any
      const a = document.getElementById('a')!
      w.room = w.theater.animate(
        [
          [
            a,
            { translate: ['0px', '100px'] },
            { duration: 100, easing: 'linear' },
          ],
          // starts elsewhere: a jump at its place, not before it
          [
            a,
            { translate: ['300px', '400px'] },
            { duration: 100, easing: 'linear', delay: 100 },
          ],
        ],
        { iterations: 2 },
      )
      w.room.pause()
    })
    const at = (ms: number) =>
      page.evaluate((ms) => {
        const w = window as any
        w.room.currentTime = ms
        return getComputedStyle(document.getElementById('a')!).translate
      }, ms)
    // 300 ms each time through: the first part, a wait holding its end, the second
    expect([await at(50), await at(150), await at(250)]).toEqual([
      '50px',
      '100px',
      '350px',
    ])
    expect([await at(350), await at(450), await at(550)]).toEqual([
      '50px',
      '100px',
      '350px',
    ])
  })

  test("two parts on one property, direction 'alternate': the way back shows each in its turn", async () => {
    const { page } = await clockedPage(browser, code, '<p id="a">a</p>')
    await page.evaluate(() => {
      const w = window as any
      const a = document.getElementById('a')!
      w.room = w.theater.animate(
        [
          [
            a,
            { translate: ['0px', '100px'] },
            { duration: 100, easing: 'linear' },
          ],
          [
            a,
            { translate: ['100px', '200px'] },
            { duration: 100, easing: 'linear' },
          ],
        ],
        { iterations: 2, direction: 'alternate' },
      )
      w.room.pause()
    })
    const at = (ms: number) =>
      page.evaluate((ms) => {
        const w = window as any
        w.room.currentTime = ms
        return getComputedStyle(document.getElementById('a')!).translate
      }, ms)
    expect([await at(50), await at(150)]).toEqual(['50px', '150px'])
    expect([await at(250), await at(350)]).toEqual(['150px', '50px']) // back: at 150, at 50
  })

  test('only the shared property waits its turn; another one on the element runs where it is placed', async () => {
    const { page } = await clockedPage(browser, code, '<p id="a">a</p>')
    await page.evaluate(() => {
      const w = window as any
      const a = document.getElementById('a')!
      w.room = w.theater.animate([
        [a, { opacity: [0, 1] }, { duration: 100, easing: 'linear' }],
        [
          a,
          { translate: ['0px', '100px'] },
          { duration: 100, easing: 'linear', with: 'previous' },
        ],
        [a, { opacity: [1, 0.2] }, { duration: 100, easing: 'linear' }],
      ])
      w.room.pause()
    })
    const at = (ms: number) =>
      page.evaluate((ms) => {
        const w = window as any
        w.room.currentTime = ms
        const style = getComputedStyle(document.getElementById('a')!)
        return [Math.round(Number(style.opacity) * 100) / 100, style.translate]
      }, ms)
    expect(await at(50)).toEqual([0.5, '50px'])
    expect(await at(150)).toEqual([0.6, '100px'])
  })

  test('one property across a nested sequence waits its turn too', async () => {
    const { page } = await clockedPage(browser, code, '<p id="a">a</p>')
    await page.evaluate(() => {
      const w = window as any
      const a = document.getElementById('a')!
      w.room = w.theater.animate([
        [
          a,
          { translate: ['0px', '100px'] },
          { duration: 100, easing: 'linear' },
        ],
        [
          [
            [
              a,
              { translate: ['200px', '300px'] },
              { duration: 100, easing: 'linear' },
            ],
          ],
        ],
      ])
      w.room.pause()
    })
    const at = (ms: number) =>
      page.evaluate((ms) => {
        const w = window as any
        w.room.currentTime = ms
        return getComputedStyle(document.getElementById('a')!).translate
      }, ms)
    expect([await at(50), await at(150)]).toEqual(['50px', '250px'])
  })

  test('a part given only where to go starts from where the one before left it', async () => {
    const { page } = await clockedPage(browser, code, '<p id="a">a</p>')
    await page.evaluate(() => {
      const w = window as any
      const a = document.getElementById('a')!
      w.room = w.theater.animate([
        [a, { translate: '100px' }, { duration: 100, easing: 'linear' }],
        [
          a,
          { translate: '200px' },
          { duration: 100, easing: 'linear', delay: 100 },
        ],
      ])
      w.room.pause()
    })
    const at = (ms: number) =>
      page.evaluate((ms) => {
        const w = window as any
        w.room.currentTime = ms
        return getComputedStyle(document.getElementById('a')!).translate
      }, ms)
    expect([await at(50), await at(150), await at(250)]).toEqual([
      '50px',
      '100px',
      '150px',
    ])
  })
  test('a spring in the middle of one property overshoots as it would alone', async () => {
    const { page } = await clockedPage(browser, code, '<p id="a">a</p>')
    const seen = await page.evaluate(() => {
      const w = window as any
      const a = document.getElementById('a')!
      const spring = { duration: 300, bounce: 0.5 }
      w.room = w.theater.animate([
        [
          a,
          { translate: ['0px', '100px'] },
          { duration: 100, easing: 'linear' },
        ],
        [a, { translate: ['100px', '200px'] }, { spring }],
        [
          a,
          { translate: ['200px', '300px'] },
          { duration: 100, easing: 'linear' },
        ],
      ])
      w.room.pause()
      const curve = new w.theater.SpringCurve(spring)
      const px = (ms: number) => {
        w.room.currentTime = ms
        return parseFloat(getComputedStyle(a).translate)
      }
      let peak = 0
      let expected = 0
      for (let ms = 0; ms <= curve.duration; ms++) {
        peak = Math.max(peak, px(100 + ms))
        expected = Math.max(expected, 100 + 100 * curve.at(ms))
      }
      return { peak, expected, after: px(100 + curve.duration + 50) }
    })
    expect(seen.expected).toBeGreaterThan(205) // the spring does overshoot
    expect(Math.abs(seen.peak - seen.expected)).toBeLessThan(1)
    expect(seen.after).toBeCloseTo(250, 0) // the next part runs from 200px
  })

  test('a back-eased middle part goes past its end as the same easing alone does', async () => {
    const { page } = await clockedPage(
      browser,
      code,
      '<p id="a">a</p><p id="b">b</p>',
    )
    const seen = await page.evaluate(() => {
      const w = window as any
      const a = document.getElementById('a')!
      const b = document.getElementById('b')!
      const easing = 'cubic-bezier(0.34, 1.56, 0.64, 1)'
      w.room = w.theater.animate([
        [
          a,
          { translate: ['0px', '100px'] },
          { duration: 100, easing: 'linear' },
        ],
        [a, { translate: ['100px', '200px'] }, { duration: 200, easing }],
        [
          a,
          { translate: ['200px', '300px'] },
          { duration: 100, easing: 'linear' },
        ],
      ])
      w.room.pause()
      const alone = b.animate(
        { translate: ['100px', '200px'] },
        { duration: 200, easing, fill: 'both' },
      )
      alone.pause()
      const pairs: [number, number][] = []
      for (let ms = 0; ms <= 200; ms += 10) {
        w.room.currentTime = 100 + ms
        alone.currentTime = ms
        pairs.push([
          parseFloat(getComputedStyle(a).translate),
          parseFloat(getComputedStyle(b).translate),
        ])
      }
      return pairs
    })
    expect(Math.max(...seen.map(([inSequence]) => inSequence))).toBeGreaterThan(
      205,
    )
    for (const [inSequence, alone] of seen)
      expect(Math.abs(inSequence - alone)).toBeLessThan(0.5)
  })

  test('a part given only where to go, starting while the one before still runs, starts from where that one is', async () => {
    const { page } = await clockedPage(browser, code, '<p id="a">a</p>')
    const make = (options: object) =>
      page.evaluate((options) => {
        const w = window as any
        const a = document.getElementById('a')!
        w.room?.cancel()
        w.room = w.theater.animate(
          [
            [
              a,
              { translate: ['0px', '100px'] },
              { duration: 100, easing: 'linear' },
            ],
            [
              a,
              { translate: '200px' },
              { duration: 100, easing: 'linear', with: 'previous', delay: 50 },
            ],
          ],
          options,
        )
        w.room.pause()
      }, options)
    const at = (ms: number) =>
      page.evaluate((ms) => {
        const w = window as any
        w.room.currentTime = ms
        return getComputedStyle(document.getElementById('a')!).translate
      }, ms)
    await make({ iterations: 2 })
    // 150 ms each time through: from 50px at 50 ms, no jump to 100px
    expect([await at(25), await at(50), await at(100)]).toEqual([
      '25px',
      '50px',
      '125px',
    ])
    expect([await at(175), await at(200), await at(225)]).toEqual([
      '25px',
      '50px',
      '87.5px',
    ])
    await make({ iterations: 2, direction: 'alternate' })
    expect([await at(175), await at(260)]).toEqual(['162.5px', '40px']) // back: at 125, at 40
  })

  test('under reduced motion, parts on one property jump to the last end, a spring among them too', async () => {
    const { page } = await clockedPage(browser, code, '<p id="a">a</p>')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const seen = await page.evaluate(() => {
      const w = window as any
      const a = document.getElementById('a')!
      w.room = w.theater.animate([
        [
          a,
          { translate: ['0px', '100px'] },
          { duration: 100, easing: 'linear' },
        ],
        [a, { translate: ['100px', '200px'] }, { spring: { bounce: 0.5 } }],
        [a, { translate: '300px' }, { duration: 100, easing: 'linear' }],
      ])
      w.room.pause()
      const seen: string[] = []
      for (const ms of [0, 150, 400]) {
        w.room.currentTime = ms
        seen.push(getComputedStyle(a).translate)
      }
      return seen
    })
    expect(seen).toEqual(['300px', '300px', '300px'])
  })
  test('a function segment runs once the sequence reaches it, in its order, and takes no time', async () => {
    const { page, clock } = await clockedPage(browser, code, MARKED)
    await play(page, [
      ['fade', 'a'],
      ['mark', 'opened'],
      ['fade', 'b'],
      ['mark', 'shown'],
      ['mark', 'after'],
    ])
    expect(await page.evaluate(() => (window as any).room.duration)).toBe(200)
    await clock.advance(80)
    expect(await calls(page)).toEqual([])
    await clock.advance(40) // 120
    expect(await calls(page)).toEqual(['opened'])
    await clock.advance(100) // 220: the end
    expect(await calls(page)).toEqual(['opened', 'shown', 'after'])
  })

  test("a function segment takes with, a label, delay and at, as every segment's place", async () => {
    const { page, clock } = await clockedPage(browser, code, MARKED)
    await play(page, [
      ['fade', 'a'],
      'opened',
      ['fade', 'b'],
      ['mark', 'creak', { with: 'opened', delay: 40 }],
      ['mark', 'light', { with: 'opened' }],
      ['mark', 'early', { at: 20 }],
    ])
    await clock.advance(50)
    expect(await calls(page)).toEqual(['early'])
    await clock.advance(70) // 120
    expect(await calls(page)).toEqual(['early', 'light'])
    await clock.advance(40) // 160
    expect(await calls(page)).toEqual(['early', 'light', 'creak'])
  })

  test('with iterations, a function segment runs each time through, one at the start included', async () => {
    const { page, clock } = await clockedPage(browser, code, MARKED)
    await play(
      page,
      [
        ['mark', 'start'],
        ['fade', 'a'],
        ['mark', 'middle'],
        ['fade', 'b'],
      ],
      { iterations: 3 },
    )
    expect(await calls(page)).toEqual(['start']) // at 0: as the sequence starts
    await clock.advance(120)
    expect(await calls(page)).toEqual(['start', 'middle'])
    await clock.advance(100) // 220: the second time through
    expect(await calls(page)).toEqual(['start', 'middle', 'start'])
    await clock.advance(400) // 620: past the end
    expect(await calls(page)).toEqual([
      ...['start', 'middle'],
      ...['start', 'middle'],
      ...['start', 'middle'],
    ])
  })

  test("with direction 'alternate', a function segment runs only on the times through that play forwards", async () => {
    const { page, clock } = await clockedPage(browser, code, MARKED)
    await play(
      page,
      [
        ['fade', 'a'],
        ['mark', 'middle'],
        ['fade', 'b'],
      ],
      {
        iterations: 3,
        direction: 'alternate',
      },
    )
    await clock.advance(350) // past 100 going forwards, and 300 (100 of the way back)
    expect(await calls(page)).toEqual(['middle'])
    await clock.advance(300) // 650: past 500, forwards again, and the end
    expect(await calls(page)).toEqual(['middle', 'middle'])
  })

  test('reversed, a function segment the sequence goes back over does not run; forwards again, it does', async () => {
    const { page, clock } = await clockedPage(browser, code, MARKED)
    await play(page, [
      ['fade', 'a'],
      ['mark', 'middle'],
      ['fade', 'b'],
    ])
    await clock.advance(150)
    await page.evaluate(() => (window as any).room.reverse())
    await clock.advance(100) // back to 50
    expect(await calls(page)).toEqual(['middle'])
    await page.evaluate(() => (window as any).room.reverse())
    await clock.advance(100) // forwards to 150
    expect(await calls(page)).toEqual(['middle', 'middle'])
  })

  test('a seek over a function segment does not run it; playing on from there runs what comes after', async () => {
    const { page, clock } = await clockedPage(browser, code, MARKED)
    await play(page, [
      ['fade', 'a'],
      ['mark', 'opened'],
      ['fade', 'b'],
      ['mark', 'shown'],
    ])
    await page.evaluate(() => {
      const room = (window as any).room
      room.pause()
      room.currentTime = 150
      room.play()
    })
    await clock.advance(100) // to the end
    expect(await calls(page)).toEqual(['shown'])
    await page.evaluate(() => {
      const room = (window as any).room
      room.pause()
      room.currentTime = 50
      room.currentTime = 180 // forwards, but a seek
    })
    expect(await calls(page)).toEqual(['shown'])
  })

  test('finish() runs the function segments still to come, in order, each time through', async () => {
    const { page, clock } = await clockedPage(browser, code, MARKED)
    await play(
      page,
      [
        ['fade', 'a'],
        ['mark', 'opened'],
        ['fade', 'b'],
        ['mark', 'shown'],
      ],
      { iterations: 2 },
    )
    await clock.advance(150)
    await page.evaluate(() => (window as any).room.finish())
    expect(await calls(page)).toEqual(['opened', 'shown', 'opened', 'shown'])
    expect(await page.evaluate(() => (window as any).room.playState)).toBe(
      'finished',
    )
  })

  test('under reduced motion, a function segment still runs at its moment: only the parts that move jump', async () => {
    const { page, clock } = await clockedPage(browser, code, MARKED)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await play(page, [
      ['fade', 'a'],
      ['mark', 'opened'],
      ['fade', 'b'],
    ])
    await clock.advance(80)
    expect(await calls(page)).toEqual([])
    await clock.advance(40)
    expect(await calls(page)).toEqual(['opened'])
  })

  test('a function that throws is reported, and the sequence goes on: the next one runs, and it ends', async () => {
    const { page, clock } = await clockedPage(browser, code, MARKED)
    await page.evaluate(() => {
      const w = window as any
      w.errors = []
      addEventListener('error', (e: ErrorEvent) =>
        w.errors.push(e.error?.message),
      )
      w.room = w.theater.animate([
        w.fade('a'),
        [
          () => {
            throw new Error('the door is stuck')
          },
        ],
        [w.mark('light')],
        w.fade('b'),
      ])
    })
    await clock.advance(220)
    expect(await calls(page)).toEqual(['light'])
    expect(await page.evaluate(() => (window as any).errors)).toEqual([
      'the door is stuck',
    ])
    expect(await page.evaluate(() => (window as any).room.playState)).toBe(
      'finished',
    )
  })

  test("in a nested sequence, a function segment runs on each of its forward times through, and the outer one's place counts", async () => {
    const { page, clock } = await clockedPage(browser, code, MARKED)
    await play(page, [
      ['fade', 'a'],
      [
        [
          ['mark', 'in'],
          ['fade', 'b'],
        ],
        { iterations: 2 },
      ],
      [
        [
          ['fade', 'a'],
          ['mark', 'turn'],
          ['fade', 'b'],
        ],
        { iterations: 2, direction: 'alternate' },
      ],
      ['mark', 'out'],
    ])
    await clock.advance(80)
    expect(await calls(page)).toEqual([])
    await clock.advance(40) // 120: the first nested one started
    expect(await calls(page)).toEqual(['in'])
    await clock.advance(100) // 220: its second time through
    expect(await calls(page)).toEqual(['in', 'in'])
    await clock.advance(800) // 1020: the alternating one ran forwards once (at 400), back once; then the end
    expect(await calls(page)).toEqual(['in', 'in', 'turn', 'out'])
  })
})
