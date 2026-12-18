import { TOP } from '../../shared/bridge/vocabulary'
import type { ReturnDirection } from './change'
import type { Outcome } from './navigation'
import type { LeftPage } from './page'
import type { PageKeeper } from './swapper'

/**
 * The browser history as bridge uses it. Each entry remembers its URL,
 * every segment swapped since the page first loaded, and where the page
 * was scrolled. Back/forward swap the segments again (from the cache when
 * still there) and put the scroll back; `_top` entries swap the whole page.
 * A page a whole-page swap took out is kept, live, as the browser's own
 * back/forward cache and Turbo's snapshots keep theirs: a return to it
 * puts it back as it was left — what arrived from other URLs, its fields —
 * with no request.
 */
export interface Entry {
  url: string
  /**
   * Every target swapped since the page first loaded, in order, repeats
   * and `_top` included: one entry's list is a prefix of any later one's
   * (one line of history), so what lies past the shorter is exactly what
   * changed between two entries, however far apart. Empty for the page as
   * it first loaded.
   */
  targets: string[]
  scrollY: number
  /**
   * What the page showed: a new id with every swap recorded, the same one
   * in the entries the browser makes on top of it (a `#hash` jump). Two
   * entries that share it have nothing to bring between them.
   */
  content: string
  /** Its place in the line of entries: a return compares them to know back from forward. */
  index: number
}

/** `left` given: that page goes back in as it is, with no request. How it ended: only `swapped` changed what the page shows. */
export type Restore = (
  url: URL,
  targets: string[],
  direction: ReturnDirection,
  left?: LeftPage,
) => Promise<Outcome>

/** A page a whole-page swap took out, with the entry it showed and the cache's era then. */
interface Kept {
  entry: Entry
  left: LeftPage
  era: number
}

/** Milliseconds without a change before the entry is written. */
const SETTLE = 150

/** Pages kept at most, as Turbo's snapshot cache: past it, the oldest is let go and asked for again on a return. */
const KEPT_PAGES = 10

export class HistoryKeeper implements PageKeeper {
  readonly #restore: Restore
  /** The response cache's era: a change (any POST) starts a new one, and the pages kept before it are let go with the cache. */
  readonly #cache: { readonly era: number }

  /** The entry the browser is on. */
  #current: Entry
  /**
   * The entry whose content the page shows: the current one, except while
   * a travel's restore is still on its way — the next travel then starts
   * from what is really there, not from an entry that never arrived. Read
   * for its `content` and `targets` only.
   */
  #shown: Entry
  #settling: ReturnType<typeof setTimeout> | undefined
  /** The travel under way, if any: the scroll goes back only for the one that is still it. */
  #trip: object | null = null
  /** A URL a scroll marker asked for, waiting for the page to settle; null when the address bar is right as it is. */
  #markerUrl: string | null = null
  /** Pages whole-page swaps took out, oldest first. */
  #pages: Kept[] = []

  constructor(
    restore: Restore,
    cache: { readonly era: number },
    signal: AbortSignal,
  ) {
    this.#restore = restore
    this.#cache = cache
    history.scrollRestoration = 'manual'
    this.#current = this.#shown = this.#entryLeftBehind() ?? this.#firstEntry()
    this.#write('replaceState', this.#current)
    const travel = (event: PopStateEvent) =>
      this.#travel(entryOf(event.state?.bridge))
    addEventListener('popstate', travel, { signal })
    addEventListener('scroll', () => this.#settle(), { passive: true, signal })
    signal.addEventListener('abort', () => this.#stop(), { once: true })
  }

  /** bridge stopped: the browser restores scroll again, and no pending write is left. */
  #stop(): void {
    history.scrollRestoration = 'auto'
    clearTimeout(this.#settling)
  }

  /** Called after a swap and its scroll, with the scroll as it was before them: `push` adds an entry, `replace` rewrites the current one; either starts where the page is now. */
  record(
    url: URL,
    mode: 'push' | 'replace' | null,
    targets: string[],
    scrollBefore: number,
  ): void {
    if (!mode) return
    this.#rememberScroll(scrollBefore)
    const swapped = [...this.#current.targets, ...targets]
    const content = stamp()
    const index = this.#current.index + (mode === 'push' ? 1 : 0)
    const entry = { url: url.href, targets: swapped, scrollY, content, index }
    this.#write(mode === 'push' ? 'pushState' : 'replaceState', entry) // first: one the browser refuses (past its limit) never becomes the current entry
    this.#current = this.#shown = entry
  }

  /** A whole-page swap took out the page `shown` was showing: kept, with the oldest let go past the limit, and any from before a change. */
  keep(left: LeftPage): void {
    const { era } = this.#cache
    const still = this.#pages.filter((kept) => kept.era === era)
    const entry = this.#shown
    this.#pages = [...still, { entry, left, era }].slice(-KEPT_PAGES)
  }

  /** The entry's address rewritten to a scroll marker's URL, once the page settles. */
  readdress(url: URL): void {
    this.#markerUrl = url.href
    this.#settle()
  }

  /** The entry bridge wrote when the page was left, found by a reload or by a return from another site: its scroll goes back. */
  #entryLeftBehind(): Entry | null {
    const written = entryOf(history.state?.bridge)
    if (!written) return null
    scrollTo({ top: written.scrollY, behavior: 'instant' })
    return { ...written, url: location.href }
  }

  /** A first visit starts where the browser put the page: the top, or its `#hash`. */
  #firstEntry(): Entry {
    const content = stamp()
    return { url: location.href, targets: [], scrollY, content, index: 0 }
  }

  /** One write once the page settles (writing on every pixel or marker would hit the browser's rate limit): the scroll as it is then, so a reload or a return finds it — the browser's own restoration is off. While a travel is under way, the scroll is the page's on its way out, not this entry's: not written. */
  #settle(): void {
    if (this.#trip) return
    clearTimeout(this.#settling)
    this.#settling = setTimeout(() => this.#rememberScroll(scrollY), SETTLE)
  }

  /** The entry rewritten where the page is: a marker's URL if one is waiting, else the address bar as it stands — the page may have changed it itself (a tab, a filter), and that stays. */
  #rememberScroll(y: number): void {
    const url = this.#markerUrl ?? location.href
    this.#markerUrl = null
    this.#current = { ...this.#current, url, scrollY: y }
    this.#write('replaceState', this.#current)
  }

  /** A new entry starts with bridge's state alone; a rewrite keeps what else the page put in the entry. */
  #write(how: 'pushState' | 'replaceState', entry: Entry): void {
    const state =
      how === 'pushState'
        ? { bridge: entry }
        : { ...history.state, bridge: entry }
    history[how](state, '', entry.url)
  }

  /**
   * Going from one entry to another, what changed between them is the
   * union of what each one swapped: enough whichever direction we travel;
   * nothing swapped on either side, or the same content on both, means
   * nothing to bring. A whole page to bring is a kept one when there is
   * one to start from: it goes back in as it was left, then what changed
   * from its entry to the arriving one (another state of that page) is
   * swapped as usual. An entry without bridge's state (or with something
   * else under its key) is the browser's own: adopted. What the page shows
   * changes only with what really went in: a restore that didn't (it
   * failed, it was cancelled) leaves `shown` as it is, and stops there. The
   * scroll goes back only if no later travel took over meanwhile.
   */
  async #travel(arriving: Entry | null): Promise<void> {
    if (!arriving) return this.#adopt()
    const trip = this.#depart()
    const url = new URL(arriving.url)
    const direction = arriving.index < this.#current.index ? 'back' : 'forward'
    this.#current = arriving
    let targets = changedBetween(this.#shown, arriving)
    let allWentIn = true // nothing to bring: the page already shows the entry
    const kept = targets.includes(TOP) ? this.#take(arriving) : undefined
    if (kept) {
      allWentIn =
        (await this.#restore(url, [TOP], direction, kept.left)) === 'swapped'
      if (this.#trip !== trip) return
      if (allWentIn) this.#shown = kept.entry
      targets = changedBetween(kept.entry, arriving)
    }
    if (allWentIn && targets.length)
      allWentIn = (await this.#restore(url, targets, direction)) === 'swapped'
    if (this.#trip === trip) this.#arrived(arriving, allWentIn)
  }

  /** The kept page `arriving` is reached from without a whole page (its own entry, or another state of the same page), taken out of the kept ones: it goes back in. None from before a change. */
  #take(arriving: Entry): Kept | undefined {
    const { era } = this.#cache
    const index = this.#pages.findIndex(
      (kept) =>
        kept.era === era && !changedBetween(kept.entry, arriving).includes(TOP),
    )
    return index < 0 ? undefined : this.#pages.splice(index, 1)[0]
  }

  /** The travel is over and still the latest: when what it brought went in, the page shows the entry's content and its scroll goes back. */
  #arrived(arriving: Entry, allWentIn: boolean): void {
    this.#trip = null
    if (!allWentIn) return
    this.#shown = arriving
    scrollTo({ top: arriving.scrollY, behavior: 'instant' }) // at once, as the browser's own return, whatever the page's scroll-behavior
  }

  /** A travel begins: a pending write of the scroll is dropped, it was the page we are leaving. */
  #depart(): object {
    clearTimeout(this.#settling)
    return (this.#trip = {})
  }

  /** The browser made an entry on this page by itself (a jump to a `#hash`): same page, so what it has swapped so far stands; the URL is the browser's. */
  #adopt(): void {
    this.#current = { ...this.#current, url: location.href, scrollY }
    this.#write('replaceState', this.#current)
  }
}

/**
 * The targets to swap again between two entries: none when they showed
 * the same content; else what the longer list has past the shorter, its
 * prefix. Lists that don't match that way (an entry from another life of
 * the page) are taken whole, both.
 */
function changedBetween(a: Entry, b: Entry): string[] {
  if (a.content === b.content) return []
  const [short, long] = a.targets.length <= b.targets.length ? [a, b] : [b, a]
  const prefix = short.targets.every((name, i) => long.targets[i] === name)
  const changed = prefix
    ? long.targets.slice(short.targets.length)
    : [...short.targets, ...long.targets]
  return [...new Set(changed)]
}

/**
 * What a history entry holds under bridge's key, read at the border: it
 * outlives reloads and deploys, so it may come from another version of
 * this script, or from another script altogether. One without a URL, its
 * targets and its content is not bridge's (null); one from before indexed
 * entries has no index, and takes the first place, so a return compares
 * numbers.
 */
function entryOf(state: unknown): Entry | null {
  if (typeof state !== 'object' || state === null) return null
  const { url, targets, content, scrollY, index } = state as Record<
    string,
    unknown
  >
  if (typeof url !== 'string' || typeof content !== 'string') return null
  if (
    !Array.isArray(targets) ||
    !targets.every((t): t is string => typeof t === 'string')
  )
    return null
  return {
    url,
    targets,
    content,
    scrollY: typeof scrollY === 'number' ? scrollY : 0,
    index: typeof index === 'number' ? index : 0,
  }
}

/** An id for what the page shows: unlike any other in this tab's history, which is all it has to be. */
function stamp(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2)
}
