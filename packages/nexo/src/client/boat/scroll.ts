import { elementOfHash, focusArrived } from '../focus/focus'
import type { Arrival } from './sources'

/**
 * Scrolling and focus are the router's (one owner, bridge's vocabulary):
 * a new page starts at the top, or at its `#target`, and the focus follows
 * the chain bridge uses; back and forward return where the visitor was in
 * that entry of the history, and leave the focus alone. The page lands at
 * once, whatever its `scroll-behavior`, as after a native navigation.
 */
export class Scroll {
  /** Where the visitor was, by history entry: the same URL visited twice is two entries. */
  private readonly positions = new Map<string, number>()
  /** The entry the visitor is on, as last seen. */
  private entry: string
  /** The navigation under way, by the entry it goes to: until its page is placed the scroll is the page on its way out, no entry's. A later one replaces it, even to the same entry (a replace). */
  private underWay: { readonly entry: string } | null = null
  /** What had the focus when the visitor left the page before. */
  private focusedBefore: Element | null = null

  constructor(
    private readonly source: { entry(): string },
    signal: AbortSignal,
  ) {
    this.entry = source.entry()
    const remember = () => this.remember()
    addEventListener('scroll', remember, { passive: true, signal })
    addEventListener('hashchange', remember, { signal }) // a #hash jump that doesn't move the page is a new entry too
  }

  /** Every scroll, and every #hash change, under the entry the visitor is on now, so an entry the router never arrives at (a `#hash` jump's) keeps its place too. Kept in memory, nothing to rate-limit: written as it moves, not only once it settles. */
  private remember(): void {
    if (this.underWay) return
    this.entry = this.source.entry()
    this.positions.set(this.entry, scrollY)
  }

  /** A navigation to entry `arriving` starts: remember where the visitor was in the entry left, and what had the focus. */
  leaving(arriving: string): void {
    this.positions.set(this.entry, scrollY)
    this.focusedBefore = document.activeElement
    this.underWay = { entry: arriving }
  }

  /** A navigation that places no page (it left for the server, or the source kept the page before): the scroll is the visitor's again, under the entry the source is on now. */
  stayed(): void {
    this.underWay = null
    this.entry = this.source.entry()
  }

  /** After the new page of the navigation under way is in, on the next frame: scroll, then focus. */
  arrived(url: URL, how: Arrival): void {
    const navigation = this.underWay
    if (!navigation) throw new Error('boat: arrived without leaving') // the router calls leaving() first, always
    requestAnimationFrame(() => this.place(url, how, navigation))
  }

  private place(
    url: URL,
    how: Arrival,
    navigation: { readonly entry: string },
  ): void {
    if (navigation !== this.underWay) return // a later navigation took over: its page is placed instead
    this.underWay = null
    this.entry = navigation.entry
    if (how === 'traverse')
      return scrollTo({
        top: this.positions.get(navigation.entry) ?? 0,
        behavior: 'instant',
      })
    const target = elementOfHash(url.hash)
    if (target) target.scrollIntoView({ behavior: 'instant' })
    else scrollTo({ top: 0, behavior: 'instant' })
    const before = this.focusedBefore
    focusArrived({ elements: [document.body], before, hash: url.hash })
  }
}
