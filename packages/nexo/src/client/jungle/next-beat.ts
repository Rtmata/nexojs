export interface NextBeatOptions {
  /** Beats per minute. */
  readonly bpm: number
  /** When the first beat is, on the same clock as the time asked about: 0 when left out. */
  readonly start?: number
  /** How many steps a beat splits into: 2 for eighth notes in 4/4, 4 for sixteenths. 1 when left out. */
  readonly division?: number
}

/**
 * The next beat at or after `time`, on a grid of `bpm` beats a minute
 * from `start`, to play a sound on the beat. Times are the audio clock's,
 * in seconds, as `when`; before `start`, the first beat is `start`.
 *
 *   trigger(cymbal, { when: nextBeat(context.currentTime, { bpm: 120, start: songStart }) })
 */
export function nextBeat(time: number, options: NextBeatOptions): number {
  const { bpm, start = 0, division = 1 } = options
  for (const [name, value] of Object.entries({ bpm, division }))
    if (!(value > 0))
      throw new Error(
        `jungle: nextBeat's ${name} is ${value}; it's a number above 0`,
      )
  const step = 60 / bpm / division
  const steps = Math.ceil((time - start) / step - 1e-9) // a time a rounding error past a beat is that beat
  return start + Math.max(0, steps) * step
}
