/** jungle's pure pieces, and its types, without a browser. */
import { describe, expect, test } from 'bun:test'
import {
  cue,
  decibelsToGain,
  gainToDecibels,
  nextBeat,
  play,
  tone,
} from './index'

describe('decibels', () => {
  test('a gain of 1 is 0 dB, half is about -6 dB, silence is -Infinity', () => {
    expect(gainToDecibels(1)).toBe(0)
    expect(gainToDecibels(0.5)).toBeCloseTo(-6.0206, 4)
    expect(gainToDecibels(2)).toBeCloseTo(6.0206, 4)
    expect(gainToDecibels(0)).toBe(-Infinity)
  })

  test('decibels back to gain, and a round trip', () => {
    expect(decibelsToGain(0)).toBe(1)
    expect(decibelsToGain(-6)).toBeCloseTo(0.5012, 4)
    expect(decibelsToGain(-20)).toBeCloseTo(0.1, 9)
    expect(decibelsToGain(-Infinity)).toBe(0)
    for (const gain of [0.01, 0.3, 1, 4])
      expect(decibelsToGain(gainToDecibels(gain))).toBeCloseTo(gain, 9)
  })
})

describe('nextBeat', () => {
  test('at 120 bpm a beat is every 0.5 s: the next one at or after the time', () => {
    expect(nextBeat(0.2, { bpm: 120 })).toBe(0.5)
    expect(nextBeat(0.5, { bpm: 120 })).toBe(0.5)
    expect(nextBeat(0.51, { bpm: 120 })).toBe(1)
    expect(nextBeat(0, { bpm: 120 })).toBe(0)
  })

  test('a division splits the beat: 2 is every eighth note in 4/4', () => {
    expect(nextBeat(0.2, { bpm: 120, division: 2 })).toBe(0.25)
    expect(nextBeat(0.3, { bpm: 120, division: 4 })).toBe(0.375)
  })

  test('the beats count from start; before it, the first beat is start', () => {
    expect(nextBeat(10.1, { bpm: 60, start: 10 })).toBe(11)
    expect(nextBeat(3, { bpm: 60, start: 10 })).toBe(10)
  })

  test('a time a rounding error past a beat is that beat, not the next', () => {
    expect(nextBeat(0.1 + 0.2 + 1.2, { bpm: 120 })).toBe(1.5) // 1.5000000000000002
    expect(nextBeat((60 / 140) * 3, { bpm: 140 })).toBeCloseTo(
      (60 / 140) * 3,
      12,
    )
  })

  test('a tempo or a division that is not above 0 is an error that says so', () => {
    expect(() => nextBeat(1, { bpm: 0 })).toThrow(
      "jungle: nextBeat's bpm is 0; it's a number above 0",
    )
    expect(() => nextBeat(1, { bpm: 120, division: 0 })).toThrow(
      "jungle: nextBeat's division is 0; it's a number above 0",
    )
  })
})

describe('cue: a wrong setting is an error that says the right one', () => {
  const destination = {} as AudioNode
  const sound = { length: 8000 } as AudioBuffer

  test('no sounds', () => {
    expect(() => cue({ sounds: [], destination })).toThrow(
      'jungle: cue has no sounds; give it at least one AudioBuffer or region',
    )
  })

  test('a range whose low end is above its high end', () => {
    expect(() =>
      cue({ sounds: [sound], destination, volume: [1, 0.5] }),
    ).toThrow(
      "jungle: cue's volume is [1, 0.5]; a range is [low, high], low first",
    )
    expect(() =>
      cue({ sounds: [sound], destination, playbackRate: [2, 1] }),
    ).toThrow(
      "jungle: cue's playbackRate is [2, 1]; a range is [low, high], low first",
    )
  })

  test('voices that are not a whole number from 1', () => {
    for (const voices of [0, 1.5, -1])
      expect(() => cue({ sounds: [sound], destination, voices })).toThrow(
        `jungle: cue's voices is ${voices}; it's a whole number from 1, or left out for no limit`,
      )
  })
})

describe('tone', () => {
  test('a note that is not held at all is an error, before any node is made', () => {
    const context = { currentTime: 0 } as BaseAudioContext
    expect(() =>
      tone(context, {} as AudioNode, {
        frequency: 440,
        type: 'sine',
        duration: 0,
      }),
    ).toThrow("jungle: tone's duration is 0; it's ms above 0")
  })
})

describe('types', () => {
  test('a loop needs a signal: nothing else would ever stop it', () => {
    const buffer = {} as AudioBuffer
    const destination = {} as AudioNode
    const call = () => {
      // @ts-expect-error a loop with no signal would never end
      play(buffer, destination, { loop: true })
      // @ts-expect-error loopStart only means something in a loop
      play(buffer, destination, { loopStart: 100 })
    }
    expect(call).toBeFunction()
  })
})
