import { elementOfHash, focusArrived } from '../focus/focus'
import type { Arrival } from './sources'

/**
 * Scrolling and focus are the router's (one owner, bridge's vocabulary):
 * a new page starts at the top, or at its `#target`, and the focus follows
 * the chain bridge uses; back and forward return where the visitor was in
 * that entry of the history, and leave the focus alone.
 */
export class Scroll {
  /** Where the visitor was, by history entry: the same URL visited twice is two entries. */
  private readonly positions = new Map<string, number>()
  /** The entry the visitor is on. */
  private entry: string
  /** What had the focus when the visitor left the page before. */
  private focusedBefore: Element | null = null

  constructor(entry: string) {
    this.entry = entry
  }

  /** Before the page changes for entry `next`'s: remember where the visitor was, and what had the focus. */
  leaving(next: string): void {
    this.positions.set(this.entry, scrollY)
    this.focusedBefore = document.activeElement
    this.entry = next
  }

  /** After the new page is in, on the next frame: scroll, then focus. */
  arrived(url: URL, how: Arrival, entry: string): void {
    requestAnimationFrame(() => this.place(url, how, entry))
  }

  private place(url: URL, how: Arrival, entry: string): void {
    if (how === 'traverse') return scrollTo(0, this.positions.get(entry) ?? 0)
    const target = elementOfHash(url.hash)
    if (target) target.scrollIntoView()
    else scrollTo(0, 0)
    const before = this.focusedBefore
    focusArrived({ elements: [document.body], before, hash: url.hash })
  }
}
