import { reducedMotion } from '../../motion/reduce'
import { emit, panel } from '../panel'
import { number, string } from '../params'
import { Marks } from './marks'
import { collapsed } from './text'
import { hideVisually } from './visually-hidden'

declare global {
  interface GlobalEventHandlersEventMap {
    /** The slide scrolling settled on (from 0). */
    'carousel:change': CustomEvent<{ index: number }>
  }
}

/**
 * Carousel (WAI-ARIA APG Carousel) on a scroll-snap scroller: layer 0 is
 * native scrolling (touch, wheel, scrollbar; CSS `scroll-snap-type`), the
 * slides its children. The panel names the parts as APG asks
 * (`aria-roledescription` carousel / slide, the position — `position`,
 * "{n} of {total}" by default, in the page's own words — only for slides
 * without a name of their own), wires the buttons you wrote, keeps
 * `data-current` on the visible slide, and rotates when asked.
 *
 *   <section data-panel="carousel" aria-label="Screens" data-carousel-interval="5000">
 *     <button data-carousel-toggle></button>
 *     <button data-carousel-prev aria-label="Previous">‹</button>
 *     <ul data-carousel-slides><li><img …></li><li><img …></li></ul>
 *     <button data-carousel-next aria-label="Next">›</button>
 *   </section>
 *
 * Rotation (`interval` ms, 0 = none) needs the toggle (WCAG 2.2.2: a
 * rotation nobody can stop is an error); it pauses while hovered, stops
 * for good when focus comes in, and only the toggle restarts it (APG); the
 * toggle's label says what it will do (`play` / `pause` params). Quick
 * clicks on next / previous build on the slide already being scrolled to.
 * Once scrolling settles (`scrollend`), the slide is announced in a
 * visually hidden status region (its own name, from `aria-labelledby` or
 * `aria-label`, else its position), quiet
 * while rotating, and `carousel:change` carries `{ index }`. Scrolling is
 * instant under `prefers-reduced-motion`.
 */
export const carousel = panel({
  params: {
    interval: number(0),
    play: string('Start slide rotation'),
    pause: string('Stop slide rotation'),
    position: string('{n} of {total}'),
  },
  connect: (el, params, { signal }) =>
    new Carousel(el as HTMLElement, params, signal),
})

interface Params {
  interval: number
  play: string
  pause: string
  position: string
}

/** Where `scrollend` is missing, scrolling has settled once it stops this long. */
const SETTLE_MS = 100

class Carousel {
  readonly #el: HTMLElement
  readonly #params: Params
  readonly #marks = new Marks()
  readonly #scroller: HTMLElement
  /** Where the slide is said once scrolling settles; the panel's own, gone with it. */
  readonly #status: HTMLElement
  #rotating = false
  #timer?: ReturnType<typeof setInterval>
  #current = -1
  /** The slide a click asked for while the scroll goes there: the next click builds on it. */
  #pending?: number

  constructor(el: HTMLElement, params: Params, signal: AbortSignal) {
    this.#el = el
    this.#params = params
    this.#scroller =
      el.querySelector<HTMLElement>('[data-carousel-slides]') ?? slidesIn(el)
    const toggle = this.#toggle()
    if (params.interval > 0 && !toggle)
      throw new Error(
        'panel: carousel: a rotating carousel needs a <button data-carousel-toggle> to stop it (WCAG 2.2.2)',
      )

    // APG's names: the carousel, each slide, its position where a slide has none
    const marks = this.#marks
    const scroller = this.#scroller
    marks.default(el, 'role', 'region')
    marks.set(el, 'aria-roledescription', 'carousel')
    const slides = this.#slides()
    if (slides.some((slide) => slide instanceof HTMLLIElement))
      marks.set(scroller, 'role', 'presentation') // ARIA in HTML: `group` on an li only once its list isn't one
    slides.forEach((slide, i) => {
      marks.set(slide, 'role', 'group')
      marks.set(slide, 'aria-roledescription', 'slide')
      if (
        !slide.hasAttribute('aria-label') &&
        !slide.hasAttribute('aria-labelledby')
      )
        marks.set(
          slide,
          'aria-label',
          positionOf(params.position, i, slides.length),
        )
    })
    if (toggle && params.interval <= 0) marks.toggle(toggle, 'hidden', true)

    // The status region
    this.#status = document.createElement('div')
    this.#status.setAttribute('role', 'status')
    this.#status.setAttribute('aria-live', 'polite')
    hideVisually(this.#status)
    el.append(this.#status)

    // Buttons, and settling: scrollend, or a scroll that stopped where it's missing
    const on = { signal }
    el.addEventListener('click', (e) => this.#clicked(e), on)
    if ('onscrollend' in window)
      scroller.addEventListener('scrollend', () => this.#settled(), on)
    else {
      let quiet: ReturnType<typeof setTimeout> | undefined
      const settling = () => {
        clearTimeout(quiet)
        quiet = setTimeout(() => this.#settled(), SETTLE_MS)
      }
      scroller.addEventListener('scroll', settling, { ...on, passive: true })
      signal.addEventListener('abort', () => clearTimeout(quiet), {
        once: true,
      })
    }

    // APG: rotation pauses under the pointer, and stops for good when focus comes in
    el.addEventListener('pointerenter', () => this.#holdWhileHovered(), on)
    el.addEventListener('pointerleave', () => this.#resume(), on)
    // Keyboard focus, as APG says: a click on the toggle focuses it too, and its click decides
    const stop = (event: FocusEvent) => {
      const byKeyboard = (event.target as Element).matches(':focus-visible')
      if (this.#rotating && byKeyboard) this.#rotate(false)
    }
    el.addEventListener('focusin', stop, on)

    this.#arrived()
    if (params.interval > 0) this.#rotate(true)
    signal.addEventListener('abort', () => this.#end(), { once: true })
  }

  #slides(): HTMLElement[] {
    return [...this.#scroller.children] as HTMLElement[]
  }

  #toggle(): HTMLElement | null {
    return this.#el.querySelector('[data-carousel-toggle]')
  }

  #clicked(event: MouseEvent): void {
    const button = (event.target as Element).closest<HTMLElement>(
      '[data-carousel-prev], [data-carousel-next], [data-carousel-toggle]',
    )
    if (!button || !this.#el.contains(button)) return
    if (button.hasAttribute('data-carousel-toggle'))
      return this.#rotate(!this.#rotating)
    const by = button.hasAttribute('data-carousel-next') ? 1 : -1
    this.#go((this.#pending ?? this.#current) + by)
  }

  /** Scrolling stopped: the slide it settled on is the current one, said and told. */
  #settled(): void {
    this.#pending = undefined
    const before = this.#current
    this.#arrived()
    if (this.#current === before) return
    const slides = this.#slides()
    const slide = slides[this.#current]
    if (!slide) return

    // Its name: what aria-labelledby points to (each one's aria-label, an image's own alt, else its text), else its aria-label (the position the panel gave an unnamed one), else its position
    // shortcut: an image inside the element pointed to, and an empty aria-label there, aren't read as the accessible name reads them; compute the full name if a carousel names slides that way
    const root = slide.getRootNode() as Document | ShadowRoot // a connected slide's: the page or a shadow root
    const nameOf = (el: Element) =>
      collapsed(
        el.getAttribute('aria-label') ??
          (el instanceof HTMLImageElement ? el.alt : el.textContent),
      )
    const labelled = (slide.getAttribute('aria-labelledby') ?? '')
      .split(/\s+/)
      .map((id) => root.getElementById(id))
      .map((el) => (el ? nameOf(el) : ''))
      .filter(Boolean)
      .join(' ')
    this.#status.textContent =
      labelled ||
      slide.getAttribute('aria-label') ||
      positionOf(this.#params.position, this.#current, slides.length)
  }

  /** The slide whose start is nearest the scroller's is the current one (any direction). */
  #arrived(): void {
    const slides = this.#slides()
    const start = this.#scroller.getBoundingClientRect().left
    const gaps = slides.map((s) =>
      Math.abs(s.getBoundingClientRect().left - start),
    )
    const index = gaps.indexOf(Math.min(...gaps))
    if (index === this.#current) return
    this.#current = index
    slides.forEach((s, i) => this.#marks.toggle(s, 'data-current', i === index))
    emit(this.#el, 'carousel:change', { index })
  }

  /** To slide `index`, wrapping around; smooth unless motion is reduced. */
  #go(index: number): void {
    const slides = this.#slides()
    const at = (index + slides.length) % slides.length
    const slide = slides[at]
    if (!slide) return
    this.#pending = at
    const behavior = reducedMotion() ? 'instant' : 'smooth'
    const left = this.#scroller.scrollLeft + this.#offsetOf(slide)
    this.#scroller.scrollTo({ left, behavior })
  }

  /** Where the slide starts, from the scroller's start (any positioning, any direction). */
  #offsetOf(slide: HTMLElement): number {
    const start = this.#scroller.getBoundingClientRect().left
    return slide.getBoundingClientRect().left - start
  }

  // ---- rotation (APG): the toggle is the only thing that restarts it

  /** The status stays quiet while slides change by themselves (APG: `aria-live="off"` while rotating). */
  #rotate(on: boolean): void {
    this.#rotating = on
    clearInterval(this.#timer)
    this.#timer = on ? this.#ticking() : undefined
    this.#label(on)
    this.#status.setAttribute('aria-live', on ? 'off' : 'polite')
  }

  /** The toggle says what it will do (APG). */
  #label(rotating: boolean): void {
    const toggle = this.#toggle()
    const text = rotating ? this.#params.pause : this.#params.play
    if (toggle) this.#marks.set(toggle, 'aria-label', text)
  }

  #ticking(): ReturnType<typeof setInterval> {
    return setInterval(
      () => this.#go((this.#pending ?? this.#current) + 1),
      this.#params.interval,
    )
  }

  #holdWhileHovered(): void {
    clearInterval(this.#timer)
    this.#timer = undefined
  }

  /**
   * The pointer left: rotation goes on if it was never stopped. Focus
   * doesn't hold it here: keyboard focus already stopped it for good, and
   * a mouse click leaves focus on a button without stopping it.
   */
  #resume(): void {
    if (!this.#rotating || this.#timer !== undefined) return
    if (this.#el.matches(':hover')) return
    this.#timer = this.#ticking()
  }

  #end(): void {
    clearInterval(this.#timer)
    this.#status.remove()
    this.#marks.restore()
  }
}

/** The `position` text for the slide at `index` (from 0) of `total`. */
function positionOf(template: string, index: number, total: number): string {
  return template
    .replace('{n}', String(index + 1))
    .replace('{total}', String(total))
}

/** Without `data-carousel-slides`: the first list, else an error that says to mark them. */
function slidesIn(el: HTMLElement): HTMLElement {
  const list = el.querySelector<HTMLElement>('ul, ol')
  if (list) return list
  throw new Error(
    'panel: carousel: no slides; mark their container with data-carousel-slides',
  )
}
