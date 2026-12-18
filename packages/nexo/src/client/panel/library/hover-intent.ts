import { emit, panel } from '../panel'
import { number } from '../params'
import { Marks } from './marks'

declare global {
  interface GlobalEventHandlersEventMap {
    'hover-intent:enter': CustomEvent<null>
    'hover-intent:leave': CustomEvent<null>
  }
}

/**
 * Hover intent: a mouse that stays `start` ms means it, one that leaves
 * for `end` ms means it's gone (the platform's words: CSS
 * `interest-delay-start` / `-end`). The defaults, 250 and 150 ms, are
 * what Open UI's interest-invokers explainer gave; Chromium's own
 * `interest-delay: normal` is longer (500 and 250 ms, measured in
 * Chromium 156; see tooltip), so pass those for the platform's pace.
 * Mouse only: touch and pen hovers don't count. `data-intent` while it
 * holds; events `hover-intent:enter` / `hover-intent:leave`. Open UI's
 * `interestfor` (Chrome 142 only) is the native way when it's about
 * showing a popover.
 */
export const hoverIntent = panel({
  params: { start: number(250), end: number(150) },
  connect: (el, delays, { signal }) => new HoverIntent(el, delays, signal),
  events: {
    pointerenter: (e, ctx) => {
      if (e.pointerType === 'mouse') ctx.entered()
    },
    pointerleave: (e, ctx) => {
      if (e.pointerType === 'mouse') ctx.left()
    },
  },
})

class HoverIntent {
  readonly #el: Element
  readonly #delays: { start: number; end: number }
  readonly #marks = new Marks()
  #timer?: ReturnType<typeof setTimeout>
  #active = false

  constructor(
    el: Element,
    delays: { start: number; end: number },
    signal: AbortSignal,
  ) {
    this.#el = el
    this.#delays = delays
    signal.addEventListener('abort', () => this.#end(), { once: true })
  }

  entered(): void {
    this.#wait(this.#delays.start, true)
  }

  left(): void {
    this.#wait(this.#delays.end, false)
  }

  /** Each change waits its delay; a change back meanwhile calls it off. */
  #wait(ms: number, active: boolean): void {
    clearTimeout(this.#timer)
    if (this.#active === active) return
    this.#timer = setTimeout(() => this.#become(active), ms)
  }

  #become(active: boolean): void {
    this.#active = active
    this.#marks.toggle(this.#el, 'data-intent', active)
    emit(this.#el, active ? 'hover-intent:enter' : 'hover-intent:leave', null)
  }

  #end(): void {
    clearTimeout(this.#timer)
    this.#marks.restore()
  }
}
