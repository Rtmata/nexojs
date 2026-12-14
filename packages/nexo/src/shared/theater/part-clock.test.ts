import { describe, expect, test } from 'bun:test'
import { fromCss } from './easing/css'
import {
  activeLength,
  compose,
  cssOf,
  forwardPasses,
  restingTiming,
  runClock,
  scaled,
  steady,
  valueAt,
  type Run,
} from './part-clock'

const run = (over: Partial<Run>): Run => ({
  start: 0,
  length: 100,
  iterations: 1,
  direction: 'normal',
  repeatDelay: 0,
  ...over,
})

describe('runClock', () => {
  test('holds the first state before the start and the last after the end', () => {
    const clock = runClock(run({ start: 100, length: 200 }), 500)
    expect(valueAt(clock, 0)).toBe(0)
    expect(valueAt(clock, 100)).toBe(0)
    expect(valueAt(clock, 200)).toBe(0.5)
    expect(valueAt(clock, 300)).toBe(1)
    expect(valueAt(clock, 500)).toBe(1)
  })

  test('normal iterations jump back to the start between them; the end stays at 1', () => {
    const clock = runClock(run({ iterations: 2 }), 200)
    expect(valueAt(clock, 100, 'left')).toBe(1)
    expect(valueAt(clock, 100)).toBe(0) // the next iteration has begun
    expect(valueAt(clock, 150)).toBe(0.5)
    expect(valueAt(clock, 200)).toBe(1)
  })

  test('alternate goes back down; alternate-reverse starts at the end; reverse runs backwards', () => {
    const alternate = runClock(
      run({ iterations: 2, direction: 'alternate' }),
      200,
    )
    expect([50, 100, 150, 200].map((t) => valueAt(alternate, t))).toEqual([
      0.5, 1, 0.5, 0,
    ])
    const backAndForth = runClock(
      run({ iterations: 2, direction: 'alternate-reverse' }),
      200,
    )
    expect([0, 100, 200].map((t) => valueAt(backAndForth, t))).toEqual([
      1, 0, 1,
    ])
    const reverse = runClock(run({ direction: 'reverse' }), 100)
    expect([0, 25, 100].map((t) => valueAt(reverse, t))).toEqual([1, 0.75, 0])
  })

  test('a fraction of an iteration ends partway, as WAAPI', () => {
    const clock = runClock(run({ iterations: 1.5 }), 300)
    expect(valueAt(clock, 150)).toBe(0.5)
    expect(valueAt(clock, 300)).toBe(0.5)
  })

  test('no length jumps to its end at its start; no iterations stays at its start', () => {
    const instant = runClock(run({ start: 50, length: 0 }), 100)
    expect(valueAt(instant, 49)).toBe(0)
    expect(valueAt(instant, 50)).toBe(1)
    const none = runClock(run({ iterations: 0 }), 100)
    expect(valueAt(none, 100)).toBe(0)
  })

  test('endless iterations throw: there is no end to place', () => {
    expect(() => runClock(run({ iterations: Infinity }), 100)).toThrow(
      RangeError,
    )
  })
})

describe('a repeatDelay between times through', () => {
  test("runClock holds each time through's end for the repeatDelay, none after the last", () => {
    const clock = runClock(run({ iterations: 3, repeatDelay: 50 }), 400)
    expect(
      [25, 100, 140, 160, 200, 250, 350, 400].map((t) => valueAt(clock, t)),
    ).toEqual([0.25, 1, 1, 0.1, 0.5, 1, 0.5, 1])
    const alternate = runClock(
      run({ iterations: 2, direction: 'alternate', repeatDelay: 50 }),
      250,
    )
    expect([100, 140, 175, 250].map((t) => valueAt(alternate, t))).toEqual([
      1, 1, 0.75, 0,
    ])
  })

  test('activeLength: the rests between, none after the last; nothing when a time through takes none', () => {
    expect(activeLength({ length: 100, iterations: 3, repeatDelay: 50 })).toBe(
      400,
    )
    expect(
      activeLength({ length: 100, iterations: 1.5, repeatDelay: 50 }),
    ).toBe(200)
    expect(activeLength({ length: 100, iterations: 0, repeatDelay: 50 })).toBe(
      0,
    )
    expect(activeLength({ length: 0, iterations: 3, repeatDelay: 50 })).toBe(0)
    expect(
      activeLength({ length: 100, iterations: Infinity, repeatDelay: 50 }),
    ).toBe(Infinity)
    expect(
      activeLength({ length: 100, iterations: Infinity, repeatDelay: 0 }),
    ).toBe(Infinity)
  })

  test('restingTiming: normal rests at the end of each time through, the last repeatDelay left out', () => {
    const timing = restingTiming(
      [
        { at: 0, value: 0 },
        { at: 100, value: 1 },
      ],
      { length: 100, repeatDelay: 50, iterations: 2, direction: 'normal' },
      (f) => f,
    )
    expect(timing).toMatchObject({
      duration: 150,
      iterationStart: 0,
      endDelay: -50,
    })
    const easing = fromCss(timing.easing)
    expect([0, 50 / 150, 100 / 150, 0.9, 1].map(easing)).toEqual([
      0,
      expect.closeTo(0.5, 6),
      expect.closeTo(1, 6),
      1,
      1,
    ])
  })

  test('restingTiming: alternate rests half at each end, the first half and the last left out', () => {
    const timing = restingTiming(
      [
        { at: 0, value: 0 },
        { at: 100, value: 1 },
      ],
      { length: 100, repeatDelay: 50, iterations: 1.5, direction: 'alternate' },
      (f) => f,
    )
    // 1.5 times through run 150 ms and rest 50: 200 of the 225 WAAPI counts
    expect(timing).toMatchObject({
      duration: 150,
      iterationStart: 25 / 150,
      endDelay: -25,
    })
    const easing = fromCss(timing.easing)
    expect([0, 0.1, 75 / 150, 125 / 150, 1].map(easing)).toEqual([
      0,
      0,
      expect.closeTo(0.5, 6),
      1,
      1,
    ])
  })

  test('restingTiming: reverse rests before the clock, which plays last', () => {
    const timing = restingTiming(
      [
        { at: 0, value: 0 },
        { at: 100, value: 1 },
      ],
      {
        length: 100,
        repeatDelay: 50,
        iterations: Infinity,
        direction: 'reverse',
      },
      (f) => f,
    )
    expect(timing).toMatchObject({ iterationStart: 0, endDelay: 0 })
    const easing = fromCss(timing.easing)
    expect([0, 0.2, 100 / 150, 1].map(easing)).toEqual([
      0,
      0,
      expect.closeTo(0.5, 6),
      1,
    ])
  })
})

describe('forwardPasses', () => {
  test('each time through that plays forwards reaches a moment once; the ones played backwards never', () => {
    const three = { start: 50, iterations: 3, repeatDelay: 20 }
    expect(forwardPasses(run(three), 30)).toEqual([80, 200, 320])
    const alternate = run({ ...three, direction: 'alternate' })
    expect(forwardPasses(alternate, 30)).toEqual([80, 320])
    expect(forwardPasses(run({ ...three, direction: 'reverse' }), 30)).toEqual(
      [],
    )
  })

  test("a time through's start and end are reached; a last part-iteration reaches only what it plays", () => {
    const two = run({ iterations: 2 })
    expect(forwardPasses(two, 0)).toEqual([0, 100])
    expect(forwardPasses(two, 100)).toEqual([100, 200])
    const half = run({ iterations: 1.5 })
    expect(forwardPasses(half, 40)).toEqual([40, 140])
    expect(forwardPasses(half, 60)).toEqual([60])
  })

  test('only the passes after `from` and up to `to`, an endless run too', () => {
    const endless = run({ iterations: Infinity, repeatDelay: 50 })
    expect(forwardPasses(endless, 30, 30, 600)).toEqual([180, 330, 480])
    expect(forwardPasses(endless, 30, 600, 700)).toEqual([630])
  })

  test('a run of no length passes once, as it takes no time', () => {
    expect(forwardPasses(run({ length: 0, iterations: 3 }), 0)).toEqual([0])
  })
})

describe('compose', () => {
  test('a part of a nested sequence that repeats runs twice in the outer time', () => {
    // nested: 200 ms long, twice, from 100; the part inside fills it
    const nested = scaled(
      runClock(run({ start: 100, length: 200, iterations: 2 }), 500),
      200,
    )
    const part = runClock(run({ length: 200 }), 200)
    const clock = compose(steady(500), compose(nested, part))
    expect(valueAt(clock, 0)).toBe(0)
    expect(valueAt(clock, 200)).toBe(0.5)
    expect(valueAt(clock, 300, 'left')).toBe(1)
    expect(valueAt(clock, 300)).toBe(0)
    expect(valueAt(clock, 400)).toBe(0.5)
    expect(valueAt(clock, 500)).toBe(1)
  })

  test('a part that starts late in a nested sequence that alternates holds, then comes back', () => {
    const nested = scaled(
      runClock(
        run({ length: 100, iterations: 2, direction: 'alternate' }),
        200,
      ),
      100,
    )
    const part = runClock(run({ start: 50, length: 50 }), 100)
    const clock = compose(nested, part)
    expect(
      [0, 25, 75, 100, 125, 175, 200].map((t) => valueAt(clock, t)),
    ).toEqual([0, 0, 0.5, 1, 0.5, 0, 0])
  })

  test('a jump at the very end of the inner clock is kept', () => {
    const inner = [
      { at: 0, value: 0 },
      { at: 100, value: 1 },
      { at: 100, value: 0 },
    ]
    const clock = compose(steady(100), inner)
    expect(valueAt(clock, 100, 'left')).toBe(1)
    expect(valueAt(clock, 100)).toBe(0)
  })

  test('a sequence of no length reads the end', () => {
    expect(compose(steady(0), runClock(run({ length: 0 }), 0))).toEqual([
      { at: 0, value: 1 },
    ])
  })
})

describe('cssOf', () => {
  test('holds are two stops, moves a stop every 10 ms, jumps two stops at one input', () => {
    const clock = runClock(run({ start: 50, length: 20, iterations: 2 }), 100)
    expect(cssOf(clock, 100, (f) => f)).toBe(
      'linear(0 0%, 0 50%, 0.5 60%, 1 70%, 0 70%, 0.5 80%, 1 90%, 1 100%)',
    )
  })

  test('each value goes through the part own easing', () => {
    const clock = runClock(run({ length: 10 }), 10)
    expect(cssOf(clock, 10, (f) => f * f)).toBe('linear(0 0%, 1 100%)')
  })

  test('a jump at the very end is kept: the browser ends where valueAt does', () => {
    const clock = [
      { at: 0, value: 0 },
      { at: 100, value: 0 },
      { at: 100, value: 1 },
    ]
    expect(cssOf(clock, 100, (f) => f)).toBe('linear(0 0%, 0 100%, 1 100%)')
  })

  test('a sequence of no length is its end', () => {
    expect(cssOf([{ at: 0, value: 1 }], 0, (f) => f * 0.5)).toBe(
      'linear(0.5, 0.5)',
    )
  })
})
