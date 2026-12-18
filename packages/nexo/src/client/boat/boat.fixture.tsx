/**
 * The scenarios of boat.browser.test.ts, bundled and run inside each
 * browser on a real HTTP page (pushState and the Navigation API need one).
 */
import * as connector from '../../shared/connector/index'
import { flush } from '../../shared/connector/index'
import { Component, type Child } from '../../shared/omino/index'
import { mount } from '../omino/index'
import {
  boat,
  hashUrl,
  historyUrl,
  memoryUrl,
  navigationUrl,
  notFound,
  routes,
  type UrlSource,
} from './index'

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
const settle = async () => {
  for (let i = 0; i < 5; i++) {
    flush()
    await wait(5)
  }
}

class Shell extends Component<{ busy: { get(): boolean } }> {
  template(): Child {
    return (
      <main aria-busy={() => String(this.props.busy.get())}>
        {this.props.children}
      </main>
    )
  }
}

function table(log: string[], delays: Record<string, number> = {}) {
  return routes()
    .get('/', { page: () => <h1>shelf</h1> })
    .get('/book/new', { page: () => <h1>new book</h1> })
    .get('/book/:id', {
      load: async ({ params, signal }) => {
        log.push(`load ${params.id}`)
        let done = false
        signal.addEventListener(
          'abort',
          () => done || log.push(`aborted ${params.id}`),
        )
        await wait(delays[params.id] ?? 20)
        done = true
        return params.id === '404' ? notFound() : { title: `book ${params.id}` }
      },
      page: (book: { title: string }, { params }) => (
        <h1 data-id={params.id}>{book.title}</h1>
      ),
    })
    .get('/links', {
      page: () => (
        <nav>
          <a id="to-book" href="/book/3">
            book
          </a>
          <a id="to-server" href="/elsewhere">
            server
          </a>
          <a id="to-new" href="/book/3" target="_blank">
            new window
          </a>
        </nav>
      ),
    }).match
}

function start(source: UrlSource, log: string[] = [], lost = true) {
  const controller = new AbortController()
  const router = boat({
    routes: { match: table(log) },
    source,
    reactivity: connector,
    signal: controller.signal,
  })
  if (lost) router.notFound(() => <h1>lost</h1>)
  const host = document.createElement('div')
  document.body.replaceChildren(host)
  mount(<Shell busy={router.data.isLoading}>{router.page}</Shell>, host, {
    signal: controller.signal,
    reactivity: connector,
  })
  const heading = () => host.querySelector('h1')?.textContent ?? null
  return { router, host, heading, controller }
}

export async function memoryRoutes() {
  const log: string[] = []
  const source = memoryUrl('/')
  const { router, heading, host, controller } = start(source, log)
  await settle()
  const first = heading()
  router.visit('/book/2')
  flush()
  await wait(5)
  const busy = host.querySelector('main')!.getAttribute('aria-busy')
  const during = { heading: heading(), busy }
  await wait(40)
  await settle()
  const loaded = heading()
  source.back()
  await settle()
  const back = heading()
  controller.abort()
  return { first, during, loaded, back, log }
}

export async function latestWins() {
  const log: string[] = []
  const controller = new AbortController()
  const match = table(log, { '1': 100 })
  const router = boat({
    routes: { match },
    source: memoryUrl('/'),
    reactivity: connector,
    signal: controller.signal,
  })
  router.visit('/book/1')
  await settle()
  router.visit('/book/2')
  await wait(60)
  await settle()
  const status = router.data.status.get()
  const title = (router.data.value.get() as { title: string } | undefined)
    ?.title
  controller.abort()
  return { status, title, log }
}

export async function notFoundCases() {
  const { router, heading, controller } = start(memoryUrl('/'))
  router.visit('/book/404')
  await wait(40)
  await settle()
  const fromLoad = heading()
  router.visit('/nowhere')
  await settle()
  const unmatched = heading()
  controller.abort()
  return { fromLoad, unmatched, claimsWithout: claimsWithout() }
}

function claimsWithout(): boolean {
  const other = new AbortController()
  const source = memoryUrl('/')
  const router = boat({
    routes: { match: table([]) },
    source,
    reactivity: connector,
    signal: other.signal,
  })
  const claims = router.claims(new URL('/nowhere', location.href))
  other.abort()
  return claims
}

export function specificity() {
  const match = table([])
  const url = (p: string) => new URL(p, location.origin)
  return {
    static: !('id' in match(url('/book/new'))!.params),
    param: match(url('/book/7'))!.params,
    none: match(url('/shelf/1')),
  }
}

/** Where bridge would listen: the bubble phase of document. */
function bubbleLog() {
  const seen: string[] = []
  const listen = (e: MouseEvent) => {
    const link = (e.target as Element).closest('a')
    seen.push(`${link?.id}:${e.defaultPrevented}`)
    e.preventDefault() // the test stays on this page
  }
  document.addEventListener('click', listen)
  return { seen, stop: () => document.removeEventListener('click', listen) }
}

function sourceFor(kind: 'navigation' | 'history' | 'hash'): UrlSource {
  if (kind === 'navigation') return navigationUrl()
  return kind === 'history' ? historyUrl() : hashUrl()
}

export async function clickChain(kind: 'navigation' | 'history' | 'hash') {
  history.replaceState(null, '', kind === 'hash' ? '/#/links' : '/links')
  const { heading, host, controller } = start(sourceFor(kind), [], false)
  await settle()
  const bubble = bubbleLog()
  for (const id of ['to-server', 'to-new', 'to-book'])
    (host.querySelector(`#${id}`) as HTMLElement).click()
  await wait(60)
  await settle()
  bubble.stop()
  const after = {
    seen: bubble.seen,
    heading: heading(),
    path: location.pathname,
    hash: location.hash,
  }
  history.back()
  await wait(80)
  await settle()
  const back = heading()
  controller.abort()
  return { ...after, back }
}

/** A load that throws shows the route's `failed` page, else the router's, with a working retry. */
export async function failing() {
  let attempts = 0
  const match = routes()
    .get('/', { page: () => <h1>shelf</h1> })
    .get('/flaky', {
      load: async () => {
        if (++attempts < 2) throw new Error('boom')
        return { ok: true }
      },
      page: () => <h1>flaky ok</h1>,
      failed: ({ error, retry }) => (
        <section>
          <h1>route failed: {(error as Error).message}</h1>
          <button id="retry" onclick={retry}>
            retry
          </button>
        </section>
      ),
    })
    .get('/broken', {
      load: () => Promise.reject(new Error('down')),
      page: () => <h1>never</h1>,
    })
    .get('/silent', {
      load: () => Promise.reject(new Error('quiet')),
      page: () => <h1>never</h1>,
    }).match
  const controller = new AbortController()
  const source = memoryUrl('/')
  const onError = (e: PromiseRejectionEvent | ErrorEvent) => e.preventDefault()
  window.addEventListener('unhandledrejection', onError)
  const router = boat({
    routes: { match },
    source,
    reactivity: connector,
    signal: controller.signal,
  })
  const host = document.createElement('div')
  document.body.replaceChildren(host)
  mount(<main>{router.page}</main>, host, {
    signal: controller.signal,
    reactivity: connector,
  })
  const heading = () => host.querySelector('h1')?.textContent ?? null
  await settle()
  router.visit('/flaky')
  await wait(30)
  await settle()
  const routeOwn = heading()
  ;(host.querySelector('#retry') as HTMLButtonElement).click()
  await wait(30)
  await settle()
  const afterRetry = heading()
  router.visit('/silent')
  await wait(30)
  await settle()
  const withoutHook = heading()
  router.failed(({ error }) => (
    <h1>router failed: {(error as Error).message}</h1>
  ))
  router.visit('/broken')
  await wait(30)
  await settle()
  const routerLevel = heading()
  window.removeEventListener('unhandledrejection', onError)
  controller.abort()
  return { routeOwn, afterRetry, withoutHook, routerLevel }
}

/** Review: a hash that points at another host is no route; the route's own #fragment survives. */
export async function hashSafety() {
  history.replaceState(null, '', '/#//evil.com/x')
  const source = hashUrl()
  const foreign = source.current()
  history.replaceState(null, '', '/#/book/3?p=2#reviews')
  const fragment = source.current()
  source.go(new URL('/book/4#notes', location.origin))
  const written = location.hash
  history.replaceState(null, '', '/')
  return {
    foreignHost: foreign.host,
    foreignPath: foreign.pathname,
    fragment: `${fragment.pathname}${fragment.search}${fragment.hash}`,
    written,
  }
}

/** Review: a link inside an inline SVG is not the router's (its href is an SVGAnimatedString). */
export async function svgLink() {
  history.replaceState(null, '', '/links')
  const { host, controller } = start(historyUrl(), [], false)
  await settle()
  host.insertAdjacentHTML(
    'beforeend',
    '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><a id="svg-link" href="#x"><rect width="20" height="20"/></a></svg>',
  )
  const errors: string[] = []
  const onError = (e: ErrorEvent) => (
    errors.push(e.message),
    e.preventDefault()
  )
  window.addEventListener('error', onError)
  const bubble = bubbleLog()
  ;(host.querySelector('#svg-link') as SVGAElement).dispatchEvent(
    new MouseEvent('click', { bubbles: true, cancelable: true }),
  )
  bubble.stop()
  window.removeEventListener('error', onError)
  controller.abort()
  return { errors, seen: bubble.seen }
}

/** Review: a `#hash` that isn't valid percent-encoding still scrolls (to the top) instead of throwing. */
export async function oddHash() {
  history.replaceState(null, '', '/')
  const { router, controller } = start(historyUrl(), [], false)
  await settle()
  const errors: string[] = []
  const onError = (e: ErrorEvent) => (
    errors.push(e.message),
    e.preventDefault()
  )
  window.addEventListener('error', onError)
  router.visit('/book/2#100%')
  await wait(60)
  await settle()
  await new Promise((done) =>
    requestAnimationFrame(() => requestAnimationFrame(done)),
  )
  window.removeEventListener('error', onError)
  const path = location.pathname
  controller.abort()
  history.replaceState(null, '', '/')
  return { errors, path }
}

/** Round 4: `load` and `failed` keep their receiver; a failure page never outlives its route. */
export async function receiversAndRecovery() {
  class Books {
    readonly titles: Record<string, string> = { '1': 'Dune' }
    async load({ params }: { params: { id: string } }) {
      if (!(params.id in this.titles)) throw new Error('missing')
      return { title: this.titles[params.id] }
    }
    page(book: { title: string }) {
      return <h1>{book.title}</h1>
    }
    failed({ error }: { error: unknown }) {
      return (
        <h1>
          {this.titles['1']} not {(error as Error).message}
        </h1>
      )
    }
  }
  const match = routes()
    .get('/', { page: () => <h1>shelf</h1> })
    .get('/book/:id', new Books()).match
  const controller = new AbortController()
  const source = memoryUrl('/')
  const router = boat({
    routes: { match },
    source,
    reactivity: connector,
    signal: controller.signal,
  })
  const host = document.createElement('div')
  document.body.replaceChildren(host)
  mount(<main>{router.page}</main>, host, {
    signal: controller.signal,
    reactivity: connector,
  })
  const heading = () => host.querySelector('h1')?.textContent ?? null
  const onError = (e: PromiseRejectionEvent) => e.preventDefault()
  window.addEventListener('unhandledrejection', onError)
  await settle()
  router.visit('/book/1')
  await wait(20)
  await settle()
  const loaded = heading()
  router.visit('/book/9')
  await wait(20)
  await settle()
  const failed = heading()
  router.visit('/')
  await wait(20)
  await settle()
  const recovered = heading()
  window.removeEventListener('unhandledrejection', onError)
  controller.abort()
  return { loaded, failed, recovered }
}

/** A source that remembers where the router sent the visitor away to, over a memory list. */
function leavingSource(start: string) {
  const memory = memoryUrl(start)
  const left: string[] = []
  const source: UrlSource = {
    current: () => memory.current(),
    entry: () => memory.entry(),
    go: (url, options) => memory.go(url, options),
    leave: (url, options) =>
      void left.push(`${options?.replace ? 'replace' : 'push'} ${url.href}`),
    listen: (listener, options) => memory.listen(listener, options),
  }
  return { source, left }
}

/** Batch 2: another site's URL is never the router's, even with a not-found page claiming every URL of this one. */
export async function otherSite() {
  const { source, left } = leavingSource('/')
  const { router, controller } = start(source)
  await settle()
  const claims = router.claims(new URL('https://other.example/book/3'))
  router.visit('https://other.example/book/3')
  await settle()
  controller.abort()
  return { claims, left }
}

/** Batch 2: a `load` that says notFound() with no not-found page leaves for the server, in place of the entry. */
export async function notFoundWithoutPage() {
  const { source, left } = leavingSource('/')
  const { router, heading, controller } = start(source, [], false)
  await settle()
  router.visit('/book/404')
  await wait(40)
  await settle()
  const shown = heading()
  controller.abort()
  return { left: left.map((l) => l.replace(/memory:\/\/app/, '')), shown }
}

/** Batch 2: with historyUrl, a `#hash` jump within the page and an entry the router doesn't own (bridge's) are not the router's. */
export async function historyJumps() {
  history.replaceState(null, '', '/book/3')
  const log: string[] = []
  const { heading, controller } = start(historyUrl(), log, false)
  await wait(40)
  await settle()
  location.hash = '#notes' // the browser's jump: popstate, and nothing to load
  await wait(40)
  await settle()
  const afterJump = [...log]
  history.pushState(null, '', '/elsewhere') // bridge's entry, a URL no route has
  history.back()
  await wait(60)
  history.forward()
  await wait(60)
  await settle()
  const afterForeign = heading()
  controller.abort()
  history.replaceState(null, '', '/')
  return { afterJump, afterForeign }
}

/** Waits for back or forward to land and the router to place the page (a frame after it settles). */
async function traversed(move: () => void) {
  move()
  await wait(80)
  await settle()
  await new Promise((done) =>
    requestAnimationFrame(() => requestAnimationFrame(done)),
  )
}

const tall = (name: string) => () => (
  <section style="height: 5000px">
    <h1>{name}</h1>
  </section>
)

/** Batch 2: /a at 100 → /b → /a at 700 → /c, then back to the first /a: 100, its own entry's place. */
export async function scrollPerEntry(
  kind: 'navigation' | 'history' | 'hash' | 'memory',
) {
  const first = kind === 'hash' ? '/#/a' : '/a'
  history.replaceState(null, '', first)
  const memory = memoryUrl('/a')
  const source = kind === 'memory' ? memory : sourceFor(kind)
  const controller = new AbortController()
  const router = boat({
    routes: routes()
      .get('/a', { page: tall('a') })
      .get('/b', { page: tall('b') })
      .get('/c', { page: tall('c') }),
    source,
    reactivity: connector,
    signal: controller.signal,
  })
  const host = document.createElement('div')
  document.body.replaceChildren(host)
  mount(<main>{router.page}</main>, host, {
    signal: controller.signal,
    reactivity: connector,
  })
  await settle()
  const back = () => (kind === 'memory' ? memory.back() : history.back())
  scrollTo(0, 100)
  for (const [to, then] of [
    ['/b', null],
    ['/a', 700],
    ['/c', null],
  ] as const) {
    await traversed(() => router.visit(to))
    if (then !== null) scrollTo(0, then)
  }
  for (let i = 0; i < 3; i++) await traversed(back)
  const at = { heading: host.querySelector('h1')?.textContent, scrollY }
  controller.abort()
  history.replaceState(null, '', '/')
  scrollTo(0, 0)
  return at
}

/** Batch 2: after a navigation the focus follows bridge's chain; back and forward leave it alone. */
export async function focusChain(kind: 'navigation' | 'history' | 'hash') {
  history.replaceState(null, '', kind === 'hash' ? '/#/' : '/')
  const controller = new AbortController()
  const router = boat({
    routes: routes()
      .get('/', {
        page: () => (
          <section>
            <h1>home</h1>
            <a id="inside" href="/plain">
              plain
            </a>
          </section>
        ),
      })
      .get('/plain', { page: () => <h1>plain</h1> })
      .get('/notes', { page: () => <h1 id="notes">notes</h1> })
      .get('/form', { page: () => <input id="auto" autofocus /> }),
    source: sourceFor(kind),
    reactivity: connector,
    signal: controller.signal,
  })
  const host = document.createElement('div')
  document.body.replaceChildren(host)
  mount(
    <main>
      <button id="shell">shell</button>
      {router.page}
    </main>,
    host,
    { signal: controller.signal, reactivity: connector },
  )
  await settle()
  const focused = () => {
    const active = document.activeElement
    if (active === document.body)
      return `body${document.body.getAttribute('tabindex') === '-1' ? ' (given)' : ''}`
    return active?.id ?? null
  }
  // the link left with the old page: the document's start takes the focus
  ;(host.querySelector('#inside') as HTMLElement).focus()
  await traversed(() => router.visit('/plain'))
  const lost = focused()
  // a #hash names where it goes
  await traversed(() => router.visit('/notes#notes'))
  const hash = focused()
  // a focus that stays (the shell's) is kept
  ;(host.querySelector('#shell') as HTMLElement).focus()
  await traversed(() => router.visit('/plain'))
  const kept = focused()
  // the new page's autofocus
  ;(document.activeElement as HTMLElement | null)?.blur()
  await traversed(() => router.visit('/form'))
  const autofocus = focused()
  // back and forward leave it alone, autofocus and all
  ;(host.querySelector('#shell') as HTMLElement).focus()
  await traversed(() => history.back())
  await traversed(() => history.forward())
  const traverse = focused()
  controller.abort()
  history.replaceState(null, '', '/')
  return { lost, hash, kept, autofocus, traverse }
}

/** Batch 2: `<base target="_blank">` sends a link without its own target to another window: the browser's. */
export async function baseTarget() {
  history.replaceState(null, '', '/links')
  const base = document.createElement('base')
  base.target = '_blank'
  document.head.append(base)
  const { host, controller } = start(historyUrl(), [], false)
  await settle()
  const bubble = bubbleLog()
  ;(host.querySelector('#to-book') as HTMLElement).click()
  bubble.stop()
  base.remove()
  controller.abort()
  history.replaceState(null, '', '/')
  return bubble.seen
}

/** A link clicked in a view whose URL lives in memory (an embedded view): the router takes it, the page stays. */
export async function memoryClick() {
  const { heading, host, controller } = start(memoryUrl('/links'), [], false)
  await settle()
  const bubble = bubbleLog()
  ;(host.querySelector('#to-book') as HTMLElement).click()
  await wait(60)
  await settle()
  bubble.stop()
  const shown = heading()
  controller.abort()
  return { seen: bubble.seen, heading: shown }
}

/** A tall router on /a, /b and /c over a source; /a has a `#reviews` far down. */
function tallRouter(source: UrlSource) {
  const controller = new AbortController()
  const router = boat({
    routes: routes()
      .get('/a', {
        page: () => (
          <section style="height: 5000px">
            <h1>a</h1>
            <p id="reviews" style="margin-top: 1200px">
              reviews
            </p>
          </section>
        ),
      })
      .get('/b', { page: tall('b') })
      .get('/c', { page: tall('c') }),
    source,
    reactivity: connector,
    signal: controller.signal,
  })
  const host = document.createElement('div')
  document.body.replaceChildren(host)
  mount(<main>{router.page}</main>, host, {
    signal: controller.signal,
    reactivity: connector,
  })
  const heading = () => host.querySelector('h1')?.textContent ?? null
  return { router, heading, controller }
}

/** /a, a jump to its `#reviews` (an entry of the browser's), down to 1500, a link to /b, then back: 1500, the jump's own entry's place. */
export async function scrollAfterHashJump(
  kind: 'navigation' | 'history' | 'hash',
) {
  history.replaceState(null, '', kind === 'hash' ? '/#/a' : '/a')
  const { router, heading, controller } = tallRouter(sourceFor(kind))
  await settle()
  location.hash = kind === 'hash' ? '#/a#reviews' : '#reviews'
  await wait(50)
  scrollTo({ top: 1500, behavior: 'instant' })
  await wait(50)
  await traversed(() => router.visit('/b'))
  await traversed(() => history.back())
  const at = { heading: heading(), scrollY }
  controller.abort()
  history.replaceState(null, '', '/')
  scrollTo(0, 0)
  return at
}

/** /a at 100, /a again (a second entry of one URL) at 700, then back: 100, the first entry's place. */
export async function scrollSameUrlBack(
  kind: 'navigation' | 'history' | 'hash',
) {
  history.replaceState(null, '', kind === 'hash' ? '/#/a' : '/a')
  const { router, heading, controller } = tallRouter(sourceFor(kind))
  await settle()
  scrollTo({ top: 100, behavior: 'instant' })
  await wait(50)
  await traversed(() => router.visit('/a'))
  scrollTo({ top: 700, behavior: 'instant' })
  await wait(50)
  await traversed(() => history.back())
  const at = { heading: heading(), scrollY }
  controller.abort()
  history.replaceState(null, '', '/')
  scrollTo(0, 0)
  return at
}

/** With `scroll-behavior: smooth` on the page, a new page is at the top and back is at its place on the frame after they land, as a native navigation. */
export async function scrollAtOnce() {
  history.replaceState(null, '', '/a')
  const smooth = document.createElement('style')
  smooth.textContent = 'html { scroll-behavior: smooth }'
  document.head.append(smooth)
  const { router, controller } = tallRouter(historyUrl())
  await settle()
  scrollTo({ top: 2000, behavior: 'instant' })
  await wait(50)
  const landed = async (move: () => void) => {
    move()
    await wait(60)
    await settle()
    await new Promise((done) =>
      requestAnimationFrame(() => requestAnimationFrame(done)),
    )
    return scrollY
  }
  const pushed = await landed(() => router.visit('/b'))
  const back = await landed(() => history.back())
  controller.abort()
  smooth.remove()
  history.replaceState(null, '', '/')
  scrollTo({ top: 0, behavior: 'instant' })
  return { pushed, back }
}

/** A source whose leave stays (a hash app behind `tauri:` or `file:`, no server): /, a load saying notFound() (the leave stays), down to 800, /b, then back twice to /: its own place (0), the 800 kept under the entry the visitor scrolled in. */
export async function scrollAfterLeaveStayed() {
  const memory = memoryUrl('/')
  const source: UrlSource = {
    current: () => memory.current(),
    entry: () => memory.entry(),
    go: (url, options) => memory.go(url, options),
    leave: () => {}, // nothing answers: the page stays
    listen: (listener, options) => memory.listen(listener, options),
  }
  const controller = new AbortController()
  const router = boat({
    routes: routes()
      .get('/', { page: tall('home') })
      .get('/b', { page: tall('b') })
      .get('/book/:id', { load: () => notFound(), page: tall('book') }),
    source,
    reactivity: connector,
    signal: controller.signal,
  })
  const host = document.createElement('div')
  document.body.replaceChildren(host)
  mount(<main>{router.page}</main>, host, {
    signal: controller.signal,
    reactivity: connector,
  })
  await settle()
  await traversed(() => router.visit('/book/404'))
  scrollTo({ top: 800, behavior: 'instant' })
  await wait(50)
  await traversed(() => router.visit('/b'))
  await traversed(() => memory.back())
  await traversed(() => memory.back())
  const at = { heading: host.querySelector('h1')?.textContent, scrollY }
  controller.abort()
  scrollTo(0, 0)
  return at
}

/** /b placed on the next frame, and before that frame a replace by /c#target, which takes a while to load: /c lands at its #target. */
export async function replacedBeforePlaced() {
  const memory = memoryUrl('/a')
  const controller = new AbortController()
  const router = boat({
    routes: routes()
      .get('/a', { page: tall('a') })
      .get('/b', { page: tall('b') })
      .get('/c', {
        load: () => wait(30),
        page: () => (
          <section style="height: 5000px">
            <h1>c</h1>
            <p id="target" style="margin-top: 1200px">
              target
            </p>
          </section>
        ),
      }),
    source: memory,
    reactivity: connector,
    signal: controller.signal,
  })
  const host = document.createElement('div')
  document.body.replaceChildren(host)
  mount(<main>{router.page}</main>, host, {
    signal: controller.signal,
    reactivity: connector,
  })
  await settle()
  router.visit('/b')
  await wait(0) // /b arrived: its frame is asked for, not yet run
  await traversed(() => router.visit('/c#target', { replace: true }))
  const target = document.getElementById('target')!.getBoundingClientRect()
  const at = { heading: host.querySelector('h1')?.textContent, top: target.top }
  controller.abort()
  scrollTo(0, 0)
  return at
}

/** With historyUrl and hashUrl, a #hash jump on /book/3 and back again: nothing loads again. */
export async function hashJumpAndBack(kind: 'history' | 'hash') {
  history.replaceState(null, '', kind === 'hash' ? '/#/book/3' : '/book/3')
  const log: string[] = []
  const { controller } = start(sourceFor(kind), log, false)
  await wait(40)
  await settle()
  location.hash = kind === 'hash' ? '#/book/3#notes' : '#notes'
  await wait(40)
  history.back()
  await wait(80)
  await settle()
  controller.abort()
  history.replaceState(null, '', '/')
  return log
}

/** /a at 1500, a jump to a #hash nothing on the page has (the page doesn't move), a link to /b, then back: 1500, the jump's own entry's place. */
export async function scrollAfterStillHashJump(
  kind: 'navigation' | 'history' | 'hash',
) {
  history.replaceState(null, '', kind === 'hash' ? '/#/a' : '/a')
  const { router, heading, controller } = tallRouter(sourceFor(kind))
  await settle()
  scrollTo({ top: 1500, behavior: 'instant' })
  await wait(50)
  location.hash = kind === 'hash' ? '#/a#nowhere' : '#nowhere'
  await wait(50)
  await traversed(() => router.visit('/b'))
  await traversed(() => history.back())
  const at = { heading: heading(), scrollY }
  controller.abort()
  history.replaceState(null, '', '/')
  scrollTo(0, 0)
  return at
}

/** /book/3, a #hash jump, /book/5, then back twice: through the jump's entry, to /book/3's own; the last one loads nothing again. */
export async function hashJumpThroughHistory(kind: 'history' | 'hash') {
  history.replaceState(null, '', kind === 'hash' ? '/#/book/3' : '/book/3')
  const log: string[] = []
  const { router, controller } = start(sourceFor(kind), log, false)
  await wait(40)
  await settle()
  location.hash = kind === 'hash' ? '#/book/3#notes' : '#notes'
  await wait(40)
  router.visit('/book/5')
  await wait(60)
  await settle()
  for (let i = 0; i < 2; i++) {
    history.back()
    await wait(80)
    await settle()
  }
  controller.abort()
  history.replaceState(null, '', '/')
  return log
}

/** /book/3, /book/3 again (another visit), a #hash jump, /book/5, then back three times: the last one, to the first visit, is the router's again. */
export async function hashJumpBetweenVisits(kind: 'history' | 'hash') {
  history.replaceState(null, '', kind === 'hash' ? '/#/book/3' : '/book/3')
  const log: string[] = []
  const { router, controller } = start(sourceFor(kind), log, false)
  await wait(40)
  await settle()
  router.visit('/book/3')
  await wait(60)
  await settle()
  location.hash = kind === 'hash' ? '#/book/3#notes' : '#notes'
  await wait(40)
  router.visit('/book/5')
  await wait(60)
  await settle()
  for (let i = 0; i < 3; i++) {
    history.back()
    await wait(80)
    await settle()
  }
  controller.abort()
  history.replaceState(null, '', '/')
  return log
}

/** /book/3, /book/3 again (another visit), a #hash jump, then two entries back at once, from the jump to the first visit: the router's. */
export async function hashJumpTwoBack(kind: 'history' | 'hash') {
  history.replaceState(null, '', kind === 'hash' ? '/#/book/3' : '/book/3')
  const log: string[] = []
  const { router, controller } = start(sourceFor(kind), log, false)
  await wait(40)
  await settle()
  router.visit('/book/3')
  await wait(60)
  await settle()
  location.hash = kind === 'hash' ? '#/book/3#notes' : '#notes'
  await wait(40)
  history.go(-2)
  await wait(80)
  await settle()
  controller.abort()
  history.replaceState(null, '', '/')
  return log
}
