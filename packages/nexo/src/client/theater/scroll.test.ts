import { test } from 'bun:test'
import type { ScrollOptions } from './scroll'

test('ScrollOptions: a view takes no source, and a range belongs to a view', () => {
  const typed = (el: Element, signal: AbortSignal) => {
    const view: ScrollOptions = { subject: el, rangeStart: 'entry 0%', signal }
    const page: ScrollOptions = { source: el, axis: 'x', signal }
    // @ts-expect-error a view follows its subject's own scroller
    const both: ScrollOptions = { subject: el, source: el, signal }
    // @ts-expect-error a range is a view's: without a subject there is none
    const ranged: ScrollOptions = { source: el, rangeEnd: 'cover 50%', signal }
    return [view, page, both, ranged]
  }
  void typed
})
