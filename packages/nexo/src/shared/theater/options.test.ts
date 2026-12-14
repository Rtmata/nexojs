import { expect, test } from 'bun:test'
import {
  curveOf,
  delayOf,
  durationOf,
  iterationsOf,
  repeatDelayOf,
} from './options'

test('a NaN or negative duration or iterations throws a TypeError, as WAAPI does', () => {
  for (const duration of [NaN, -1]) {
    expect(() => durationOf({ duration })).toThrow(TypeError)
    expect(() => curveOf({ duration }, 1)).toThrow(TypeError)
  }
  for (const iterations of [NaN, -1]) {
    expect(() => iterationsOf({ iterations })).toThrow(TypeError)
  }
  expect(iterationsOf({ iterations: Infinity })).toBe(Infinity)
  expect(durationOf({})).toBe(300)
})

test('a delay must be finite; a negative one is fine (it starts partway)', () => {
  expect(() => delayOf({ delay: NaN })).toThrow(TypeError)
  expect(() => delayOf({ delay: Infinity })).toThrow(TypeError)
  expect(() => delayOf({ delay: () => NaN })).toThrow(TypeError)
  expect(delayOf({ delay: -100 })).toBe(-100)
})

test('a negative or NaN duration says what it takes', () => {
  for (const duration of [-1, NaN]) {
    expect(() => curveOf({ duration }, 1)).toThrow(
      'theater: duration must be a non-negative number',
    )
  }
})

test('a repeatDelay is a finite number of ms, 0 or more; none by default', () => {
  for (const repeatDelay of [NaN, -1, Infinity]) {
    expect(() => repeatDelayOf({ repeatDelay })).toThrow(
      `theater: repeatDelay must be a finite number of ms, 0 or more, got ${repeatDelay}`,
    )
  }
  expect(repeatDelayOf({})).toBe(0)
  expect(repeatDelayOf({ repeatDelay: 250 })).toBe(250)
})

test('a spring with a duration beside it says where the duration goes', () => {
  expect(() => curveOf({ spring: { bounce: 0.3 }, duration: 600 }, 1)).toThrow(
    "theater: give a spring's duration inside it, spring: { duration }, not beside it",
  )
})
