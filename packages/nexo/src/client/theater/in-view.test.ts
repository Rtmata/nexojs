import { expect, test } from 'bun:test'
import { inView, Visits } from './in-view'

/** What Visits reads of an observer entry. */
const entry = (inside: boolean) =>
  ({
    isIntersecting: inside,
    intersectionRatio: inside ? 1 : 0,
  }) as IntersectionObserverEntry

test('once: leave and enter in one batch start no second visit', () => {
  let visits = 0
  const once = new Visits(
    () => void visits++,
    0,
    () => {},
    true,
  )
  for (const seen of [true, false, true]) once.seen(entry(seen))
  expect(visits).toBe(1)
})

test('without once, each entering is a visit', () => {
  let visits = 0
  const every = new Visits(() => void visits++, 0)
  for (const seen of [true, false, true]) every.seen(entry(seen))
  expect(visits).toBe(2)
})

test('entries of a batch that arrive after the watch stopped open no visit', () => {
  const stop = new AbortController()
  const opened: AbortSignal[] = []
  const observers: {
    callback: (entries: IntersectionObserverEntry[]) => void
  }[] = []
  const original = globalThis.IntersectionObserver
  const originalElement = globalThis.Element
  globalThis.Element = class {} as unknown as typeof Element // no page here: stand-ins for two elements
  const elements = [new Element(), new Element()]
  globalThis.IntersectionObserver = class {
    constructor(callback: (entries: IntersectionObserverEntry[]) => void) {
      observers.push({ callback })
    }
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof IntersectionObserver
  try {
    inView(
      elements,
      (_, { signal }) => {
        opened.push(signal)
        stop.abort() // the first visit stops everything
      },
      { signal: stop.signal },
    )
    const seen = (target: Element) =>
      ({ ...entry(true), target }) as IntersectionObserverEntry
    observers[0]!.callback(elements.map(seen))
  } finally {
    globalThis.IntersectionObserver = original
    globalThis.Element = originalElement
  }
  expect(opened.map((signal) => signal.aborted)).toEqual([true])
})
