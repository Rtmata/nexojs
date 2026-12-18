/** How a URL change came: a new entry, the same one replaced, back/forward, or a reload. */
export type Arrival = 'push' | 'replace' | 'traverse' | 'reload'

/**
 * Where the client router's URL comes from: the app picks one,
 * visibly, and the router's logic is the same for every one. Each turns
 * scrolling and focus over to the router (one owner): it scrolls, then
 * moves the focus, after every navigation it claims.
 */
export interface UrlSource {
  /** The URL now. */
  current(): URL
  /**
   * The key of the history entry the visitor is on: a scroll position
   * belongs to the entry, not to its URL (the same URL visited twice is
   * two entries, each with its own place on the page).
   */
  entry(): string
  /** Go there, as a new entry or replacing this one. */
  go(url: URL, options?: { replace?: boolean }): void
  /**
   * Leave for a URL the router doesn't own: a real navigation, and the
   * server answers it. `replace`: in place of this entry (a URL the router
   * took, whose `load` said `notFound()` with no not-found page).
   */
  leave?(url: URL, options?: { replace?: boolean }): void
  /**
   * Hear every URL change the router may own: `claims(url)` says whether
   * it does (a route matches), `arrived(url, how)` runs when it changed.
   */
  listen(listener: SourceListener, options: { signal: AbortSignal }): void
}

export interface SourceListener {
  claims(url: URL): boolean
  arrived(url: URL, how: Arrival): unknown
}

/**
 * The Navigation API (Baseline 2026): every navigation the router claims
 * is intercepted, with scroll and focus left to the router. On non-HTTP
 * schemes (`tauri://`) WebKit only intercepts `#…` changes.
 */
export function navigationUrl(): UrlSource {
  if (!('navigation' in globalThis))
    throw new Error(
      'boat: navigationUrl() needs the Navigation API. Use historyUrl() or hashUrl() where it is missing',
    )
  return new NavigationUrl(navigation)
}

/** The `info` of a navigation the router lets the browser make (`leave`): never intercepted. */
const LEAVING = 'boat:leave'

class NavigationUrl implements UrlSource {
  constructor(private readonly nav: Navigation) {}

  /** A document with no entry (an opaque origin) has `currentEntry` null: then the address bar's URL. */
  current(): URL {
    return new URL(this.nav.currentEntry?.url ?? location.href)
  }

  entry(): string {
    return this.nav.currentEntry?.key ?? ''
  }

  go(url: URL, options?: { replace?: boolean }): void {
    const history = options?.replace ? 'replace' : 'push'
    this.nav.navigate(url.href, { history })
  }

  leave(url: URL, options?: { replace?: boolean }): void {
    const history = options?.replace ? 'replace' : 'push'
    this.nav.navigate(url.href, { history, info: LEAVING })
  }

  listen(listener: SourceListener, { signal }: { signal: AbortSignal }): void {
    const onNavigate = (event: NavigateEvent) => this.navigated(event, listener)
    this.nav.addEventListener('navigate', onNavigate, { signal })
  }

  /** What the router claims is intercepted; the rest the browser keeps. */
  private navigated(event: NavigateEvent, listener: SourceListener): void {
    if (!event.canIntercept || event.downloadRequest || event.formData) return
    if (event.info === LEAVING) return
    if (event.hashChange) return // a jump within the page: the browser scrolls, nothing reloads
    const url = new URL(event.destination.url)
    if (!listener.claims(url)) return
    const how = arrivalOf(event.navigationType)
    const handler = async () => {
      await listener.arrived(url, how)
    }
    event.intercept({ scroll: 'manual', focusReset: 'manual', handler })
  }
}

function arrivalOf(type: NavigationType): Arrival {
  if (type === 'traverse' || type === 'replace' || type === 'reload')
    return type
  return 'push'
}

/** How a `pushState` source writes and reads its address, and what a real navigation from it reaches (pattern: strategy). */
interface Address {
  read(href: string): URL
  write(url: URL): string
  /** Whether a real navigation to `url` reaches anything: a server, or another site. */
  reaches(url: URL): boolean
}

/**
 * The History API: `pushState` for new entries, `popstate` for back and
 * forward, `scrollRestoration = 'manual'`.
 */
export function historyUrl(): UrlSource {
  return new PushStateUrl({
    read: (href) => new URL(href),
    write: (url) => url.href,
    reaches: () => true,
  })
}

/**
 * The hash (`#/book/3`): the route is what follows `#`; works on any scheme,
 * `tauri://` included (a Tauri app on Linux). Leaving for a URL of the
 * page's own place goes to its server on http(s); behind another scheme
 * (`tauri:`, `file:`) there is none, so the page stays and that is
 * reported. Another site is always left for.
 */
export function hashUrl(): UrlSource {
  return new PushStateUrl({
    read: fromHash,
    write: (url) => `#${url.pathname}${url.search}${url.hash}`,
    reaches: (url) => {
      if (location.protocol === 'http:' || location.protocol === 'https:')
        return true
      const page = new URL(location.href)
      return url.protocol !== page.protocol || url.host !== page.host
    },
  })
}

/**
 * What a `pushState` source writes as an entry's state: its key. The
 * router writes no other state, so the whole state is the key's; an entry
 * someone else wrote (bridge, a `#hash` jump) has none, and its URL keys it.
 */
interface EntryState {
  nexoEntry: string
}

class PushStateUrl implements UrlSource {
  private listener?: SourceListener
  /** The last visit the router heard: the URL and key of the entry it arrived at or wrote, or of one it skipped as a jump within that page when the entry had a key; an entry it arrived at without a key (someone else's, a `#hash` jump's) keeps none. */
  private heard?: Heard

  constructor(private readonly address: Address) {}

  current(): URL {
    return this.address.read(location.href)
  }

  entry(): string {
    return entryKey() ?? this.current().href
  }

  /** A real navigation; one that would reach nothing (a hash app's own path with no server behind it) leaves the page as it is, and is reported. */
  leave(url: URL, options?: { replace?: boolean }): void {
    if (!this.address.reaches(url))
      return reportError(
        new Error(
          `boat: nothing answers ${url.href}: no route has it, and behind ${location.protocol} there is no server; the page stays. Give it a route, or a notFound page`,
        ),
      )
    if (options?.replace) location.replace(url.href)
    else location.assign(url.href)
  }

  /** `pushState` fires nothing: the router hears it from here. */
  go(url: URL, options?: { replace?: boolean }): void {
    const href = this.address.write(url)
    const state: EntryState = { nexoEntry: newEntryKey() }
    if (options?.replace) history.replaceState(state, '', href)
    else history.pushState(state, '', href)
    this.heard = { url, key: state.nexoEntry }
    this.listener?.arrived(url, options?.replace ? 'replace' : 'push')
  }

  /** Back and forward to what the router claims; a `#hash` jump within the page, or an entry it doesn't own, is the browser's (and bridge's). */
  listen(listener: SourceListener, { signal }: { signal: AbortSignal }): void {
    this.listener = listener
    manualScroll(signal)
    if (history.state === null) {
      const state: EntryState = { nexoEntry: newEntryKey() }
      history.replaceState(state, '') // the first entry has its key too
    }
    this.heard = { url: this.current(), key: entryKey() }
    const onPop = () => {
      const arriving = { url: this.current(), key: entryKey() }
      if (this.heard && jumpWithinPage(arriving, this.heard)) {
        // a jump onto another visit of the page (its key) is heard, so the entry after compares with that visit; a jump onto an entry without a key is not, so the visit before stays the one compared
        if (arriving.key !== undefined) this.heard = arriving
        return
      }
      if (!listener.claims(arriving.url)) return
      this.heard = arriving
      listener.arrived(arriving.url, 'traverse')
    }
    addEventListener('popstate', onPop, { signal })
  }
}

/** A page the router heard: its URL, and its entry's key (`undefined` on an entry the router didn't write). */
interface Heard {
  url: URL
  key: string | undefined
}

/** The router's key of the entry the browser is on, if the router wrote it. */
function entryKey(): string | undefined {
  const state: Partial<EntryState> | null = history.state
  return state?.nexoEntry
}

/**
 * The same page, coming from or going to an entry the router didn't write
 * (a `#hash` jump's, bridge's), or on the very entry it last heard: a jump
 * the browser scrolls, nothing loads. The same URL on another entry the router wrote
 * is a visit of its own, the router's: back to it returns to its place.
 */
function jumpWithinPage(arriving: Heard, before: Heard): boolean {
  const { url } = arriving
  const samePage =
    url.origin === before.url.origin &&
    url.pathname === before.url.pathname &&
    url.search === before.url.search
  return (
    samePage &&
    (arriving.key === undefined ||
      before.key === undefined ||
      arriving.key === before.key)
  )
}

/** A key no other entry has, across reloads too (the state outlives the page). */
function newEntryKey(): string {
  return crypto.getRandomValues(new Uint32Array(2)).join('-')
}

/**
 * `https://app/#/book/3?p=2` → `https://app/book/3?p=2`: the route's own
 * URL, on a copy of the page's (a `tauri://` page has no origin to resolve
 * against). `#//other.host/x` is no route: the page's root.
 */
export function fromHash(href: string): URL {
  const url = new URL(href)
  const written = url.hash.slice(1) || '/'
  const route = new URL(
    written.startsWith('/') ? written : `/${written}`,
    ROUTE_BASE,
  )
  const ours = route.origin === ROUTE_BASE
  url.pathname = ours ? route.pathname : '/'
  url.search = ours ? route.search : ''
  url.hash = ours ? route.hash : ''
  return url
}

/** What a hash's route is read against, to see whether it names another host. */
const ROUTE_BASE = 'http://route.invalid'

function manualScroll(signal: AbortSignal): void {
  const before = history.scrollRestoration
  history.scrollRestoration = 'manual'
  const restore = () => (history.scrollRestoration = before)
  signal.addEventListener('abort', restore, { once: true })
}

/** In memory, for tests and embedded views: a list of entries, nothing in the address bar. */
export function memoryUrl(
  start: string | URL = '/',
): UrlSource & { back(): void; forward(): void } {
  return new MemoryUrl(new URL(start, 'memory://app'))
}

class MemoryUrl implements UrlSource {
  private readonly entries: URL[]
  private at = 0
  private listener?: SourceListener

  constructor(start: URL) {
    this.entries = [start]
  }

  current(): URL {
    return this.entries[this.at]!
  }

  /** The entry's place in the list. */
  entry(): string {
    return String(this.at)
  }

  go(url: URL, options?: { replace?: boolean }): void {
    if (options?.replace) this.entries[this.at] = url
    else this.entries.splice(++this.at, Infinity, url)
    this.listener?.arrived(url, options?.replace ? 'replace' : 'push')
  }

  listen(listener: SourceListener, { signal }: { signal: AbortSignal }): void {
    this.listener = listener
    signal.addEventListener('abort', () => (this.listener = undefined), {
      once: true,
    })
  }

  back(): void {
    this.move(-1)
  }

  forward(): void {
    this.move(1)
  }

  private move(by: number): void {
    const to = this.at + by
    if (to < 0 || to >= this.entries.length) return
    this.at = to
    this.listener?.arrived(this.current(), 'traverse')
  }
}
