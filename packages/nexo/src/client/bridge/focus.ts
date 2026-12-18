import {
  focusArrived,
  focusAutofocus,
  giveFocus,
  keepFocus,
} from '../focus/focus'
import { segmentIn } from './attributes'

/**
 * Where the focus goes after a swap (`data-bridge-focus`, inherited like
 * every attribute): `auto` (the default), `keep`, `autofocus`, `target`,
 * `none`, or the name of a segment.
 */
export type Focus =
  'auto' | 'keep' | 'autofocus' | 'target' | 'none' | { segment: string }

const WORDS = ['auto', 'keep', 'autofocus', 'target', 'none'] as const

/** The attribute's value as a rule; anything that is not one of the words names a segment. */
export function focusOf(value: string | null): Focus {
  if (value === null) return 'auto'
  const word = value.trim()
  if ((WORDS as readonly string[]).includes(word)) return word as Focus
  return { segment: word }
}

/**
 * Moves the focus once the new content is in. `auto` is the chain every
 * Nexo module shares (`focusArrived`: the `#hash`'s element, else the focus
 * kept, else `autofocus`, else the new content if the focus was lost); the
 * other rules pick one step of it, or a segment. Nothing scrolls: that
 * was decided before.
 */
export class FocusMove {
  readonly #rule: Focus
  readonly #hash: string

  constructor(rule: Focus, hash: string) {
    this.#rule = rule
    this.#hash = hash
  }

  /** `elements`: what is new; `before`: what had the focus before the swap. */
  after(elements: Element[], before: Element | null): void {
    const rule = this.#rule
    const hash = this.#hash
    if (rule === 'none') return
    if (rule === 'auto') return focusArrived({ elements, before, hash })
    if (rule === 'keep') return void keepFocus(before)
    if (rule === 'autofocus') return void focusAutofocus(elements)
    if (rule === 'target') return void giveFocus(elements[0])
    if (!giveFocus(segmentIn(document, rule.segment))) noSegment(rule.segment)
  }
}

/** Markup that names a segment the page doesn't have: reported. */
function noSegment(name: string): void {
  reportError(new Error(`bridge: data-bridge-focus names no segment "${name}"`))
}
