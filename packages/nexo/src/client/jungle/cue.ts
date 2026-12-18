import { play, STOP_FADE_MS, type Voice } from './play'

/** Part of a buffer, in ms: one sound of several kept in one file (a sprite). */
export interface Region {
  readonly buffer: AudioBuffer
  readonly offset: number
  readonly duration: number
}

export interface CueOptions {
  /** The takes: whole buffers, or regions of one. */
  readonly sounds: readonly (AudioBuffer | Region)[]
  /** Where every take plays: a bus. */
  readonly destination: AudioNode
  /** A gain, or `[low, high]` for one picked at random each time: 1 when left out. */
  readonly volume?: number | readonly [number, number]
  /** A rate, or `[low, high]` for one picked at random each time: 1 when left out. */
  readonly playbackRate?: number | readonly [number, number]
  /** How many takes may sound at once; one more stops the oldest. No limit when left out. */
  readonly voices?: number
}

/** A sound event as a value: its takes and how they vary, and what is sounding now. */
export interface Cue {
  readonly sounds: readonly (AudioBuffer | Region)[]
  readonly destination: AudioNode
  readonly volume: readonly [number, number]
  readonly playbackRate: readonly [number, number]
  readonly voices: number
  /** The takes still sounding, oldest first, each with what stops it: one making room for a take placed ahead too, until that one starts. */
  readonly sounding: { readonly voice: Voice; readonly stop: AbortController }[]
  /** The take played last, so the next is another: -1 before the first. */
  lastTake: number
}

/**
 * The takes a newer one is making room for: still in `sounding` until
 * their fade ends, no longer counted against `voices`. Module state,
 * never held across an await.
 */
const leaving = new WeakSet<Cue['sounding'][number]>()

/**
 * A sound event, as FMOD and Wwise call one: several takes of a sound,
 * one picked at random each time and never the same twice in a row,
 * with a volume and a rate that vary, and a limit on how many sound at
 * once. `trigger` plays it.
 *
 *   const step = cue({ sounds: [step1, step2, step3], destination: effects, volume: [0.8, 1], playbackRate: [0.95, 1.05], voices: 4 })
 *   trigger(step)
 */
export function cue(options: CueOptions): Cue {
  const { sounds, destination, voices = Infinity } = options
  if (sounds.length === 0)
    throw new Error(
      'jungle: cue has no sounds; give it at least one AudioBuffer or region',
    )
  if (voices !== Infinity && !(Number.isInteger(voices) && voices >= 1))
    throw new Error(
      `jungle: cue's voices is ${voices}; it's a whole number from 1, or left out for no limit`,
    )
  const volume = rangeOf('volume', options.volume ?? 1)
  const playbackRate = rangeOf('playbackRate', options.playbackRate ?? 1)
  return {
    sounds,
    destination,
    volume,
    playbackRate,
    voices,
    sounding: [],
    lastTake: -1,
  }
}

function rangeOf(
  name: string,
  value: number | readonly [number, number],
): readonly [number, number] {
  if (typeof value === 'number') return [value, value]
  const [low, high] = value
  if (low > high)
    throw new Error(
      `jungle: cue's ${name} is [${low}, ${high}]; a range is [low, high], low first`,
    )
  return [low, high]
}

/**
 * Plays one take of `cue`, now or at `when` (the context's clock, in
 * seconds, as `play`'s), and gives its voice.
 *
 *   trigger(step)
 *   trigger(cymbal, { when: nextBeat(context.currentTime, { bpm: 120 }) })
 */
export function trigger(
  cue: Cue,
  options: { readonly when?: number } = {},
): Voice {
  const { sounds, destination, sounding } = cue
  let take: number
  {
    // a take at random, never the one just played
    const choices =
      cue.lastTake < 0 || sounds.length === 1
        ? sounds.length
        : sounds.length - 1
    take = Math.floor(Math.random() * choices)
    if (choices < sounds.length && take >= cue.lastTake) take++
    cue.lastTake = take
  }
  // a take stopped, or already making room, neither counts nor is faded
  // again: a source's last `stop()` is the one that counts, so it would
  // sound again up to `when`
  const staying = sounding.filter(
    (take) => !take.stop.signal.aborted && !leaving.has(take),
  )
  if (staying.length >= cue.voices) {
    // the oldest staying makes room when this take starts, fading out: one placed ahead sounds until then
    const oldest = staying[0]!
    leaving.add(oldest)
    const { volume, source } = oldest.voice
    const at = Math.max(options.when ?? 0, destination.context.currentTime)
    volume.setValueAtTime(volume.value, at)
    volume.linearRampToValueAtTime(0, at + STOP_FADE_MS / 1000)
    source.stop(at + STOP_FADE_MS / 1000)
  }
  const sound = sounds[take]!
  const { buffer, offset, duration } =
    'buffer' in sound
      ? sound
      : { buffer: sound, offset: 0, duration: undefined }
  const between = ([low, high]: readonly [number, number]) =>
    low + Math.random() * (high - low)
  const stop = new AbortController()
  const voice = play(buffer, destination, {
    volume: between(cue.volume),
    playbackRate: between(cue.playbackRate),
    offset,
    duration,
    when: options.when,
    signal: stop.signal,
  })
  const playing = { voice, stop }
  sounding.push(playing)
  voice.ended.then(() => {
    const index = sounding.indexOf(playing)
    if (index >= 0) sounding.splice(index, 1)
  })
  return voice
}
