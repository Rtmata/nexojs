import { EXITING } from '../../settle/settle'
import { emit, panel } from '../panel'
import { number, string } from '../params'
import { topModal } from './close-top'
import { INTERACTIVE } from '../../focus/focusable'
import { Marks } from './marks'
import { collapsed } from './text'
import { animationsDone } from './motion'

declare global {
  interface GlobalEventHandlersEventMap {
    /** A message gone: its own text, and whether it was closed or timed out. */
    'toast:dismiss': CustomEvent<{ text: string; reason: 'close' | 'timeout' }>
  }
}

/**
 * Toast: a messages region that exists from the first render
 * (Roselli: a live region added later is often not announced), whose
 * children are the messages, added by the app or by bridge
 * (`data-bridge-swap="append"`). A message the server rendered is layer 0.
 *
 *   <div data-panel="toast" role="log" aria-label="Notices"><p>Saved</p></div>
 *
 * `role="log"` (the default) for ordered, polite messages; `role="alert"`
 * for an urgent region. Messages stay until closed (WCAG 2.2.1): the panel
 * gives each one a close button (`data-toast-dismiss`, named by the `close`
 * param). With `duration`, a message without controls of its own leaves
 * by itself, paused while hovered or focused and while the window isn't
 * (Radix). `key` (F8) moves focus to the region in use (`toastRegion()`);
 * closing the last message from there brings focus back where the key
 * found it. Where the platform has `ariaNotify`, a new message is
 * announced by its visible text alone, no control's name (the region would
 * read them), plus the `actions` param ('Actions available') when it has
 * controls of its own; so the region is `aria-live="off"` meanwhile;
 * elsewhere the region announces it. Placing it is CSS (`position: fixed`); never
 * `display: none` it. `toast:dismiss` carries `{ text, reason }` (`close`
 * or `timeout`).
 */
export const toast = panel({
  params: {
    duration: number(0),
    close: string('Close'),
    actions: string('Actions available'),
    key: string('F8'),
  },
  connect: (el, params, { signal }) =>
    new Toasts(el as HTMLElement, params, signal),
})

/**
 * Where a message goes now: the region inside the top-most open modal
 * dialog (outside it everything is inert), else the page's own.
 */
export function toastRegion(): HTMLElement | null {
  const regions = [
    ...document.querySelectorAll<HTMLElement>('[data-panel~="toast"]'),
  ]
  const top = topModal()
  if (top) return regions.find((r) => r.closest('dialog') === top) ?? null
  return regions.find((r) => !r.closest('dialog')) ?? null
}

interface Params {
  duration: number
  close: string
  actions: string
  key: string
}

/** `ariaNotify` (Chrome 136, Firefox 157; not in TypeScript's DOM types yet). */
type Notifying = HTMLElement & {
  ariaNotify(text: string, options: { priority: 'normal' | 'high' }): void
}

/** What holds the countdowns: the pointer on the region, focus in it, or the window out of focus. */
type PauseReason = 'pointer' | 'focus' | 'window'

class Toasts {
  readonly #el: HTMLElement
  readonly #params: Params
  readonly #signal: AbortSignal
  readonly #marks = new Marks()
  /** Each timed message's countdown. */
  readonly #countdowns = new Map<Element, Countdown>()
  /** Each message's close button, made by the panel. */
  readonly #closeButtons = new Map<Element, HTMLElement>()
  #paused: Record<PauseReason, boolean> = {
    pointer: false,
    focus: false,
    window: false,
  }
  readonly #leaving = new Set<Element>()
  /** Where focus was when the key brought it to the region. */
  #focusBeforeKey?: HTMLElement
  /** New messages are announced with `ariaNotify`, the region quiet. */
  readonly #notifies = 'ariaNotify' in Element.prototype

  constructor(el: HTMLElement, params: Params, signal: AbortSignal) {
    this.#el = el
    this.#params = params
    this.#signal = signal
    if (el instanceof HTMLUListElement || el instanceof HTMLOListElement)
      throw new Error(
        `panel: toast: data-panel="toast" goes on a <div> or <section>, not <${el.localName}>: ARIA lets no list be a log or an alert`,
      )
    this.#marks.default(el, 'role', 'log')
    if (this.#notifies) this.#marks.set(el, 'aria-live', 'off')
    this.#paused.window = !document.hasFocus()
    for (const message of el.children) this.#arrived(message as HTMLElement)

    // Messages that come and go
    const observer = new MutationObserver((records) => {
      for (const record of records) this.#changed(record)
    })
    observer.observe(el, { childList: true })
    signal.addEventListener('abort', () => observer.disconnect(), {
      once: true,
    })

    // Pauses: hovered, focused, or the window not; the key works from anywhere (Radix)
    const on = { signal }
    el.addEventListener('click', (e) => this.#clicked(e), on)
    el.addEventListener(
      'pointerenter',
      () => this.#setPaused('pointer', true),
      on,
    )
    el.addEventListener(
      'pointerleave',
      () => this.#setPaused('pointer', false),
      on,
    )
    el.addEventListener('focusin', () => this.#setPaused('focus', true), on)
    el.addEventListener('focusout', (e) => this.#left(e), on)
    addEventListener('blur', () => this.#setPaused('window', true), on)
    addEventListener('focus', () => this.#setPaused('window', false), on)
    document.addEventListener('keydown', (e) => this.#key(e), on)

    signal.addEventListener('abort', () => this.#end(), { once: true })
  }

  /** A message: its close button, and its countdown when it has no controls of its own. */
  #arrived(message: HTMLElement): void {
    const timed =
      this.#params.duration > 0 && !message.querySelector(INTERACTIVE)
    message.append(this.#closeButton(message))
    if (!timed) return
    const countdown = new Countdown(this.#params.duration, () =>
      this.#dismiss(message, 'timeout'),
    )
    this.#countdowns.set(message, countdown)
    if (!this.#isPaused()) countdown.run()
  }

  /**
   * New ones arrive and are announced; gone ones are forgotten. One moved
   * inside the region (reordered: removed and added again) is the same
   * message, kept as it is and not announced again.
   */
  #changed(record: MutationRecord): void {
    for (const node of record.removedNodes)
      if (node.parentNode !== this.#el) this.#forget(node)
    for (const node of record.addedNodes) {
      if (!(node instanceof HTMLElement) || this.#closeButtons.has(node))
        continue
      this.#arrived(node)
      if (this.#notifies) this.#notify(node)
    }
  }

  /**
   * Its visible text only: a link's text is part of it, a button's name or
   * what a closed `<details>` or `[hidden]` hides is not. With controls of
   * its own (links too), the `actions` text says they are there. As urgent
   * as the region: `alert` interrupts.
   */
  #notify(message: HTMLElement): void {
    const urgent = this.#el.getAttribute('role') === 'alert'
    const priority = urgent ? 'high' : 'normal'
    const copy = message.cloneNode(true) as HTMLElement
    const controls = [...copy.querySelectorAll(INTERACTIVE)]
    const unsaid = copy.querySelectorAll(
      'details:not([open]), [hidden], :is(' + INTERACTIVE + '):not(a, area)',
    )
    for (const el of unsaid) el.remove()
    const text = collapsed(copy.textContent)
    const hasActions = controls.some((c) => !c.matches('[data-toast-dismiss]'))
    const said = hasActions ? `${text} ${this.#params.actions}` : text
    ;(this.#el as Notifying).ariaNotify(said, { priority })
  }

  /**
   * A message taken away (by the app, bridge, or its own dismissal): no
   * timeout is told, and nothing of it is kept, the close button the panel
   * gave it included. If it comes back, it arrives as a new one.
   */
  #forget(node: Node): void {
    if (!(node instanceof Element)) return
    this.#countdowns.get(node)?.stop()
    this.#countdowns.delete(node)
    this.#closeButtons.get(node)?.remove()
    this.#closeButtons.delete(node)
    this.#leaving.delete(node)
    this.#marks.restore(node)
  }

  #closeButton(message: HTMLElement): HTMLButtonElement {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = '×'
    button.setAttribute('aria-label', this.#params.close)
    button.setAttribute('data-toast-dismiss', '')
    this.#closeButtons.set(message, button)
    return button
  }

  #clicked(event: MouseEvent): void {
    const button = (event.target as Element).closest('[data-toast-dismiss]')
    const message = button?.parentElement
    if (message?.parentElement === this.#el) this.#dismiss(message, 'close')
  }

  /** Gone, after its exit animation (`[data-exiting]`, at most 4 s); focus stays in the region. */
  async #dismiss(
    message: HTMLElement,
    reason: 'close' | 'timeout',
  ): Promise<void> {
    if (this.#leaving.has(message)) return
    this.#leaving.add(message)
    this.#countdowns.get(message)?.stop()
    this.#countdowns.delete(message)
    if (message.contains(document.activeElement)) this.#keepFocus(message)
    this.#marks.toggle(message, EXITING, true) // the one leaving mark, as omino and bridge
    await animationsDone(message)
    this.#gone(message, reason)
  }

  /** Unless the panel ended meanwhile: removed and announced. */
  #gone(message: HTMLElement, reason: 'close' | 'timeout'): void {
    if (this.#signal.aborted) return
    const text = messageText(message)
    message.remove()
    emit(this.#el, 'toast:dismiss', { text, reason })
  }

  /**
   * Focus moves to the next message's close button, else the previous
   * one's; with no message left, back where the key found it, else the
   * region.
   */
  #keepFocus(message: HTMLElement): void {
    const near = message.nextElementSibling ?? message.previousElementSibling
    const button = near?.querySelector<HTMLElement>('[data-toast-dismiss]')
    if (button) return button.focus()
    if (this.#focusBeforeKey?.isConnected) return this.#focusBeforeKey.focus()
    this.#marks.default(this.#el, 'tabindex', '-1')
    this.#el.focus()
  }

  /** Focus gone from the region: no longer paused for it, and the visit the key opened is over. */
  #left(event: FocusEvent): void {
    if (this.#el.contains(event.relatedTarget as Node | null)) return
    this.#setPaused('focus', false)
    this.#focusBeforeKey = undefined
  }

  #setPaused(why: PauseReason, isHolding: boolean): void {
    this.#paused[why] = isHolding
    for (const countdown of this.#countdowns.values()) {
      if (this.#isPaused()) countdown.pause()
      else countdown.run()
    }
  }

  #isPaused(): boolean {
    return Object.values(this.#paused).some(Boolean)
  }

  /** The key reaches the region in use: the top modal's, else the page's. */
  #key(event: KeyboardEvent): void {
    if (event.key !== this.#params.key || toastRegion() !== this.#el) return
    event.preventDefault()
    const from = document.activeElement
    if (from instanceof HTMLElement && !this.#el.contains(from))
      this.#focusBeforeKey = from
    this.#marks.default(this.#el, 'tabindex', '-1')
    this.#el.focus()
  }

  /** A close button holding focus leaves: focus goes to the region, not to <body>. */
  #end(): void {
    for (const countdown of this.#countdowns.values()) countdown.stop()
    const buttons = [...this.#closeButtons.values()]
    const focused = buttons.some((b) => b.contains(document.activeElement))
    for (const button of buttons) button.remove()
    this.#marks.restore()
    // After restoring, and directly, not through marks: a tabindex marks took back would drop this focus
    if (!focused) return
    this.#el.tabIndex = -1
    this.#el.focus()
  }
}

/** A timeout that can wait: what's left is kept while it is paused. */
class Countdown {
  readonly #done: () => void
  #left: number
  #started = 0
  #timer?: ReturnType<typeof setTimeout>

  constructor(duration: number, done: () => void) {
    this.#done = done
    this.#left = duration
  }

  run(): void {
    if (this.#timer !== undefined) return
    this.#started = performance.now()
    this.#timer = setTimeout(this.#done, this.#left)
  }

  pause(): void {
    if (this.#timer === undefined) return
    this.stop()
    this.#left -= performance.now() - this.#started
  }

  stop(): void {
    clearTimeout(this.#timer)
    this.#timer = undefined
  }
}

/** The message's own text, without its close button's. */
function messageText(message: HTMLElement): string {
  const copy = message.cloneNode(true) as HTMLElement
  copy.querySelector('[data-toast-dismiss]')?.remove()
  return (copy.textContent ?? '').trim()
}
