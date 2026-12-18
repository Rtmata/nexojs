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
  /** The entry a navigation under way goes to; until its page is placed the scroll is the page on its way out, no entry's. */
  private arrivingAt: string | null = null
  /** What had the focus when the visitor left the page before. */
  private focusedBefore: Element | null = null

  constructor(
    private readonly source: { entry(): string },
    signal: AbortSignal,
  ) {
    this.entry = source.entry()
    addEventListener('scroll', () => this.remember(), { passive: true, signal })
  }

  /** Every scroll, under the entry the visitor is on now, so an entry the router never arrives at (a `#hash` jump's) keeps its place too. Kept in memory, nothing to rate-limit: written as it moves, not only once it settles. */
  private remember(): void {
    if (this.arrivingAt !== null) return
    this.entry = this.source.entry()
    this.positions.set(this.entry, scrollY)
  }

  /** A navigation to entry `arriving` starts: remember where the visitor was in the entry left, and what had the focus. */
  leaving(arriving: string): void {
    this.positions.set(this.entry, scrollY)
    this.focusedBefore = document.activeElement
    this.arrivingAt = arriving
  }

  /** A navigation that places no page (it left for the server, or the source kept the page before): the scroll is the visitor's again, under the entry the source is on now. */
  stayed(): void {
    this.arrivingAt = null
    this.entry = this.source.entry()
  }

  /** After the new page is in, on the next frame: scroll, then focus. */
  arrived(url: URL, how: Arrival, entry: string): void {
    requestAnimationFrame(() => this.place(url, how, entry))
  }

  private place(url: URL, how: Arrival, entry: string): void {
    if (entry !== this.arrivingAt) return // a later navigation took over: its page is placed instead
    this.arrivingAt = null
    this.entry = entry
    if (how === 'traverse')
      return scrollTo({
        top: this.positions.get(entry) ?? 0,
        behavior: 'instant',
      })
    const target = elementOfHash(url.hash)
    if (target) target.scrollIntoView({ behavior: 'instant' })
    else scrollTo({ top: 0, behavior: 'instant' })
    const before = this.focusedBefore
    focusArrived({ elements: [document.body], before, hash: url.hash })
  }
}
