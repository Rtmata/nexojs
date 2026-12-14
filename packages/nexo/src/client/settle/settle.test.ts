import { expect, test } from 'bun:test'
import { fallbackFor, FIXED_WAIT_MS } from './settle'

/** An animation as fallbackFor reads it: its end, where it is, how fast it plays. */
function running(endTime: number, currentTime: number, playbackRate = 1) {
  const effect = { getComputedTiming: () => ({ endTime }) }
  return { effect, currentTime, playbackRate } as unknown as Animation
}

test('the time left is real time: a reversed animation goes back to its start, a slower one takes longer', () => {
  expect(fallbackFor([running(2000, 1900, -1)])).toBe(1900 + 500)
  expect(fallbackFor([running(2000, 1000, 0.5)])).toBe(2000 + 500)
  expect(fallbackFor([running(2000, 1000, 0)])).toBe(FIXED_WAIT_MS)
})

test('capped, a long animation is let go after the fixed wait; uncapped, at its end', () => {
  expect(fallbackFor([running(10_000, 0)])).toBe(FIXED_WAIT_MS)
  expect(fallbackFor([running(10_000, 0)], { capped: false })).toBe(10_500)
  expect(fallbackFor([running(Infinity, 0)], { capped: false })).toBe(
    FIXED_WAIT_MS,
  )
})
