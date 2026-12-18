import { reducedMotion } from '../../motion/reduce'
import { speedOf } from '../../motion/speed'
import { emit, panel } from '../panel'
import { number, string } from '../params'
import { graphemes, speakingText } from './motion'

declare global {
  interface GlobalEventHandlersEventMap {
    'decode:done': CustomEvent<null>
  }
}

/**
 * Decode: the text starts scrambled and settles left to right over
 * `duration` ms, scrambling with `charset` (not empty); whitespace stays
 * whitespace, the markup's line breaks and indents too. The whole content
 * stays readable by assistive technology; with reduced motion it's shown
 * at once. `decode:done` at the end.
 */
export const decode = panel({
  params: {
    duration: number(800),
    charset: string('ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#%&*'),
  },
  connect(el, params, { signal }) {
    if (!params.charset)
      throw new Error(
        'panel: decode: data-decode-charset must not be empty: it is what the text scrambles with',
      )
    if (reducedMotion()) return emit(el, 'decode:done', null)
    const duration = params.duration / speedOf(el) // the page speed, as every animation below it
    new Decode(el as HTMLElement, { ...params, duration }, signal)
  },
})

class Decode {
  readonly #el: HTMLElement
  readonly #params: { duration: number; charset: string }
  readonly #units: string[]
  readonly #shown: HTMLElement
  readonly #restore: () => void
  readonly #started = performance.now()
  #frame = 0

  constructor(
    el: HTMLElement,
    params: { duration: number; charset: string },
    signal: AbortSignal,
  ) {
    this.#el = el
    this.#params = params
    const { text, shown, restore } = speakingText(el)
    this.#units = graphemes(text)
    this.#shown = shown
    this.#restore = restore
    this.#frame = requestAnimationFrame((now) => this.#draw(now))
    signal.addEventListener('abort', () => this.#stop(), { once: true })
  }

  #draw(now: number): void {
    const { duration, charset } = this.#params
    const progress = Math.min(1, (now - this.#started) / duration)
    this.#shown.textContent = scrambled(this.#units, progress, charset)
    if (progress < 1) this.#frame = requestAnimationFrame((t) => this.#draw(t))
    else this.#finish()
  }

  #finish(): void {
    this.#stop()
    emit(this.#el, 'decode:done', null)
  }

  #stop(): void {
    cancelAnimationFrame(this.#frame)
    this.#restore()
  }
}

/** The first `progress` of the characters settled, the rest random from `charset`; whitespace stays. */
function scrambled(units: string[], progress: number, charset: string): string {
  const settled = Math.floor(units.length * progress)
  const random = () => charset[Math.floor(Math.random() * charset.length)]
  return units
    .map((c, i) => (i < settled || /\s/.test(c) ? c : random()))
    .join('')
}
