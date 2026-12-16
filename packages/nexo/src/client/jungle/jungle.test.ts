/** jungle's pure pieces, and its types, without a browser. */
import { describe, expect, test } from 'bun:test'
import {
  cue,
  decibelsToGain,
  gainToDecibels,
  nextBeat,
  noise,
  play,
  rampTo,
  reverbImpulse,
  scheduleAhead,
  tone,
} from './index'
import { noiseSamples } from './noise'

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

  test("a note that never ends, or an envelope time that isn't ms from 0, is an error, before any node is made", () => {
    const context = { currentTime: 0 } as BaseAudioContext
    const note = { frequency: 440, type: 'sine' } as const
    expect(() =>
      tone(context, {} as AudioNode, { ...note, duration: Infinity }),
    ).toThrow("jungle: tone's duration is Infinity; it's ms above 0")
    const envelope = { attack: 5, decay: NaN, sustain: 1, release: 20 }
    expect(() =>
      tone(context, {} as AudioNode, { ...note, duration: 100, envelope }),
    ).toThrow("jungle: tone's envelope decay is NaN; it's ms from 0")
  })

  test('a sustain outside 0 to 1 is an error, before any node is made', () => {
    const context = { currentTime: 0 } as BaseAudioContext
    const note = { frequency: 440, type: 'sine', duration: 100 } as const
    for (const sustain of [1.5, -0.5, NaN]) {
      const envelope = { attack: 5, decay: 50, sustain, release: 20 }
      expect(() =>
        tone(context, {} as AudioNode, { ...note, envelope }),
      ).toThrow(
        `jungle: tone's envelope sustain is ${sustain}; it's from 0 to 1`,
      )
    }
  })

  test('a note with neither duration nor signal is an error: nothing would end it', () => {
    const context = { currentTime: 0 } as BaseAudioContext
    const options = { frequency: 440, type: 'sine' } as const
    expect(() => tone(context, {} as AudioNode, options as any)).toThrow(
      'jungle: tone has neither duration nor signal, so nothing would end it; give it a duration in ms, or a signal that releases it',
    )
  })
})

describe('noise', () => {
  const LENGTH = 48_000
  /** How far each sample moves from the one before, on average: white jumps, brown drifts. */
  const step = (data: Float32Array) => {
    let sum = 0
    for (let i = 1; i < data.length; i++)
      sum += Math.abs(data[i]! - data[i - 1]!)
    return sum / (data.length - 1)
  }

  test('every colour stays inside -1 to 1 and centres on 0', () => {
    for (const color of ['white', 'pink', 'brown'] as const) {
      const data = noiseSamples(color, LENGTH)
      expect(data).toHaveLength(LENGTH)
      expect(data.every((v) => v >= -1 && v <= 1)).toBe(true)
      const mean = data.reduce((sum, v) => sum + v, 0) / LENGTH
      expect(Math.abs(mean)).toBeLessThan(0.1)
    }
  })

  test('white jumps the most from sample to sample, pink less, brown least: the lows grow louder down the colours', () => {
    const [white, pink, brown] = (['white', 'pink', 'brown'] as const).map(
      (color) => step(noiseSamples(color, LENGTH)),
    )
    expect(white).toBeGreaterThan(2 * pink!)
    expect(pink).toBeGreaterThan(2 * brown!)
  })

  test('the loop closes without a jump: from the last sample to the first is no bigger than a step inside', () => {
    for (const color of ['pink', 'brown'] as const)
      for (let buffer = 0; buffer < 20; buffer++) {
        const data = noiseSamples(color, LENGTH)
        let largest = 0
        for (let i = 1; i < data.length; i++)
          largest = Math.max(largest, Math.abs(data[i]! - data[i - 1]!))
        const seam = Math.abs(data[0]! - data[data.length - 1]!)
        expect(seam).toBeLessThanOrEqual(largest)
      }
  })

  test('a colour that is not one is an error, before any node is made', () => {
    const context = { currentTime: 0, sampleRate: 8000 } as BaseAudioContext
    expect(() =>
      noise(context, {} as AudioNode, {
        color: 'blue' as 'white',
        duration: 100,
      }),
    ).toThrow("jungle: noise's color is blue; it's 'white', 'pink' or 'brown'")
  })

  test('as tone: a duration not above 0, or neither duration nor signal, is an error', () => {
    const context = { currentTime: 0, sampleRate: 8000 } as BaseAudioContext
    expect(() =>
      noise(context, {} as AudioNode, { color: 'white', duration: -1 }),
    ).toThrow("jungle: noise's duration is -1; it's ms above 0")
    expect(() =>
      noise(context, {} as AudioNode, { color: 'white' } as any),
    ).toThrow(
      'jungle: noise has neither duration nor signal, so nothing would end it; give it a duration in ms, or a signal that releases it',
    )
  })
})

describe('reverbImpulse', () => {
  test('a decay not above 0, or a preDelay below 0, is an error', () => {
    const context = { sampleRate: 8000 } as BaseAudioContext
    expect(() => reverbImpulse(context, { decay: 0 })).toThrow(
      "jungle: reverbImpulse's decay is 0; it's ms above 0",
    )
    expect(() => reverbImpulse(context, { decay: 500, preDelay: -5 })).toThrow(
      "jungle: reverbImpulse's preDelay is -5; it's ms from 0",
    )
  })
})

describe('rampTo', () => {
  test('a duration that never ends is an error, before the param is touched', () => {
    expect(() =>
      rampTo({} as BaseAudioContext, {} as AudioParam, 0, {
        duration: Infinity,
      }),
    ).toThrow(
      "jungle: rampTo's duration is Infinity; it's ms from 0, and 0 sets the value at once",
    )
  })
})

describe('scheduleAhead', () => {
  test('a lookahead not above 0, or that never ends, is an error, before any worker is made', () => {
    const context = { currentTime: 0 } as BaseAudioContext
    const { signal } = new AbortController()
    for (const lookahead of [0, -10, NaN, Infinity])
      expect(() =>
        scheduleAhead(context, () => {}, { lookahead, signal }),
      ).toThrow(
        `jungle: scheduleAhead's lookahead is ${lookahead}; it's ms above 0`,
      )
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

  test('a held note or noise needs a signal; scheduleAhead always does', () => {
    const context = {} as BaseAudioContext
    const destination = {} as AudioNode
    const { signal } = new AbortController()
    const call = () => {
      // @ts-expect-error held, with no signal: nothing would release it
      tone(context, destination, { frequency: 440, type: 'sine' })
      tone(context, destination, { frequency: 440, type: 'sine', signal })
      tone(context, destination, {
        frequency: 440,
        type: 'sine',
        duration: 100,
        signal,
      })
      // @ts-expect-error held, with no signal: nothing would release it
      noise(context, destination, { color: 'pink' })
      noise(context, destination, { color: 'pink', signal })
      // @ts-expect-error nothing but its signal ends it
      scheduleAhead(context, () => {}, {})
    }
    expect(call).toBeFunction()
  })
})
