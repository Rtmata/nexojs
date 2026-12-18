import { panel } from '../panel'
import { number } from '../params'
import { after } from './after'
import { Marks } from './marks'
import { collapsed } from './text'

/**
 * Tooltip (WAI-ARIA APG Tooltip) as the platform writes it: an interest
 * invoker and a hint popover (Open UI interest invokers).
 *
 *   <button interestfor="tip">ⓘ</button>
 *   <div id="tip" popover="hint" data-panel="tooltip">Released in 1987</div>
 *
 * GAP BRIDGE `interestfor` (Chrome 142+ only) and `popover="hint"`
 * (Chrome 151, Firefox 153, Safari 27.3; 2026-12): where
 * `interestForElement` exists the panel does nothing. Elsewhere it does
 * what the explainer says the platform does: interest after `start` ms
 * (500: `interest-delay: normal` measured in Chromium 156; the explainer's
 * 250 is outdated) of hover or focus on the invoker, kept while the
 * pointer or focus is on the invoker or the tooltip (WCAG 1.4.13
 * hoverable), lost `end` ms (250, measured the same way) after leaving
 * both, Escape loses it at once; `interest` / `loseinterest` fire on the tooltip with `source`.
 * Remove the timing when every engine ships interest invokers.
 *
 * The ARIA is written in every engine, the platform's own mapping not
 * reaching screen readers consistently yet: a plain-text hint describes
 * its invoker (`aria-describedby`); a rich one (links, buttons, headings)
 * is `aria-details` with `aria-expanded` (true while open) when its
 * invoker also opens it on activation (`commandfor`, `popovertarget`),
 * else, the invoker doing something else (a link, a button with its own
 * action), `role=tooltip` and `aria-describedby`, never expanded. A hint
 * that only repeats its invoker's name adds nothing.
 *
 * Without JS (where the platform lacks them) the tooltip stays hidden:
 * never put what's essential only in a tooltip.
 */
export const tooltip = panel({
  params: { start: number(500), end: number(250) },
  connect(el, delays, { signal }) {
    const invokers = invokersOf(el)
    if (invokers.length === 0)
      throw new Error(
        `panel: tooltip: <${el.localName} id="${el.id}" data-panel="tooltip"> has no <button interestfor="${el.id || '…'}"> pointing at it`,
      )
    if (!el.hasAttribute('popover'))
      throw new Error(
        `panel: tooltip: <${el.localName} id="${el.id}" data-panel="tooltip"> needs the popover attribute (popover="hint")`,
      )

    // The ARIA, for each invoker
    const marks = new Marks()
    signal.addEventListener('abort', () => marks.restore(), { once: true })
    const rich = el.querySelector(RICH) !== null
    const expanding: Element[] = []
    for (const invoker of invokers) {
      if (repeatsName(el, invoker)) continue
      if (rich && opensOnActivation(invoker, el)) {
        marks.default(invoker, 'aria-details', el.id)
        marks.default(invoker, 'aria-expanded', 'false')
        expanding.push(invoker)
        continue
      }
      if (rich) marks.default(el, 'role', 'tooltip')
      marks.default(invoker, 'aria-describedby', el.id)
    }

    // Expanded while open, on the invoker that opened it
    const toggled = (event: ToggleEvent) => {
      const { source } = event as ToggleEvent & { source: Element | null } // ToggleEvent.source: not in TypeScript's DOM types yet
      const open = event.newState === 'open'
      for (const invoker of expanding)
        marks.set(invoker, 'aria-expanded', String(open && invoker === source))
    }
    const tip = el as HTMLElement // a popover: an HTML element
    if (expanding.length > 0)
      tip.addEventListener('toggle', toggled, { signal })

    // Where hint is unknown it is manual: nothing closes it once a click or a tap opened it, with no interest to lose
    // So that opening alone is auto (light dismiss), set before the popover opens: set while open, it would close
    // Its own type comes back once it closes, or at once if the click didn't open it (cancelled, or a hide); hover and focus keep it as it was, so they close no menu
    if (!hasHint()) {
      const ownType = tip.getAttribute('popover')!
      const backToOwnType = () => {
        if (!tip.matches(':popover-open')) marks.set(tip, 'popover', ownType)
      }
      const asAuto = () => {
        if (tip.matches(':popover-open')) return
        marks.set(tip, 'popover', 'auto')
        after(backToOwnType, signal) // after the click's own activation, which opens it
      }
      const activators = invokers.filter((invoker) =>
        opensOnActivation(invoker, el),
      )
      for (const invoker of activators)
        invoker.addEventListener('click', asAuto, { signal })
      tip.addEventListener(
        'toggle',
        (event) => {
          if (event.newState === 'closed') backToOwnType()
        },
        { signal },
      )
    }

    if (hasInterest()) return
    new Interest(tip, delays, signal)
  },
})

export function hasInterest(): boolean {
  return 'interestForElement' in HTMLButtonElement.prototype
}

/** `popover` reports the state the browser uses: `manual` where it doesn't know `hint`. */
function hasHint(): boolean {
  const probe = document.createElement('div')
  probe.popover = 'hint'
  return probe.popover === 'hint'
}

/** What makes a hint rich (the explainer): anything beyond text and images. */
const RICH =
  'a, button, input, select, textarea, h1, h2, h3, h4, h5, h6, [tabindex], [role]'

/** The invoker also opens the hint when activated (a toggletip). */
function opensOnActivation(invoker: Element, tip: Element): boolean {
  return (
    invoker.getAttribute('commandfor') === tip.id ||
    invoker.getAttribute('popovertarget') === tip.id
  )
}

/**
 * The hint says only the invoker's name (an icon button "Bold" and its
 * hint "Bold"): described by it, the name would be read twice.
 * shortcut: the name is `aria-label`, else the text; `aria-labelledby`
 * and `title` aren't read. Compute the full accessible name if a hint
 * named that way repeats it.
 */
function repeatsName(tip: Element, invoker: Element): boolean {
  const name = invoker.getAttribute('aria-label') ?? invoker.textContent
  return collapsed(tip.textContent) === collapsed(name)
}

/** The interest timing where the platform has no interest invokers. */
class Interest {
  readonly #tip: HTMLElement
  readonly #delays: { start: number; end: number }
  #timer?: ReturnType<typeof setTimeout>
  #source?: HTMLElement

  constructor(
    tip: HTMLElement,
    delays: { start: number; end: number },
    signal: AbortSignal,
  ) {
    this.#tip = tip
    this.#delays = delays
    for (const invoker of this.#invokers()) this.#listenInvoker(invoker, signal)
    this.#listenTip(signal)
    signal.addEventListener('abort', () => this.#lose(), { once: true })
  }

  #invokers(): HTMLElement[] {
    return invokersOf(this.#tip)
  }

  #listenInvoker(invoker: HTMLElement, signal: AbortSignal): void {
    const on = { signal }
    const enter = (e: PointerEvent) => {
      if (canHover(e)) this.#showSoon(invoker)
    }
    const leave = (e: PointerEvent) => {
      if (canHover(e)) this.#loseSoon()
    }
    invoker.addEventListener('pointerenter', enter, on)
    invoker.addEventListener('pointerleave', leave, on)
    invoker.addEventListener('focusin', () => this.#showSoon(invoker), on)
    invoker.addEventListener('focusout', () => this.#loseSoon(), on)
  }

  #listenTip(signal: AbortSignal): void {
    const on = { signal }
    const tip = this.#tip
    tip.addEventListener('toggle', (e) => this.#toggled(e), on)
    tip.addEventListener('pointerenter', () => this.#keep(), on)
    tip.addEventListener('focusin', () => this.#keep(), on)
    tip.addEventListener('pointerleave', () => this.#loseSoon(), on)
    tip.addEventListener('focusout', () => this.#loseSoon(), on)
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') this.#lose()
    }
    document.addEventListener('keydown', escape, on)
  }

  /** Interest on an invoker: shown after `start` ms, unless it already shows for it. */
  #showSoon(invoker: HTMLElement): void {
    clearTimeout(this.#timer)
    if (this.#isOpen() && this.#source === invoker) return
    this.#timer = setTimeout(() => this.#show(invoker), this.#delays.start)
  }

  /** On the tooltip itself: interest stays (WCAG 1.4.13 hoverable). */
  #keep(): void {
    if (this.#isOpen()) clearTimeout(this.#timer)
  }

  /** Leaving the invoker or the tooltip: lost unless the other one has it within `end` ms. */
  #loseSoon(): void {
    clearTimeout(this.#timer)
    this.#timer = setTimeout(() => {
      if (!this.#stillWanted()) this.#lose()
    }, this.#delays.end)
  }

  #stillWanted(): boolean {
    const here = [this.#tip, ...this.#invokers()]
    return here.some(
      (el) => el.matches(':hover') || el.matches(':focus-within'),
    )
  }

  #show(invoker: HTMLElement): void {
    if (this.#isOpen()) this.#lose()
    this.#source = invoker
    ;(this.#tip.showPopover as (o?: { source: Element }) => void)({
      source: invoker,
    })
    this.#fire('interest')
  }

  /** Lost at once. */
  #lose(): void {
    clearTimeout(this.#timer)
    if (this.#isOpen()) this.#tip.hidePopover()
    this.#afterClosed()
  }

  /** Closed by the platform itself (light dismiss, its own Escape): interest is lost the same way. */
  #toggled(event: ToggleEvent): void {
    if (event.newState === 'closed' && !this.#isOpen()) this.#afterClosed()
  }

  /** Closed: `loseinterest` once, for the invoker that had it. */
  #afterClosed(): void {
    if (!this.#source) return
    this.#fire('loseinterest')
    this.#source = undefined
  }

  /** The platform's own events, with `source` as `InterestEvent` has it. */
  #fire(type: string): void {
    this.#tip.dispatchEvent(
      Object.assign(new Event(type), { source: this.#source }),
    )
  }

  #isOpen(): boolean {
    return this.#tip.matches(':popover-open')
  }
}

/** Touch has no hover (a tap focuses the invoker, and focus shows interest); a mouse and a pen do. */
function canHover(event: PointerEvent): boolean {
  return event.pointerType !== 'touch'
}

/** The buttons whose `interestfor` names this tooltip. */
function invokersOf(tip: Element): HTMLElement[] {
  if (!tip.id) return []
  const id = CSS.escape(tip.id)
  return [...document.querySelectorAll<HTMLElement>(`[interestfor="${id}"]`)]
}
