/**
 * The client router in real engines: Chromium, WebKit, Firefox, on a
 * page served by keep so pushState and the Navigation API work.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { chromium, firefox, webkit, type Browser, type Page } from 'playwright'

// Launched outside any hook or test: when a test times out,
// bun kills every process they started.
const browsers: [string, Browser][] = [
  ['chromium', await chromium.launch()],
  ['webkit', await webkit.launch()],
  ['firefox', await firefox.launch()],
]

const entry = new URL('./boat.fixture.tsx', import.meta.url).pathname
// `nexo-source`: the JSX runtime read from its source, as the code under test, not from dist/
const built = await Bun.build({
  entrypoints: [entry],
  format: 'esm',
  conditions: ['nexo-source'],
})
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

/**
 * A blank page on a real HTTP origin. Plain `Bun.serve`, not keep: this test
 * isn't about the server, and stopping a keep server that a browser used,
 * in a process that also ran `Bun.build`, makes a later file's Chrome
 * disconnect (an open investigation, see VISION.md).
 */
let server: ReturnType<typeof Bun.serve>

describe('boat client', () => {
  beforeAll(() => {
    const html = { 'content-type': 'text/html; charset=utf-8' }
    const blank = '<!doctype html><title>boat</title><body></body>'
    server = Bun.serve({
      port: 0,
      fetch: () => new Response(blank, { headers: html }),
    })
  })
  afterAll(async () => {
    await server?.stop()
  })

  for (const [name, browser] of browsers) {
    describe(`boat client in ${name}`, () => {
      let page: Page
      const play = (scenario: string, arg?: unknown) =>
        page.evaluate(([s, a]) => (window as any).scenarios[s as string](a), [
          scenario,
          arg,
        ] as const)

      beforeAll(async () => {
        page = await browser.newPage()
        await page.goto(server.url.href)
        await page.evaluate(async (code) => {
          const url = URL.createObjectURL(
            new Blob([code], { type: 'text/javascript' }),
          )
          ;(window as any).scenarios = await import(url)
        }, code)
      })
      afterAll(async () => {
        await browser?.close()
      })

      test('routes with load: the old page stays while loading, back returns', async () => {
        expect(await play('memoryRoutes')).toEqual({
          first: 'shelf',
          during: { heading: 'shelf', busy: 'true' },
          loaded: 'book 2',
          back: 'shelf',
          log: ['load 2'],
        })
      })

      test('the latest navigation wins, the stale load is aborted', async () => {
        expect(await play('latestWins')).toEqual({
          status: 'ready',
          title: 'book 2',
          log: ['load 1', 'aborted 1', 'load 2'],
        })
      })

      test('notFound(): from load, for no route, and claiming nothing without it', async () => {
        expect(await play('notFoundCases')).toEqual({
          fromLoad: 'lost',
          unmatched: 'lost',
          claimsWithout: false,
        })
      })

      test('the same patterns as the server: static beats a param', async () => {
        expect(await play('specificity')).toEqual({
          static: true,
          param: { id: '7' },
          none: null,
        })
      })

      test("a load that throws shows the route's failed page, else the router's; retry works; nothing without a hook", async () => {
        expect(await play('failing')).toEqual({
          routeOwn: 'route failed: boom',
          afterRetry: 'flaky ok',
          withoutHook: 'flaky ok', // the page before stays
          routerLevel: 'router failed: down',
        })
      })

      test('round 4: a route written as a class keeps `this`; the failure page gives way to the next good page', async () => {
        expect(await play('receiversAndRecovery')).toEqual({
          loaded: 'Dune',
          failed: 'Dune not missing',
          recovered: 'shelf',
        })
      })

      test('review: a foreign-host hash is no route; fragments survive; SVG links and odd hashes never throw', async () => {
        expect(await play('hashSafety')).toEqual({
          foreignHost: new URL(server.url.href).host,
          foreignPath: '/',
          fragment: '/book/3?p=2#reviews',
          written: '#/book/4#notes',
        })
        const svg = await play('svgLink')
        expect(svg.errors).toEqual([])
        expect(svg.seen).toEqual(['svg-link:false'])
        const odd = await play('oddHash')
        expect(odd.errors).toEqual([])
        expect(odd.path).toBe('/book/2')
      })

      test("another site's URL is never claimed: visit() leaves for it", async () => {
        expect(await play('otherSite')).toEqual({
          claims: false,
          left: ['push https://other.example/book/3'],
        })
      })

      test('a load saying notFound() with no not-found page leaves for the server, in place of the entry', async () => {
        expect(await play('notFoundWithoutPage')).toEqual({
          left: ['replace /book/404'],
          shown: 'shelf',
        })
      })

      test("historyUrl: a #hash jump loads nothing; an entry the router doesn't own leaves the page as it is", async () => {
        expect(await play('historyJumps')).toEqual({
          afterJump: ['load 3'],
          afterForeign: 'book 3',
        })
      })

      test('<base target="_blank"> keeps a link without its own target for the browser', async () => {
        expect(await play('baseTarget')).toEqual(['to-book:false'])
      })

      for (const kind of ['navigation', 'history', 'hash', 'memory']) {
        test(`${kind}: back to the first of two visits to one URL returns to that visit's place`, async () => {
          expect(await play('scrollPerEntry', kind)).toEqual({
            heading: 'a',
            scrollY: 100,
          })
        })
      }

      test("memoryUrl: a clicked link is the router's, not the browser's", async () => {
        expect(await play('memoryClick')).toEqual({
          seen: ['to-book:true'],
          heading: 'book 3',
        })
      })

      for (const kind of ['navigation', 'history', 'hash']) {
        test(`${kind}: back to the entry a #hash jump made returns to where the visitor left it`, async () => {
          expect(await play('scrollAfterHashJump', kind)).toEqual({
            heading: 'a',
            scrollY: 1500,
          })
        })

        test(`${kind}: back from a second entry of the same URL returns to the first one's place`, async () => {
          expect(await play('scrollSameUrlBack', kind)).toEqual({
            heading: 'a',
            scrollY: 100,
          })
        })
      }

      test('a leave the source keeps from going (no server behind it) ends the navigation: the scroll is kept again', async () => {
        expect(await play('scrollAfterLeaveStayed')).toEqual({
          heading: 'home',
          scrollY: 0,
        })
      })

      test('a replace that comes before the page it replaces is placed lands at its own #target', async () => {
        const result = await play('replacedBeforePlaced')
        expect(result.heading).toBe('c')
        expect(Math.abs(result.top)).toBeLessThan(2)
      })

      for (const kind of ['history', 'hash'])
        test(`${kind}: back from a #hash jump loads nothing again`, async () => {
          expect(await play('hashJumpAndBack', kind)).toEqual(['load 3'])
        })

      for (const kind of ['history', 'hash'])
        test(`${kind}: two entries back at once, from a #hash jump to an earlier visit of the same page, is the router's`, async () => {
          expect(await play('hashJumpTwoBack', kind)).toEqual([
            'load 3',
            'load 3',
            'load 3',
          ])
        })

      for (const kind of ['history', 'hash'])
        test(`${kind}: back past a #hash jump to an earlier visit of the same page is the router's`, async () => {
          expect(await play('hashJumpBetweenVisits', kind)).toEqual([
            'load 3',
            'load 3',
            'load 5',
            'load 3',
            'load 3',
          ])
        })

      for (const kind of ['history', 'hash'])
        test(`${kind}: back through a #hash jump's entry to the page's own loads nothing again`, async () => {
          expect(await play('hashJumpThroughHistory', kind)).toEqual([
            'load 3',
            'load 5',
            'load 3',
          ])
        })

      for (const kind of ['navigation', 'history', 'hash'])
        test(`${kind}: back to the entry of a #hash jump that didn't move the page returns to where the visitor was`, async () => {
          expect(await play('scrollAfterStillHashJump', kind)).toEqual({
            heading: 'a',
            scrollY: 1500,
          })
        })

      test("a new page starts at the top at once, and back puts the scroll back at once, whatever the page's scroll-behavior", async () => {
        expect(await play('scrollAtOnce')).toEqual({ pushed: 0, back: 2000 })
      })

      for (const kind of ['navigation', 'history', 'hash']) {
        test(`${kind}: the focus after a navigation — document start when lost, the #hash, kept, autofocus; untouched on back and forward`, async () => {
          expect(await play('focusChain', kind)).toEqual({
            lost: 'body (given)',
            hash: 'notes',
            kept: 'shell',
            autofocus: 'auto',
            traverse: 'shell',
          })
        })
      }

      for (const kind of ['navigation', 'history', 'hash']) {
        test(`${kind}: the chain — boat claims its links, the rest go on; back returns`, async () => {
          const result = await play('clickChain', kind)
          expect(result.seen).toEqual([
            'to-server:false',
            'to-new:false',
            'to-book:true',
          ])
          expect(result.heading).toBe('book 3')
          if (kind === 'hash') expect(result.hash).toBe('#/book/3')
          else expect(result.path).toBe('/book/3')
          expect(result.back).toBe(null)
        })
      }
    })
  }
})
