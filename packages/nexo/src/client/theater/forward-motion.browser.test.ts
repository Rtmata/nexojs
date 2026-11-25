/**
 * theater in a real Worker, in the three engines: values, a sequence
 * with a function segment and a tween run there with no stand-in for the
 * page, at the speed and motion preference the page forwards
 * (forwardMotion → followMotion). Served at http://motion.test (a
 * module worker needs a real origin).
 */
import { describe, expect, test } from 'bun:test'
import {
  chromium,
  firefox,
  webkit,
  type BrowserType,
  type Page,
  type Route,
} from 'playwright'

const engines: [string, BrowserType][] = [
  ['chromium', chromium],
  ['webkit', webkit],
  ['firefox', firefox],
]

const entry = new URL('./forward-motion.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'esm' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

const FILES: Record<string, { contentType: string; body: string }> = {
  '/': {
    contentType: 'text/html',
    body: '<!doctype html><title>theater in a worker</title>',
  },
  '/motion.js': { contentType: 'text/javascript', body: code },
}

function serve(route: Route) {
  const file = FILES[new URL(route.request().url()).pathname]
  return file
    ? route.fulfill({ status: 200, ...file })
    : route.fulfill({ status: 404, body: '' })
}

const ask = (page: Page, message: string) =>
  page.evaluate((m) => (window as any).motionTest.ask(m), message)
const call = (page: Page, name: string, arg?: unknown) =>
  page.evaluate(
    ([name, arg]) => (window as any).motionTest[name as string](arg),
    [name, arg] as const,
  )
/** Until forwardMotion has posted `count` messages, then the last one. */
async function posted(page: Page, count: number) {
  await page.waitForFunction(
    (count) => (window as any).motionTest.sent().length >= count,
    count,
  )
  return (await call(page, 'sent')).at(-1)
}

/** The worker run at each step, in one launch of the engine. */
async function results(engine: BrowserType) {
  const browser = await engine.launch()
  try {
    const page = await browser.newPage()
    await page.route('http://motion.test/**', serve)
    await page.goto('http://motion.test/')
    await page.addScriptTag({ url: '/motion.js', type: 'module' })
    await page.waitForFunction(() => (window as any).motionTest)
    await call(page, 'start')
    const unheard = await ask(page, 'run') // nothing forwarded yet
    const wrong = await ask(page, 'wrong')
    const followOnPage = await call(page, 'followOnPage')

    await ask(page, 'follow')
    await call(page, 'setSpeed', 2)
    await call(page, 'forward')
    const first = await posted(page, 1)
    const atTwo = await ask(page, 'run')

    await page.emulateMedia({ reducedMotion: 'reduce' })
    const reducedPost = await posted(page, 2)
    const reduced = await ask(page, 'run')

    await call(page, 'setSpeed', 4)
    const fasterPost = await posted(page, 3)
    const atFour = await ask(page, 'run')

    // the page stops forwarding: a change is no longer posted
    await call(page, 'stop')
    await call(page, 'setSpeed', 1)
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.evaluate(() => new Promise((done) => setTimeout(done, 50)))
    const sentAfterStop = (await call(page, 'sent')).length

    // the worker stops following: a message is no longer heard
    await ask(page, 'unfollow')
    await call(page, 'post', {
      type: 'theater:motion',
      speed: 0.5,
      reduced: false,
    })
    const unfollowed = await ask(page, 'run')
    return {
      unheard,
      wrong,
      followOnPage,
      first,
      atTwo,
      reducedPost,
      reduced,
      fasterPost,
      atFour,
      sentAfterStop,
      unfollowed,
    }
  } finally {
    await browser.close()
  }
}

/** What a run in the worker reports at `speed`, reduced or not. */
const ran = (speed: number, reduced: boolean) => ({
  reduced,
  valueTime: 100 / speed,
  valueEnd: 100,
  sequenceDuration: 200 / speed,
  sequenceEnd: 20,
  calls: ['called'],
  jump: reduced ? 'finished' : 'running',
  tweenEnd: 5,
})

for (const [name, engine] of engines) {
  const got = await results(engine)
  describe(`theater in a worker in ${name}`, () => {
    test('values, a sequence with a function and a tween run at speed 1, not reduced, before the page posts', () => {
      expect(got.unheard).toEqual(ran(1, false))
    })

    test('the page posts its speed now and on each change; the worker runs at it', () => {
      expect(got.first).toEqual({
        type: 'theater:motion',
        speed: 2,
        reduced: false,
      })
      expect(got.atTwo).toEqual(ran(2, false))
      expect(got.fasterPost).toEqual({
        type: 'theater:motion',
        speed: 4,
        reduced: true,
      })
      expect(got.atFour).toEqual(ran(4, true))
    })

    test('a change of the motion preference is posted; reducedMotion() and reduce: jump follow it', () => {
      expect(got.reducedPost).toEqual({
        type: 'theater:motion',
        speed: 2,
        reduced: true,
      })
      expect(got.reduced).toEqual(ran(2, true))
    })

    test('aborting either half stops it: the page posts nothing more, the worker hears nothing more', () => {
      expect(got.sentAfterStop).toBe(3)
      expect(got.unfollowed).toEqual(ran(4, true))
    })

    test('elements, forwardMotion in a worker and followMotion on the page say what to do instead', () => {
      expect(got.wrong.element).toStartWith(
        'theater: elements animate on the page (WAAPI), and a worker has none',
      )
      expect(got.wrong.forward).toStartWith(
        "theater: forwardMotion is the page's half",
      )
      expect(got.followOnPage).toStartWith(
        "theater: followMotion is the worker's half",
      )
    })
  })
}
