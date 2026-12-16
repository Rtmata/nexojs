import { rampTo } from './ramp-to'

/**
 * A sound playing: its source node, the volume of its own `GainNode`
 * (to fade it with `rampTo`), and a promise that resolves when it ends.
 * A `play` or a `noise` gives one with an `AudioBufferSourceNode`; a
 * `tone` with an `OscillatorNode`.
 */
export interface Voice<
  Source extends AudioScheduledSourceNode = AudioBufferSourceNode,
> {
  readonly source: Source
  readonly volume: AudioParam
  readonly ended: Promise<void>
}

/** What every play takes, a loop's too. */
interface EveryPlay {
  /** The voice's gain: 1 as recorded, 0.5 about 6 dB down. */
  readonly volume?: number
  /** 2 plays an octave up, in half the time. */
  readonly playbackRate?: number
  /** In cents: 1200 is an octave up, as `playbackRate: 2`. */
  readonly detune?: number
  /** Where in the sound to start, in ms. */
  readonly offset?: number
  /** How long to play, in ms: to the end of the sound when left out (a loop plays until `signal` aborts). */
  readonly duration?: number
  /**
   * When to start, on the context's own clock: `context.currentTime`,
   * in seconds, as the platform's `start(when)`. It is a moment on the
   * audio clock, not a length of time, so it keeps the platform's unit;
   * `toAudioTime` gives one from a page time. Now when left out.
   */
  readonly when?: number
}

export type PlayOptions = EveryPlay &
  (
    | {
        readonly loop?: false
        /** Stops it, with a 10 ms fade so it doesn't click. */
        readonly signal?: AbortSignal
      }
    | {
        readonly loop: true
        /** Where the loop starts again, in ms: the start of the sound when left out. */
        readonly loopStart?: number
        /** Where the loop turns back, in ms: the end of the sound when left out. */
        readonly loopEnd?: number
        /** Required: a loop never ends by itself. Aborting it stops the loop, with a 10 ms fade. */
        readonly signal: AbortSignal
      }
  )

/** How long a stop fades out, in ms: short enough to be a stop, long enough not to click. */
export const STOP_FADE_MS = 10

/**
 * Plays `buffer` into `destination` (a bus, a `GainNode`, or
 * `context.destination`) through a `GainNode` of its own, and gives the
 * voice. When it ends, its nodes leave the graph.
 *
 *   play(jump, effects)
 *   const song = play(bgm, music, { loop: true, volume: 0, signal })
 *   rampTo(context, song.volume, 1, { duration: 1000 })
 */
export function play(
  buffer: AudioBuffer,
  destination: AudioNode,
  options: PlayOptions = {},
): Voice {
  const { volume = 1, playbackRate = 1, detune = 0, signal } = options
  const { offset = 0, duration, when = 0 } = options
  const context = destination.context
  const source = new AudioBufferSourceNode(context, {
    buffer,
    playbackRate,
    detune,
  })
  const gain = new GainNode(context, { gain: volume })
  source.connect(gain).connect(destination)
  if (options.loop) {
    source.loop = true
    if (options.loopStart !== undefined)
      source.loopStart = options.loopStart / 1000
    if (options.loopEnd !== undefined) source.loopEnd = options.loopEnd / 1000
  }
  const seconds = duration === undefined ? undefined : duration / 1000
  source.start(when, offset / 1000, seconds)
  const stop = () => {
    rampTo(context, gain.gain, 0, { duration: STOP_FADE_MS })
    source.stop(context.currentTime + STOP_FADE_MS / 1000) // before `when`: it never sounds
  }
  if (signal?.aborted) stop()
  else signal?.addEventListener('abort', stop, { once: true })
  const ended = new Promise<void>((resolve) =>
    source.addEventListener(
      'ended',
      () => {
        signal?.removeEventListener('abort', stop)
        gain.disconnect()
        resolve()
      },
      { once: true },
    ),
  )
  return { source, volume: gain.gain, ended }
}
