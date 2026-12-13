import { expect, test } from 'bun:test'
import { animateElements } from './animate-elements'
import { runningFill } from './element'

test('calls: each is [ms, function], ms a finite number from 0; anything else throws saying how to fix', () => {
  const run = (calls: unknown) => () =>
    animateElements([], { opacity: [0, 1] }, { calls: calls as never })
  expect(run([[-1, () => {}]])).toThrow(
    'theater: animateElements: calls[0] runs at -1 ms; write a finite number of ms from 0',
  )
  expect(
    run([
      [0, () => {}],
      [Infinity, () => {}],
    ]),
  ).toThrow('theater: animateElements: calls[1] runs at Infinity ms')
  expect(run([[100, 'show']])).toThrow(
    'theater: animateElements: calls[0] is [ms, function]; its second item is a string',
  )
})

test("calls with iterations other than 1 throws: a call has no single time in a repeat; animate's sequences repeat theirs", () => {
  expect(() =>
    animateElements(
      [],
      { opacity: [0, 1] },
      {
        iterations: 3,
        // @ts-expect-error — calls runs once: iterations is 1 with them
        calls: [[100, () => {}]],
      },
    ),
  ).toThrow(
    'theater: animateElements: calls runs each function once, and iterations is 3; for calls on every time through, use animate with a sequence',
  )
  expect(() =>
    animateElements(
      [],
      { opacity: [0, 1] },
      { iterations: 1, calls: [[100, () => {}]] },
    ),
  ).toThrow('elements animate on the page') // past this check: here, with no page, listOf's own error
})

test("fill: one of WAAPI's four values; anything else throws saying them, instead of quietly not holding the first frame", () => {
  expect(() => runningFill('backward' as never)).toThrow(
    "theater: fill is \"backward\"; write 'none', 'backwards', 'forwards' or 'both'",
  )
  expect(runningFill('backwards')).toBe('both')
  expect(runningFill(undefined)).toBe('forwards')
})
