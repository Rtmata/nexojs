import { expect, spyOn, test } from 'bun:test'
import { ticker, type FrameSource, type FrameTime } from './ticker'

/** A clock the test moves by hand: `at(ms)` runs the waiting frame at that time. */
function manual() {
  let waiting: ((now: number) => void) | undefined
  const source: FrameSource = {
    request: (callback) => void (waiting = callback),
  }
  const at = (now: number) => {
    const run = waiting
    waiting = undefined
    run?.(now)
  }
  return { source, at, pending: () => waiting !== undefined }
}

function ticks(options: { maxDt?: number } = {}) {
  const clock = manual()
  const seen: FrameTime[] = []
  const controller = new AbortController()
  ticker((time) => seen.push(time), {
    signal: controller.signal,
    source: clock.source,
    ...options,
  })
  return { clock, seen, controller }
}

test('each frame gets its time and the ms since the last; the first pretends 60 Hz', () => {
  const { clock, seen } = ticks()
  for (const now of [1000, 1016, 1050]) clock.at(now)
  expect(seen).toEqual([
    { now: 1000, dt: 1000 / 60 },
    { now: 1016, dt: 16 },
    { now: 1050, dt: 34 },
  ])
})

test('dt is at most maxDt: 40 by default, or what is given', () => {
  const plain = ticks()
  for (const now of [0, 5000]) plain.clock.at(now)
  expect(plain.seen[1]!.dt).toBe(40)
  const game = ticks({ maxDt: 100 })
  for (const now of [0, 5000]) game.clock.at(now)
  expect(game.seen[1]!.dt).toBe(100)
})

test('the signal stops it: no tick after, no frame asked for', () => {
  const { clock, seen, controller } = ticks()
  clock.at(0)
  controller.abort()
  clock.at(16)
  expect(seen).toHaveLength(1)
  expect(clock.pending()).toBe(false)
})

test('a tick that throws is reported, and the next frame still comes', () => {
  const clock = manual()
  const reported = spyOn(globalThis, 'reportError').mockImplementation(() => {})
  let calls = 0
  ticker(
    () => {
      calls++
      throw new Error('boom')
    },
    { signal: new AbortController().signal, source: clock.source },
  )
  clock.at(0)
  clock.at(16)
  expect(calls).toBe(2)
  expect(reported).toHaveBeenCalledTimes(2)
  reported.mockRestore()
})

test('a maxDt that is not a number above 0 is refused', () => {
  const signal = new AbortController().signal
  expect(() => ticker(() => {}, { signal, maxDt: 0 })).toThrow(
    "island: maxDt is 0; it's a number of ms above 0, such as 40",
  )
})

test('without requestAnimationFrame and without a source, it says to give one', () => {
  const signal = new AbortController().signal
  expect(() => ticker(() => {}, { signal })).toThrow('give ticker a source')
})
