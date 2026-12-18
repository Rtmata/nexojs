import { panel } from '../panel'
import { string } from '../params'
import { Marks } from './marks'

/**
 * Indicator (a tab underline, a blob): measures the active item of
 * a container and gives CSS `--indicator-x`, `--indicator-y`,
 * `--indicator-width`, `--indicator-height`, relative to the container's
 * padding box (its scrolling included), again whenever the active item
 * changes, the container scrolls, or the item or the container resizes.
 * Active = `aria-selected="true"`, `aria-current` (not `false`) or
 * `data-active`, unless `active` names another selector (a class
 * too: any attribute changing inside is looked at). With no active item
 * the four are gone. The motion is CSS's.
 */
export const indicator = panel({
  params: {
    active: string(
      '[aria-selected="true"], [aria-current]:not([aria-current="false"]), [data-active]',
    ),
  },
  connect: (el, { active }, { signal }) =>
    new Indicator(el as HTMLElement, active, signal),
})

/** Any attribute: the `active` selector may read any (a class). */
const WHEN_ACTIVE_CHANGES: MutationObserverInit = {
  subtree: true,
  childList: true,
  attributes: true,
}

const MEASURES = ['x', 'y', 'width', 'height'] as const

class Indicator {
  readonly #el: HTMLElement
  readonly #active: string
  readonly #marks = new Marks()
  readonly #resized = new ResizeObserver(() => this.#measure())
  #watched?: Element

  constructor(el: HTMLElement, active: string, signal: AbortSignal) {
    this.#el = el
    this.#active = active
    // The container's own style is what `measure` writes: that alone measures nothing again
    const changed = new MutationObserver((records) => {
      const ownStyle = (r: MutationRecord) =>
        r.target === el && r.attributeName === 'style'
      if (!records.every(ownStyle)) this.#measure()
    })
    this.#resized.observe(el)
    changed.observe(el, WHEN_ACTIVE_CHANGES)
    el.addEventListener('scroll', () => this.#measure(), {
      signal,
      passive: true,
    })
    signal.addEventListener('abort', () => this.#end(changed), { once: true }) // before the first measure: a bad selector throws there, and attach aborts
    this.#measure()
  }

  #measure(): void {
    const item = this.#el.querySelector(this.#active)
    if (!item) return this.#forget()
    this.#watch(item)
    const box = item.getBoundingClientRect()
    const [x, y] = this.#origin()
    this.#set('x', box.left - x)
    this.#set('y', box.top - y)
    this.#set('width', box.width)
    this.#set('height', box.height)
  }

  /** Where the container's padding box starts, in viewport terms, its scrolling undone. */
  #origin(): [number, number] {
    const el = this.#el
    const box = el.getBoundingClientRect()
    return [
      box.left + el.clientLeft - el.scrollLeft,
      box.top + el.clientTop - el.scrollTop,
    ]
  }

  /** No active item: nothing to point at, and no item's size to follow. */
  #forget(): void {
    for (const measure of MEASURES)
      this.#marks.style(this.#el, `--indicator-${measure}`, '')
    if (this.#watched) this.#resized.unobserve(this.#watched)
    this.#watched = undefined
  }

  /** The active item's own size matters too (a web font arriving). */
  #watch(item: Element): void {
    if (item === this.#watched) return
    if (this.#watched) this.#resized.unobserve(this.#watched)
    this.#resized.observe(item)
    this.#watched = item
  }

  #set(name: (typeof MEASURES)[number], px: number): void {
    this.#marks.style(this.#el, `--indicator-${name}`, `${px}px`)
  }

  #end(changed: MutationObserver): void {
    this.#resized.disconnect()
    changed.disconnect()
    this.#marks.restore()
  }
}
