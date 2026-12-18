import { emit, panel } from '../panel'
import { number, oneOf } from '../params'
import { Marks } from './marks'

declare global {
  interface GlobalEventHandlersEventMap {
    /** The primary pane's new size (px) and its share of the container (0–100). */
    'splitter:resize': CustomEvent<{ size: number; value: number }>
  }
}

/**
 * Window splitter (WAI-ARIA APG Window Splitter): a separator between two
 * panes that resizes the primary one, the pane its `aria-controls` names.
 * Layer 0: the panes keep their CSS sizes. The panel gives the separator
 * `role="separator"`, focus, `aria-valuenow` (the primary pane's share of
 * the container, 0–100) and writes `--splitter-size` (px) on the
 * container for your CSS:
 *
 *   <div class="shell">
 *     <nav id="side">…</nav>
 *     <div data-panel="splitter" aria-controls="side" aria-label="Sidebar width"></div>
 *     <main>…</main>
 *   </div>
 *   .shell { display: flex } #side { inline-size: var(--splitter-size, 16rem) }
 *
 * Drag it, or: ← → (↑ ↓ for `orientation="horizontal"`, panes stacked)
 * move the separator by `step` px (10; ×10 with Shift), Home / End to
 * `min` / `max` (px; max defaults to the container), Enter collapses the
 * primary pane and restores it. The primary pane may come before the
 * separator or after it (an inspector on the right, a right-to-left
 * page): the drag and the arrows follow the separator either way.
 * `splitter:resize` carries `{ size, value }`.
 */
export const splitter = panel({
  params: {
    orientation: oneOf(['vertical', 'horizontal'], 'vertical'),
    step: number(10),
    min: number(0),
    max: number(Infinity),
  },
  connect: (el, params, { signal }) =>
    new Splitter(el as HTMLElement, params, signal),
})

const EDGES: Record<string, number> = {
  Home: -Infinity,
  End: Infinity,
}

interface Params {
  orientation: 'vertical' | 'horizontal'
  step: number
  min: number
  max: number
}

class Splitter {
  readonly #el: HTMLElement
  readonly #params: Params
  readonly #marks = new Marks()
  readonly #primary: HTMLElement
  readonly #container: HTMLElement
  #before?: number
  #pointer?: number

  constructor(el: HTMLElement, params: Params, signal: AbortSignal) {
    this.#el = el
    this.#params = params
    this.#primary = primaryOf(el)
    this.#container = el.parentElement!
    this.#prepare()
    this.#listen(signal)
    this.#announce()
    signal.addEventListener('abort', () => this.#end(), { once: true })
  }

  /** Side by side (`vertical` separator) resizes the inline size; stacked, the block size. */
  get #inline(): boolean {
    return this.#params.orientation === 'vertical'
  }

  /**
   * The primary pane comes after the separator (on its right, or below):
   * moving the separator right shrinks it. Measured when used: hidden at
   * connect (a closed dialog, a hidden tab), both boxes are empty, and a
   * layout may move it to the other side later.
   */
  #primaryAfter(): boolean {
    const pane = this.#primary.getBoundingClientRect()
    const separator = this.#el.getBoundingClientRect()
    return this.#inline ? pane.left > separator.left : pane.top > separator.top
  }

  #prepare(): void {
    const el = this.#el
    const marks = this.#marks
    marks.set(el, 'role', 'separator')
    marks.default(el, 'tabindex', '0')
    marks.set(el, 'aria-orientation', this.#params.orientation)
    marks.set(el, 'aria-valuemin', '0')
    marks.set(el, 'aria-valuemax', '100')
    marks.style(el, 'touch-action', 'none')
  }

  #listen(signal: AbortSignal): void {
    const on = { signal }
    this.#el.addEventListener('keydown', (e) => this.#key(e), on)
    this.#el.addEventListener('pointerdown', (e) => this.#grab(e), on)
    this.#el.addEventListener('pointermove', (e) => this.#drag(e), on)
    for (const type of [
      'pointerup',
      'pointercancel',
      'lostpointercapture',
    ] as const)
      this.#el.addEventListener(type, (e) => this.#released(e), on)
  }

  #size(): number {
    const box = this.#primary.getBoundingClientRect()
    return this.#inline ? box.width : box.height
  }

  #span(): number {
    const box = this.#container.getBoundingClientRect()
    return this.#inline ? box.width : box.height
  }

  #max(): number {
    return Math.min(this.#params.max, this.#span())
  }

  #key(event: KeyboardEvent): void {
    if (event.altKey || event.ctrlKey || event.metaKey) return // the browser's (Alt+← is back)
    if (event.key === 'Enter') {
      event.preventDefault()
      return this.#collapse()
    }
    const by = this.#stepFor(event)
    if (by === undefined) return
    event.preventDefault()
    this.#resize(this.#target(by))
  }

  /** Where `by` lands: an edge for ±Infinity (Home / End), else a step from here. */
  #target(by: number): number {
    if (by === -Infinity) return this.#params.min
    if (by === Infinity) return this.#max()
    return this.#size() + by
  }

  /**
   * The key's change of the primary pane in px: an arrow moves the
   * separator its way, so with the pane after it the sign turns; Home / End.
   */
  #stepFor(event: KeyboardEvent): number | undefined {
    const step = this.#params.step * (event.shiftKey ? 10 : 1)
    const toward = this.#primaryAfter() ? -step : step
    const [less, more] = this.#inline
      ? ['ArrowLeft', 'ArrowRight']
      : ['ArrowUp', 'ArrowDown']
    return { [less]: -toward, [more]: toward, ...EDGES }[event.key]
  }

  #grab(event: PointerEvent): void {
    if (event.button !== 0 || this.#pointer !== undefined) return
    this.#pointer = event.pointerId
    this.#el.setPointerCapture(event.pointerId)
    this.#marks.toggle(this.#el, 'data-dragging', true)
  }

  /** Only the dragging pointer ends the drag (a second finger doesn't). */
  #released(event: PointerEvent): void {
    if (event.pointerId !== this.#pointer) return
    this.#pointer = undefined
    this.#marks.toggle(this.#el, 'data-dragging', false)
  }

  /** The pane's edge on the separator's side follows the pointer. */
  #drag(event: PointerEvent): void {
    if (!this.#el.hasPointerCapture(event.pointerId)) return
    const box = this.#primary.getBoundingClientRect()
    const at = this.#inline ? event.clientX : event.clientY
    const [start, end] = this.#inline
      ? [box.left, box.right]
      : [box.top, box.bottom]
    this.#resize(this.#primaryAfter() ? end - at : at - start)
  }

  /** Enter: to nothing (below `min` too), remembering the size; again, back to it. */
  #collapse(): void {
    const before = this.#before
    if (before !== undefined) {
      this.#before = undefined
      return this.#apply(before)
    }
    this.#before = this.#size()
    this.#apply(0)
  }

  /** A size the visitor chose: what was collapsed is forgotten. */
  #resize(px: number): void {
    this.#before = undefined
    this.#apply(Math.min(this.#max(), Math.max(this.#params.min, px)))
  }

  #apply(px: number): void {
    const size = Math.round(px)
    this.#marks.style(this.#container, '--splitter-size', `${size}px`)
    this.#marks.toggle(this.#el, 'data-collapsed', size === 0)
    this.#announce()
    emit(this.#el, 'splitter:resize', { size, value: this.#value() })
  }

  /** The pane's share of the container; nothing to share (0 wide) is 0. */
  #value(): number {
    const span = this.#span()
    return span ? Math.round((this.#size() / span) * 100) : 0
  }

  #announce(): void {
    this.#marks.set(this.#el, 'aria-valuenow', String(this.#value()))
  }

  #end(): void {
    this.#marks.restore()
  }
}

function primaryOf(el: HTMLElement): HTMLElement {
  const id = el.getAttribute('aria-controls') ?? ''
  const pane = document.getElementById(id)
  if (pane) return pane
  throw new Error(
    `panel: splitter: aria-controls="${id}" names no element; it should name the pane it resizes`,
  )
}
