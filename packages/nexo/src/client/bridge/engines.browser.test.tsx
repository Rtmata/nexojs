/**
 * bridge in Chromium, Firefox and WebKit through Playwright, pages served
 * by keep: the head and the sheets a page brings, persisted elements, the
 * same-origin rule, history, nested segments, forms, titles and what is
 * brought ahead. (bridge.browser.test.tsx is the longer suite, in Chrome.)
 * A second server on another port is "another site".
 */
import { afterAll, beforeEach, describe, expect, test } from 'bun:test'
import {
  chromium,
  firefox,
  webkit,
  type BrowserType,
  type Page,
} from 'playwright'
import { bridge } from '../../server/bridge'
import { keep } from '../../server/keep'
import { boat, redirect } from '../../shared/boat'
import { segmentsOf } from '../../shared/bridge/segment-url'
import { render, Segment } from '../../shared/omino'
import { withRules } from '../../shared/omino/with-rules'

const fixture = await bundle()

async function bundle(): Promise<string> {
  const entry = new URL('./engines.fixture.tsx', import.meta.url).pathname
  // `nexo-source`: the JSX runtime read from its source, as the code under test, not from dist/
  const built = await Bun.build({
    entrypoints: [entry],
    format: 'esm',
    conditions: ['nexo-source'],
  })
  if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
  return built.outputs[0]!.text()
}

/** The rule both the mount and the server's segment write: one sheet by name. */
const RULE = '.ruled { color: rgb(0, 128, 0) }'

/** Requests each path got, by path. */
const asked = new Map<string, number>()
const count = (path: string) => asked.set(path, (asked.get(path) ?? 0) + 1)
const times = (path: string) => asked.get(path) ?? 0

const other = await keep({
  router: boat()
    .get('/f', () => {
      count('other /f')
      return html('<div data-bridge-segment="c1">from another site</div>', cors)
    })
    .get('/p', () => {
      count('other /p')
      return html(
        page(
          'other',
          '<div data-bridge-segment="main">from another site</div>',
        ),
        cors,
      )
    }),
  securityHeaders: false,
}).listen(0)

const cors = { headers: { 'access-control-allow-origin': '*' } }

const router = boat()
  .get(
    '/fixture.js',
    () =>
      new Response(fixture, { headers: { 'content-type': 'text/javascript' } }),
  )
  // the head of a page from another folder
  .get('/dir1/a', () =>
    html(
      page('a', '<a id="to-b" href="/dir2/b" data-bridge-target="_top">b</a>'),
    ),
  )
  .get('/dir2/b', () =>
    html(
      page(
        'b',
        '<p id="probe">b</p>',
        '<link rel="stylesheet" href="theme.css">',
      ),
    ),
  )
  .get('/dir2/theme.css', () => css('#probe { margin-left: 9px }'))
  .get('/media/a', () =>
    html(
      page('a', '<a id="to-b" href="/media/b" data-bridge-target="_top">b</a>'),
    ),
  )
  .get('/media/b', () =>
    html(
      page(
        'b',
        '<p id="shown">shown</p>',
        '<style media="print">#shown { display: none }</style>',
      ),
    ),
  )
  .get('/media/c', () =>
    html(
      page(
        'c',
        '<p id="shown">shown</p>',
        `<style media="screen">@import url('/media/imported.css');</style>`,
      ),
    ),
  )
  .get('/media/imported.css', () => css('#shown { letter-spacing: 3px }'))
  // pages that share one <style> with an @import: it is already in when the next one comes
  .get('/imports/:n', (ctx) =>
    html(
      page(
        `imports ${ctx.params.n}`,
        `<p id="n">${ctx.params.n}</p><a id="next" href="/imports/2" data-bridge-target="_top">next</a>`,
        `<style>@import url('/media/imported.css');</style>`,
      ),
    ),
  )
  // a page whose <base> is relative to its own URL
  .get('/dir4/from', () =>
    html(
      page(
        'from',
        '<a id="to-based" href="/dir3/based" data-bridge-target="_top">based</a>',
      ),
    ),
  )
  .get('/dir3/based', () =>
    html(page('based', '<p id="probe">based</p>', '<base href="sub/">')),
  )
  // sheets bridge and a mount both use
  .get('/rules/:n', (ctx) =>
    render(
      <html>
        <head>
          <title>rules</title>
          <script type="module" src="/_nexo/bridge.js" />
          <script type="module" src="/fixture.js" />
        </head>
        <body>
          <div id="host" />
          <Segment name="main">
            {ctx.params.n === '2' ? (
              withRules(
                [RULE],
                <p id="ruled" class="ruled">
                  from bridge
                </p>,
              )
            ) : (
              <a id="next" href="/rules/2">
                next
              </a>
            )}
          </Segment>
        </body>
      </html>,
      { only: only(ctx.url) },
    ),
  )
  .get('/keep/:n', (ctx) =>
    html(
      page(
        `keep ${ctx.params.n}`,
        `<div id="keeper" data-bridge-persist></div>
         <a id="next" href="/keep/2" data-bridge-target="_top">next</a>
         <p id="n">${ctx.params.n}</p>`,
        '<script type="module" src="/fixture.js"></script>',
      ),
    ),
  )
  // a persisted component whose sheet the server wrote as <style> on the first page
  .get('/served-rules/:n', (ctx) =>
    ctx.params.n === '1'
      ? render(
          <html>
            <head>
              <title>served rules 1</title>
              <script type="module" src="/_nexo/bridge.js" />
              <script type="module" src="/fixture.js" />
            </head>
            <body>
              <div id="keeper" data-bridge-persist />
              {withRules([RULE], <p class="ruled">from the server</p>)}
              <a id="next" href="/served-rules/2" data-bridge-target="_top">
                next
              </a>
            </body>
          </html>,
        )
      : html(
          page(
            'served rules 2',
            `<div id="keeper" data-bridge-persist></div><p id="n">2</p>`,
            '<script type="module" src="/fixture.js"></script>',
          ),
        ),
  )
  // a persisted iframe
  .get('/persist/:n', (ctx) =>
    html(
      page(
        `persist ${ctx.params.n}`,
        `<div data-bridge-segment="main">
           <p id="n">${ctx.params.n}</p>
           <iframe id="player" data-bridge-persist src="/frame"></iframe>
         </div>
         <a id="segment" href="/persist/2" data-bridge-target="main">segment</a>
         <a id="whole" href="/persist/3" data-bridge-target="_top">whole</a>`,
      ),
    ),
  )
  .get('/frame', () => {
    count('/frame')
    return html('<!doctype html><title>frame</title><p>playing</p>', {
      headers: { 'cache-control': 'no-store' },
    })
  })
  // the same-origin rule
  .get('/lazy-out', () =>
    html(
      page(
        'lazy',
        `<div data-bridge-segment="c1" data-bridge-src="${other.url!.origin}/f" data-bridge-load="eager">placeholder</div>`,
      ),
    ),
  )
  .get('/redirects', () =>
    html(
      page(
        'redirects',
        `<div data-bridge-segment="main">
           <p id="here">here</p>
           <a id="away" href="/away">away</a>
           <form method="post" action="/away"><button id="away-post">post</button></form>
         </div>`,
      ),
    ),
  )
  .get('/away', () => redirect(`${other.url!.origin}/p`, 302))
  .post('/away', () => redirect(`${other.url!.origin}/p`, 303))
  // what arrives with a whole page
  .get('/eager/:n', (ctx) =>
    html(
      page(
        `eager ${ctx.params.n}`,
        ctx.params.n === '1'
          ? '<a id="next" href="/eager/2" data-bridge-target="_top">next</a>'
          : '<div data-bridge-segment="side" data-bridge-src="/side" data-bridge-load="eager">waiting</div>',
      ),
    ),
  )
  .get('/side', () => html('<div data-bridge-segment="side">side loaded</div>'))
  .get('/hex/:n', (ctx) =>
    html(
      page(
        `hex ${ctx.params.n}`,
        ctx.params.n === '1'
          ? '<div data-bridge-segment="main"><a id="next" href="/hex/2">next</a></div>'
          : '<div data-bridge-segment="main" data-bridge-hex="/hex/marked">marked</div>',
      ),
    ),
  )
  // history
  .get('/trip/:n', (ctx) => {
    count(`/trip/${ctx.params.n}`)
    return html(
      page(
        `trip ${ctx.params.n}`,
        `<div data-bridge-segment="main"><p id="n">trip ${ctx.params.n}</p>
         <a id="next" href="/trip/2" data-bridge-history="push">next</a></div>`,
      ),
      { headers: { 'cache-control': 'no-store' } },
    )
  })
  .get('/whole/:n', (ctx) =>
    html(
      page(
        `whole ${ctx.params.n}`,
        `<p id="n">whole ${ctx.params.n}</p><div style="height: 4000px"></div>
         <a id="next" href="/whole/2" data-bridge-target="_top">next</a>`,
      ),
    ),
  )
  // segments inside segments
  .get('/nest', async (ctx) => {
    const q = ctx.url.searchParams
    await Bun.sleep(Number(q.get('delay') ?? 0))
    return html(
      page(
        'nest',
        `<div data-bridge-segment="panel">panel ${q.get('p') ?? 1}
           <div data-bridge-segment="detail">detail ${q.get('d') ?? 1}</div>
         </div>
         <a id="slow-panel" href="/nest?p=2&d=stale&delay=400" data-bridge-target="panel">panel</a>
         <a id="fast-detail" href="/nest?d=new" data-bridge-target="detail">detail</a>`,
      ),
    )
  })
  .get('/slow', async () => {
    await Bun.sleep(1500)
    return html(page('slow', '<div data-bridge-segment="main">slow</div>'))
  })
  // forms
  .get('/once', () =>
    html(
      page(
        'once',
        `<div data-bridge-segment="main">
           <form method="post" action="/once"><button id="send">send</button></form>
         </div>`,
      ),
    ),
  )
  .post('/once', () => {
    count('POST /once')
    return html('<div data-bridge-segment="main">sent</div>')
  })
  .get('/based', () =>
    html(
      page(
        'based',
        `<div data-bridge-segment="main">
           <form action="buy"><button id="buy">buy</button></form>
         </div>`,
        '<base href="/shop/">',
      ),
    ),
  )
  .get('/shop/buy', () =>
    html('<div data-bridge-segment="main">bought in the shop</div>'),
  )
  .get('/buy', () =>
    html('<div data-bridge-segment="main">bought at /buy</div>'),
  )
  .get('/method', () =>
    html(
      page(
        'method',
        `<div data-bridge-segment="main">
           <form method="post" action="/said"><button id="go" formmethod="">go</button></form>
         </div>`,
      ),
    ),
  )
  .get('/said', () => html('<div data-bridge-segment="main">said GET</div>'))
  .post('/said', () => html('<div data-bridge-segment="main">said POST</div>'))
  // titles
  .get('/titled/:n', (ctx) =>
    render(
      <html>
        <head>
          <title>Room {ctx.params.n}</title>
          <script type="module" src="/_nexo/bridge.js" />
        </head>
        <body>
          <Segment name="main">
            <p id="n">room {ctx.params.n}</p>
          </Segment>
          <a
            id="next"
            href="/titled/2"
            data-bridge-target="main"
            data-bridge-history="push"
          >
            next
          </a>
          <a
            id="untitled"
            href="/untitled"
            data-bridge-target="main"
            data-bridge-history="push"
          >
            untitled
          </a>
        </body>
      </html>,
      { only: only(ctx.url) },
    ),
  )
  .get('/untitled', (ctx) =>
    render(<Segment name="main">no title here</Segment>, {
      only: only(ctx.url),
    }),
  )
  // brought ahead
  .get('/ahead', () =>
    html(
      page(
        'ahead',
        `<div data-bridge-segment="main">ahead</div>
         <a id="hover" href="/ahead-hovered" data-bridge-target="main" data-bridge-prefetch="hover" data-bridge-prefetch-delay="0">hover</a>
         <a id="click" href="/ahead-clicked" data-bridge-target="main">click</a>
         <a id="plain-eager" href="/ahead-plain" data-bridge-target="_none" data-bridge-prefetch="eager">plain</a>
         <a id="eager" href="/ahead-eager" data-bridge-target="main" data-bridge-prefetch="eager">eager</a>`,
      ),
    ),
  )
  .get('/ahead-hovered', () =>
    html('<div data-bridge-segment="main">hovered</div>'),
  )
  .get('/ahead-clicked', () =>
    html('<div data-bridge-segment="main">clicked</div>'),
  )
  .get('/ahead-eager', () =>
    html('<div data-bridge-segment="main">brought on sight</div>'),
  )

const app = await keep({ router }).use(bridge()).listen(0)

afterAll(async () => {
  await app.stop()
  await other.stop()
})

beforeEach(() => asked.clear())

function page(title: string, body: string, head = ''): string {
  return `<!doctype html><html><head><title>${title}</title><script type="module" src="/_nexo/bridge.js"></script>${head}</head><body>${body}</body></html>`
}

function html(text: string, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers)
  headers.set('content-type', 'text/html; charset=utf-8')
  return new Response(text, { ...init, headers })
}

function css(text: string): Response {
  return new Response(text, { headers: { 'content-type': 'text/css' } })
}

function only(url: URL): string[] | undefined {
  return segmentsOf(url).length ? segmentsOf(url) : undefined
}

const engines: [string, BrowserType][] = [
  ['chromium', chromium],
  ['firefox', firefox],
  ['webkit', webkit],
]

for (const [name, engine] of engines) {
  // Launched outside any hook or test: when a test times out, bun kills every process they started.
  const browser = await engine.launch()
  afterAll(() => browser.close())

  /** A page of the app, bridge started, the document marked to tell a reload. */
  async function open(path: string): Promise<Page> {
    const tab = await browser.newPage()
    tab.setDefaultTimeout(5000)
    await tab.goto(new URL(path, app.url!).href)
    await tab.waitForSelector('html[data-bridge-started]', {
      state: 'attached',
    })
    await tab.evaluate(() => ((window as any).first = true))
    return tab
  }

  const sameDocument = (tab: Page) =>
    tab.evaluate(() => (window as any).first === true)

  const styleOf = (tab: Page, selector: string, property: string) =>
    tab.evaluate(
      ([selector, property]) =>
        getComputedStyle(document.querySelector(selector!)!).getPropertyValue(
          property!,
        ),
      [selector, property],
    )

  describe(`bridge in ${name}: what a page brings`, () => {
    test('a stylesheet a whole page links relatively loads from that page, not the one left', async () => {
      const tab = await open('/dir1/a')
      await tab.click('#to-b')
      await tab.waitForSelector('#probe')
      expect(await styleOf(tab, '#probe', 'margin-left')).toBe('9px')
      expect(await sameDocument(tab)).toBe(true)
      await tab.close()
    }, 30_000)

    test("an app's <style media> keeps its condition: a print rule doesn't reach the screen", async () => {
      const tab = await open('/media/a')
      await tab.click('#to-b')
      await tab.waitForSelector('#shown', { state: 'attached' })
      expect(await styleOf(tab, '#shown', 'display')).not.toBe('none')
      await tab.close()
    }, 30_000)

    test("a mount's withRules sheet that a segment's markup also uses stays when the mount ends", async () => {
      const tab = await open('/rules/1')
      await tab.waitForFunction(() => 'mountRules' in window)
      await tab.evaluate(
        (rule) => (window as any).mountRules('#host', rule),
        RULE,
      )
      await tab.click('#next')
      await tab.waitForSelector('#ruled')
      await tab.evaluate(() => (window as any).stopMount())
      expect(await styleOf(tab, '#ruled', 'color')).toBe('rgb(0, 128, 0)')
      await tab.close()
    }, 30_000)

    test('a persisted component keeps its withRules sheet the server wrote as <style>, across a whole-page swap whose page lists none', async () => {
      const tab = await open('/served-rules/1')
      await tab.waitForFunction(() => 'mountRules' in window)
      await tab.evaluate(
        (rule) => (window as any).mountRules('#keeper', rule),
        RULE,
      )
      await tab.click('#next')
      await tab.waitForFunction(
        () => document.getElementById('n')?.textContent === '2',
      )
      expect(await styleOf(tab, '#keeper .ruled', 'color')).toBe(
        'rgb(0, 128, 0)',
      )
      await tab.close()
    }, 30_000)

    test("an app's <style media> with an @import is loaded whole too: an adopted sheet can't load it", async () => {
      const tab = await open('/media/a')
      await tab.evaluate(() =>
        document.getElementById('to-b')!.setAttribute('href', '/media/c'),
      )
      await tab.click('#to-b')
      await tab.waitForSelector('#shown', { state: 'attached' })
      expect(await sameDocument(tab)).toBe(false)
      await tab.close()
    }, 30_000)

    test("an app's <style> with an @import that the next page shares too stays as it is: the swap is bridge's", async () => {
      const tab = await open('/imports/1')
      await tab.click('#next')
      await tab.waitForFunction(
        () => document.getElementById('n')?.textContent === '2',
      )
      expect(await sameDocument(tab)).toBe(true)
      await tab.close()
    }, 30_000)

    test('a relative <base> is read against the page that brings it, as the browser reads it', async () => {
      const tab = await open('/dir4/from')
      await tab.click('#to-based')
      await tab.waitForSelector('#probe')
      expect(await tab.evaluate(() => document.baseURI)).toBe(
        new URL('/dir3/sub/', app.url!).href,
      )
      expect(await sameDocument(tab)).toBe(true)
      await tab.close()
    }, 30_000)

    test('a persisted component keeps its withRules sheet across a whole-page swap whose page lists none', async () => {
      const tab = await open('/keep/1')
      await tab.waitForFunction(() => 'mountRules' in window)
      await tab.evaluate(
        (rule) => (window as any).mountRules('#keeper', rule),
        RULE,
      )
      await tab.click('#next')
      await tab.waitForFunction(
        () => document.getElementById('n')?.textContent === '2',
      )
      expect(await styleOf(tab, '#keeper .ruled', 'color')).toBe(
        'rgb(0, 128, 0)',
      )
      await tab.close()
    }, 30_000)

    test('the eager segment of a page that arrived whole loads at once', async () => {
      const tab = await open('/eager/1')
      await tab.click('#next')
      await tab.waitForFunction(
        () =>
          document.querySelector('[data-bridge-segment="side"]')
            ?.textContent === 'side loaded',
        undefined,
        { timeout: 3000 },
      )
      await tab.close()
    }, 30_000)

    test('a segment that arrives marked as a scroll marker itself moves the address', async () => {
      const tab = await open('/hex/1')
      await tab.click('#next')
      await tab.waitForFunction(
        () => location.pathname === '/hex/marked',
        undefined,
        {
          timeout: 3000,
        },
      )
      await tab.close()
    }, 30_000)

    test('a segment request answers with the page title, set before the entry is recorded; none leaves it', async () => {
      const tab = await open('/titled/1')
      await tab.click('#next')
      await tab.waitForFunction(
        () => document.getElementById('n')?.textContent === 'room 2',
      )
      expect(await tab.title()).toBe('Room 2')
      await tab.click('#untitled')
      await tab.waitForFunction(() =>
        document.body.textContent!.includes('no title here'),
      )
      expect(await tab.title()).toBe('Room 2')
      await tab.close()
    }, 30_000)
  })

  describe(`bridge in ${name}: persisted elements`, () => {
    test('a persisted iframe moves with its state: no reload, by segment or whole page', async () => {
      const tab = await open('/persist/1')
      const moves = await tab.evaluate(() => 'moveBefore' in Element.prototype)
      if (!moves) {
        // this engine has no moveBefore: a persisted element is put back by removing and inserting it, which reloads an iframe
        console.warn(`${name}: no moveBefore, a persisted iframe reloads`)
        return void (await tab.close())
      }
      await tab.waitForFunction(
        () =>
          (document.getElementById('player') as HTMLIFrameElement)
            .contentDocument?.readyState === 'complete',
      )
      expect(times('/frame')).toBe(1)
      await tab.evaluate(
        () => ((window as any).player = document.getElementById('player')),
      )
      await tab.click('#segment')
      await tab.waitForFunction(
        () => document.getElementById('n')?.textContent === '2',
      )
      await tab.click('#whole')
      await tab.waitForFunction(
        () => document.getElementById('n')?.textContent === '3',
      )
      await Bun.sleep(200)
      expect(times('/frame')).toBe(1)
      expect(
        await tab.evaluate(
          () => document.getElementById('player') === (window as any).player,
        ),
      ).toBe(true)
      await tab.close()
    }, 30_000)
  })

  describe(`bridge in ${name}: this site only`, () => {
    test('a segment whose data-bridge-src is another site asks it nothing', async () => {
      const tab = await open('/lazy-out')
      await Bun.sleep(500)
      expect(times('other /f')).toBe(0)
      expect(await tab.textContent('[data-bridge-segment="c1"]')).toBe(
        'placeholder',
      )
      await tab.close()
    }, 30_000)

    test("a redirect to another site never brings its HTML in: a link goes the browser's way, a form fails", async () => {
      const tab = await open('/redirects')
      await tab.evaluate(() => {
        const w = window as any
        w.failed = 0
        document.addEventListener('bridge:fail', () => w.failed++)
      })
      await tab.click('#away-post')
      await tab.waitForFunction(() => (window as any).failed > 0, undefined, {
        timeout: 5000,
      })
      expect(await tab.textContent('#here')).toBe('here')
      expect(await sameDocument(tab)).toBe(true)
      await tab.click('#away')
      await tab.waitForURL(`${other.url!.origin}/p`, { timeout: 5000 })
      await tab.close()
    }, 30_000)
  })

  describe(`bridge in ${name}: navigations`, () => {
    test("a return that didn't arrive leaves what the page shows as it is: going forward again asks nothing", async () => {
      const tab = await open('/trip/1')
      await tab.click('#next')
      await tab.waitForFunction(
        () => document.getElementById('n')?.textContent === 'trip 2',
      )
      await tab.evaluate(() => {
        const w = window as any
        w.failed = 0
        document.addEventListener('bridge:fail', (event) => {
          event.preventDefault()
          w.failed++
        })
      })
      await tab.route('**/trip/1?**', (route) => route.abort())
      await tab.goBack()
      await tab.waitForFunction(() => (window as any).failed > 0)
      await tab.unroute('**/trip/1?**')
      asked.clear()
      await tab.goForward()
      await Bun.sleep(500)
      expect(times('/trip/2')).toBe(0)
      expect(await tab.textContent('#n')).toBe('trip 2')
      await tab.close()
    }, 30_000)

    test('a kept page that fails to go back in tells the page, and the scroll is written again afterwards', async () => {
      const tab = await open('/whole/1')
      await tab.click('#next')
      await tab.waitForFunction(
        () => document.getElementById('n')?.textContent === 'whole 2',
      )
      await tab.evaluate(() => {
        const w = window as any
        w.failed = 0
        document.addEventListener('bridge:fail', (event) => {
          event.preventDefault()
          w.failed++
        })
        const make = DOMImplementation.prototype.createHTMLDocument
        DOMImplementation.prototype.createHTMLDocument = function () {
          DOMImplementation.prototype.createHTMLDocument = make
          throw new Error('a swap that breaks')
        }
      })
      await tab.goBack()
      await tab.waitForFunction(() => (window as any).failed > 0, undefined, {
        timeout: 5000,
      })
      await tab.evaluate(() => scrollTo(0, 500))
      await tab.waitForFunction(
        () => history.state?.bridge?.scrollY === 500,
        undefined,
        {
          timeout: 3000,
        },
      )
      await tab.close()
    }, 30_000)

    test("an entry with bridge's key but not its shape is the browser's own: adopted", async () => {
      const tab = await open('/trip/1')
      await tab.evaluate(async () => {
        history.pushState({ bridge: { url: 7 } }, '', '#junk')
        const back = new Promise((done) =>
          addEventListener('popstate', done, { once: true }),
        )
        history.back()
        await back
        const forward = new Promise((done) =>
          addEventListener('popstate', done, { once: true }),
        )
        history.forward()
        await forward
      })
      await tab.waitForFunction(
        () => Array.isArray(history.state?.bridge?.targets),
        undefined,
        {
          timeout: 3000,
        },
      )
      await tab.close()
    }, 30_000)

    test('a segment inside one on its way cancels it: the slower outer answer never covers the newer inner one', async () => {
      const tab = await open('/nest')
      await tab.click('#slow-panel')
      await tab.click('#fast-detail')
      await tab.waitForFunction(() =>
        document
          .querySelector('[data-bridge-segment="detail"]')
          ?.textContent?.includes('detail new'),
      )
      await Bun.sleep(700)
      const panel = await tab.textContent('[data-bridge-segment="panel"]')
      expect(panel).toContain('panel 1')
      expect(panel).toContain('detail new')
      await tab.close()
    }, 30_000)

    test('a visit that joined a prefetch on its way stops waiting when its signal aborts', async () => {
      const tab = await open('/trip/1')
      const result = await tab.evaluate(async () => {
        const { prefetch, visit } = await import('/_nexo/bridge.js' as string)
        void prefetch('/slow', { target: 'main' })
        const controller = new AbortController()
        const start = performance.now()
        const visiting = visit('/slow', {
          target: 'main',
          signal: controller.signal,
        }).then(
          () => 'swapped',
          () => 'rejected',
        )
        setTimeout(() => controller.abort(), 50)
        return { outcome: await visiting, ms: performance.now() - start }
      })
      expect(result.outcome).toBe('rejected')
      expect(result.ms).toBeLessThan(1000)
      await tab.close()
    }, 30_000)

    test('prefetch with a wrong option rejects its promise instead of throwing', async () => {
      const tab = await open('/trip/1')
      const how = await tab.evaluate(async () => {
        const { prefetch } = await import('/_nexo/bridge.js' as string)
        try {
          return await prefetch('/trip/2', { target: '_none' }).then(
            () => 'resolved',
            () => 'rejected',
          )
        } catch {
          return 'thrown'
        }
      })
      expect(how).toBe('rejected')
      await tab.close()
    }, 30_000)
  })

  describe(`bridge in ${name}: forms`, () => {
    test('a swap that breaks after the answer came never sends the form again', async () => {
      const tab = await open('/once')
      await tab.evaluate(() => {
        const w = window as any
        w.failStatus = null
        document.addEventListener('bridge:fail', (event) => {
          event.preventDefault()
          w.failStatus = (event as CustomEvent).detail.status ?? 'none'
        })
        document.addEventListener(
          'bridge:leave',
          () => {
            const replaceWith = Element.prototype.replaceWith
            const before = Element.prototype.before
            const broken = function (): never {
              Element.prototype.replaceWith = replaceWith
              Element.prototype.before = before
              throw new Error('a swap that breaks')
            }
            Element.prototype.replaceWith = broken
            Element.prototype.before = broken
          },
          { once: true },
        )
      })
      await tab.click('#send')
      await tab.waitForFunction(
        () => (window as any).failStatus !== null,
        undefined,
        { timeout: 5000 },
      )
      await Bun.sleep(300)
      expect(times('POST /once')).toBe(1)
      expect(await tab.evaluate(() => (window as any).failStatus)).toBe(200)
      await tab.close()
    }, 30_000)

    test("a relative action goes where the page's <base> says", async () => {
      const tab = await open('/based')
      await tab.click('#buy')
      await tab.waitForFunction(() =>
        document.body.textContent!.includes('bought'),
      )
      expect(await tab.textContent('[data-bridge-segment="main"]')).toBe(
        'bought in the shop',
      )
      await tab.close()
    }, 30_000)

    test("a button's empty formmethod is GET, not the form's method", async () => {
      const tab = await open('/method')
      await tab.click('#go')
      await tab.waitForFunction(() =>
        document.body.textContent!.includes('said'),
      )
      expect(await tab.textContent('[data-bridge-segment="main"]')).toBe(
        'said GET',
      )
      await tab.close()
    }, 30_000)
  })

  describe(`bridge in ${name}: brought ahead`, () => {
    test('a page fresh in the cache while its prefetch is on its way, asked for and aborted at once, leaves no rejection unhandled', async () => {
      const tab = await open('/rules/1')
      await tab.waitForFunction(() => 'cachedWhilePrefetching' in window)
      expect(
        await tab.evaluate(() => (window as any).cachedWhilePrefetching()),
      ).toBe(0)
      await tab.close()
    }, 30_000)

    test("a link brought before anyone points at it asks at low priority; a hover's prefetch and a click don't", async () => {
      const tab = await browser.newPage()
      tab.setDefaultTimeout(5000)
      await tab.addInitScript(() => {
        const w = window as any
        w.priorities = {}
        const fetch = window.fetch
        w.fetch = (input: string, init?: RequestInit) => {
          w.priorities[new URL(input).pathname] = init?.priority ?? 'auto'
          return fetch(input, init)
        }
      })
      await tab.goto(new URL('/ahead', app.url!).href)
      await tab.waitForSelector('html[data-bridge-started]', {
        state: 'attached',
      })
      await tab.waitForFunction(
        () => '/ahead-eager' in (window as any).priorities,
      )
      await tab.hover('#hover')
      await tab.waitForFunction(
        () => '/ahead-hovered' in (window as any).priorities,
      )
      await tab.click('#click')
      await tab.waitForFunction(() =>
        document.body.textContent!.includes('clicked'),
      )
      const priorities = await tab.evaluate(() => (window as any).priorities)
      expect(priorities['/ahead-eager']).toBe('low')
      expect(priorities['/ahead-hovered']).not.toBe('low')
      expect(priorities['/ahead-clicked']).not.toBe('low')
      await tab.close()
    }, 30_000)

    test("eager on a link left to the browser is the browser's immediate prefetch", async () => {
      const tab = await open('/ahead')
      const rules = await tab.evaluate(() =>
        JSON.parse(
          document.querySelector('script[data-bridge-rules]')?.textContent ??
            '{}',
        ),
      )
      const rule = rules.prefetch?.find((r: { urls: string[] }) =>
        r.urls.some((u) => u.endsWith('/ahead-plain')),
      )
      expect(rule?.eagerness).toBe('immediate')
      await tab.close()
    }, 30_000)
  })
}
