import type { HistoryKeeper } from './history'
import { lives } from './lives'
import { candidates } from './watch'

export const HEX = 'data-bridge-hex'

/**
 * Markers along a long page (`data-bridge-hex="/es/arcade/anio/1985"` on
 * each year heading). When the topmost visible marker changes, the URL is
 * replaced with its value, so the address follows the scroll and a reload
 * or a shared link lands where the reader was. A segment that arrives is a
 * marker itself when it carries the attribute. A marker is watched while
 * the segment it is in lives, as `Watch` does: the observer holds what it
 * watches, so one that leaves the page is let go with it.
 */
export class HexTrail {
  readonly #history: HistoryKeeper

  readonly #visible = new Set<Element>()
  /** What the observer watches now: content scanned again adds nothing. */
  readonly #watching = new WeakSet<Element>()
  readonly #observer = new IntersectionObserver((entries) =>
    this.#update(entries),
  )

  constructor(history: HistoryKeeper, signal: AbortSignal) {
    this.#history = history
    signal.addEventListener('abort', () => this.#observer.disconnect(), {
      once: true,
    })
  }

  scan(root: ParentNode): void {
    for (const marker of candidates(root, `[${HEX}]`)) {
      const life = lives.around(marker)
      if (this.#watching.has(marker) || life.aborted) continue
      this.#watching.add(marker)
      this.#observer.observe(marker)
      const leave = () => {
        this.#watching.delete(marker)
        this.#observer.unobserve(marker)
        this.#visible.delete(marker)
      }
      life.addEventListener('abort', leave, { once: true })
    }
  }

  #update(entries: IntersectionObserverEntry[]): void {
    for (const entry of entries) {
      if (entry.isIntersecting) this.#visible.add(entry.target)
      else this.#visible.delete(entry.target)
    }
    const top = topmost([...this.#visible].filter((m) => m.isConnected))
    if (top) this.#follow(top)
  }

  #follow(marker: Element): void {
    const url = new URL(marker.getAttribute(HEX)!, location.href)
    if (url.href !== location.href) this.#history.readdress(url)
  }
}

function topmost(markers: Element[]): Element | undefined {
  return markers.sort(
    (a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top,
  )[0]
}
