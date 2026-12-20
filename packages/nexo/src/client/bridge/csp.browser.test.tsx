/**
 * bridge under a strict Content Security Policy, in Chromium, Firefox and
 * WebKit through Playwright: two pages with different component and
 * page-wide styles, and inline `<style>` of the app's own (one of each
 * page's, one on both), served live (each answer with its own nonce) and
 * built (each page's policy in a `<meta>`, with hashes). Whatever bridge
 * brings — a whole page, a segment, a page kept for the back button — its
 * styles apply, no policy is broken, and the document is never reloaded.
 */
import { afterAll, describe, expect, test } from 'bun:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  chromium,
  firefox,
  webkit,
  type BrowserType,
  type Page,
} from 'playwright'
import { bridge } from '../../server/bridge'
import { keep } from '../../server/keep'
import { build } from '../../server/windmill'
import { boat, type Context } from '../../shared/boat'
import { segmentsOf } from '../../shared/bridge/segment-url'
import { Component, css, render, Segment } from '../../shared/omino'

const aSheet = { name: 'a-sheet', css: '.a-sheet { margin-left: 11px }' }
const bSheet = { name: 'b-sheet', css: '.b-sheet { margin-left: 22px }' }

/** On both pages; its probes show whether each page-wide sheet is in the document now. */
class Frame extends Component {
  static styles = [
    css`
      :scope {
        border-top: 7px solid rgb(7, 7, 7);
      }
    `,
  ]
  template() {
    return (
      <header id="frame">
        <i id="probe-a" class="a-sheet" />
        <i id="probe-b" class="b-sheet" />
        <i id="probe-a-own" class="a-own" />
        <i id="probe-b-own" class="b-own" />
        <i id="probe-both-own" class="both-own" />
        {this.props.children}
      </header>
    )
  }
}

class Alpha extends Component {
  static styles = [
    aSheet,
    css`
      :scope {
        color: rgb(1, 2, 3);
      }
    `,
  ]
  template() {
    return <section id="alpha">alpha</section>
  }
}

class Beta extends Component {
  static styles = [
    bSheet,
    css`
      :scope {
        color: rgb(4, 5, 6);
      }
    `,
  ]
  template() {
    return <section id="beta">beta</section>
  }
}

function pageOf(which: 'a' | 'b', ctx: Context) {
  const other = which === 'a' ? '/b' : '/a'
  return render(
    <html>
      <head>
        <meta charset="utf-8" />
        <title>{which}</title>
        <style nonce={ctx.nonce}>
          {which === 'a'
            ? '.a-own { padding-left: 3px }'
            : '.b-own { padding-left: 5px }'}
        </style>
        <style nonce={ctx.nonce}>{'.both-own { padding-top: 4px }'}</style>
        <script
          type="module"
          src={ctx.asset('/_nexo/bridge.js')}
          nonce={ctx.nonce}
          data-bridge-track
        />
      </head>
      <body>
        <Frame>
          <a id="top-link" href={other} data-bridge-target="_top">
            whole page to {other}
          </a>
        </Frame>
        <Segment name="main">
          {which === 'a' ? <Alpha /> : <Beta />}
          <a id="segment-link" href={other}>
            segment to {other}
          </a>
        </Segment>
      </body>
    </html>,
    { only: segmentsOf(ctx.url), nonce: ctx.nonce },
  )
}

function app() {
  const router = boat()
    .get('/a', { page: (ctx) => pageOf('a', ctx), prerender: true })
    .get('/b', { page: (ctx) => pageOf('b', ctx), prerender: true })
  return keep({
    router,
    securityHeaders: {
      csp: {
        'default-src': ["'self'"],
        'script-src': ["'self'", 'nonce', "'inline-speculation-rules'"],
        'style-src': ["'self'", 'nonce'],
      },
    },
  }).use(bridge())
}

const folder = await mkdtemp(join(tmpdir(), 'bridge-csp-'))
await writeFile(join(folder, 'main.ts'), 'export {}\n')
const log = console.log
console.log = () => {} // the build's summary line
await build({
  server: app(),
  entry: join(folder, 'main.ts'),
  out: join(folder, 'dist'),
})
console.log = log
const live = await app().listen(0)
const built = await app().listen(0, { built: join(folder, 'dist') })
const servers = { live, built }

afterAll(async () => {
  await live.stop()
  await built.stop()
  await rm(folder, { recursive: true })
})

/**
 * Every policy violation the page reports, from before its first script:
 * against an element of this document (something blocked here), or
 * against the document alone. Chromium reports the second kind for the
 * inline styles of a page it parses with DOMParser, which bridge does with
 * every response: that document is never shown, nothing of it applies
 * (Chromium bug 40731171, fixed upstream by skipping the check there;
 * Firefox and WebKit report nothing).
 */
const LISTEN = `
  window.violations = []
  window.parsedOnly = 0
  document.addEventListener('securitypolicyviolation', (event) => {
    if (event.target instanceof Element)
      window.violations.push(event.effectiveDirective + ' ' + event.target.outerHTML.slice(0, 80))
    else window.parsedOnly++
  }, true)
`

/** What the visitor sees now: which page, its styles applied or not, and whether the document is still the first one. */
function seen(page: Page) {
  return page.evaluate(() => {
    const style = (id: string, property: string) => {
      const element = document.getElementById(id)
      return element
        ? getComputedStyle(element).getPropertyValue(property)
        : null
    }
    const w = window as unknown as {
      first?: boolean
      violations: string[]
      parsedOnly: number
    }
    return {
      path: location.pathname,
      sameDocument: w.first === true,
      frame: style('frame', 'border-top-width'),
      alpha: style('alpha', 'color'),
      beta: style('beta', 'color'),
      aSheet: style('probe-a', 'margin-left'),
      bSheet: style('probe-b', 'margin-left'),
      aOwn: style('probe-a-own', 'padding-left'),
      bOwn: style('probe-b-own', 'padding-left'),
      bothOwn: style('probe-both-own', 'padding-top'),
      violations: w.violations,
      parsedOnly: w.parsedOnly,
      policy:
        document
          .querySelector('meta[http-equiv="Content-Security-Policy" i]')
          ?.getAttribute('content') ?? null,
    }
  })
}

const onA = {
  frame: '7px',
  alpha: 'rgb(1, 2, 3)',
  beta: null,
  aSheet: '11px',
  bSheet: '0px',
  aOwn: '3px',
  bOwn: '0px',
  bothOwn: '4px',
  violations: [],
  sameDocument: true,
}
const onB = {
  frame: '7px',
  alpha: null,
  beta: 'rgb(4, 5, 6)',
  aSheet: '0px',
  bSheet: '22px',
  aOwn: '0px',
  bOwn: '5px',
  bothOwn: '4px',
  violations: [],
  sameDocument: true,
}

const engines: [string, BrowserType][] = [
  ['chromium', chromium],
  ['firefox', firefox],
  ['webkit', webkit],
]

for (const [name, engine] of engines) {
  /** Chromium's reports about the parsed response, not a style of the page (see LISTEN). */
  const parsed = name === 'chromium' ? {} : { parsedOnly: 0 }
  // Launched outside any hook or test: when a test times out, bun kills every process they started.
  const browser = await engine.launch()
  afterAll(() => browser.close())

  for (const [kind, server] of Object.entries(servers)) {
    describe(`bridge under a strict policy in ${name}, ${kind}`, () => {
      const open = async () => {
        const page = await browser.newPage()
        await page.addInitScript(LISTEN)
        await page.goto(new URL('/a', server.url!).href)
        await page.waitForSelector('html[data-bridge-started]')
        await page.evaluate(() => ((window as any).first = true))
        return page
      }
      const arrive = (page: Page, id: string) =>
        page.waitForSelector(`#${id}`, { timeout: 5000 })

      test("whole pages A → B → A, then back to B: each page styled, its own inline styles too, the other page's page-wide sheet and inline style gone, nothing blocked, no reload", async () => {
        const page = await open()
        const first = await seen(page)
        expect(first).toMatchObject({ path: '/a', ...onA, ...parsed })
        // a built page's policy is its <meta>: the first page's stays, and none is added (each would narrow the policy for good)
        expect(first.policy === null).toBe(kind === 'live')
        const policy = { policy: first.policy }

        await page.click('#top-link')
        await arrive(page, 'beta')
        expect(await seen(page)).toMatchObject({
          path: '/b',
          ...onB,
          ...parsed,
          ...policy,
        })

        await page.click('#top-link')
        await arrive(page, 'alpha')
        expect(await seen(page)).toMatchObject({
          path: '/a',
          ...onA,
          ...parsed,
          ...policy,
        })

        await page.goBack()
        await arrive(page, 'beta')
        expect(await seen(page)).toMatchObject({
          path: '/b',
          ...onB,
          ...parsed,
          ...policy,
        })
        await page.close()
      }, 30_000)

      test('a segment from B, then from A: its styles come with it, nothing blocked, no reload', async () => {
        const page = await open()
        await page.click('#segment-link')
        await arrive(page, 'beta')
        expect(await seen(page)).toMatchObject({
          beta: 'rgb(4, 5, 6)',
          bSheet: '22px',
          frame: '7px',
          violations: [],
          sameDocument: true,
          ...parsed,
        })

        await page.click('#segment-link')
        await arrive(page, 'alpha')
        expect(await seen(page)).toMatchObject({
          alpha: 'rgb(1, 2, 3)',
          aSheet: '11px',
          violations: [],
          sameDocument: true,
          ...parsed,
        })
        await page.close()
      }, 30_000)
    })
  }
}
