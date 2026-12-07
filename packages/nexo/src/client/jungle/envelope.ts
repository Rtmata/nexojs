import type { Voice } from './play'

/** How a note's volume moves: up in `attack` ms, down to `sustain` (0 to 1) in `decay` ms, held, then to silence in `release` ms. */
export interface Envelope {
  readonly attack: number
  readonly decay: number
  readonly sustain: number
  readonly release: number
}

/** 5 ms up, held whole, 20 ms down: no clicks at either end. */
export const PLAIN: Envelope = { attack: 5, decay: 0, sustain: 1, release: 20 }

/**
 * How a voice with an envelope ends: held for `duration` ms with its
 * release after, or held until `signal` aborts and released then. With
 * both, aborting releases it early. One of them is required, as a
 * loop's `signal` is: nothing else would end it.
 */
export type Ending =
  | {
      /** How long the note is held, in ms; its release comes after. */
      readonly duration: number
      /** Releases it early: the envelope's release starts from where it is. */
      readonly signal?: AbortSignal
    }
  | {
      readonly duration?: undefined
      /** Required with no `duration`: the note is held until it aborts, then released. */
      readonly signal: AbortSignal
    }

/**
 * Throws, before any node is made, unless `duration` is ms above 0, or
 * left out with a `signal` to end the note. `owner` names the piece.
 */
export function checkEnding(
  owner: string,
  duration: number | undefined,
  signal: AbortSignal | undefined,
): void {
  if (duration === undefined && !signal)
    throw new Error(
      `jungle: ${owner} has neither duration nor signal, so nothing would end it; give it a duration in ms, or a signal that releases it`,
    )
  if (duration !== undefined && !(duration > 0))
    throw new Error(
      `jungle: ${owner}'s duration is ${duration}; it's ms above 0`,
    )
}

/**
 * `source`, started by its caller at `start`, through `envelope` and a
 * `GainNode` of its own into `destination`, as a voice: tone's and
 * noise's shape. It stops when its release ends; then its nodes leave
 * the graph. A note shorter than its attack and decay plays them whole.
 */
export function enveloped<Source extends AudioScheduledSourceNode>(
  context: BaseAudioContext,
  source: Source,
  destination: AudioNode,
  options: {
    readonly start: number
    readonly envelope: Envelope
    readonly volume: number
  } & Ending,
): Voice<Source> {
  const { start, volume, duration, signal } = options
  const { attack, decay, sustain, release } = options.envelope
  const shape = new GainNode(context, { gain: 0 })
  const gain = new GainNode(context, { gain: volume })
  source.connect(shape).connect(gain).connect(destination)
  const releaseAt =
    duration === undefined ? Infinity : Math.max(duration, attack + decay)
  /** The level `t` ms into the note, before its release: up, down to sustain, held. */
  const held = (t: number) =>
    t < attack
      ? t / attack
      : t < attack + decay
        ? 1 + ((sustain - 1) * (t - attack)) / decay
        : sustain
  const at = (ms: number) => start + ms / 1000
  if (!signal) {
    // a note of a known length: the whole envelope as one curve, a point
    // each ms, the same in every engine
    const length = releaseAt + release
    const level = (t: number) =>
      t < releaseAt
        ? held(t)
        : t < length
          ? sustain * (1 - (t - releaseAt) / release)
          : 0
    const count = Math.ceil(length) + 1
    const curve = new Float32Array(count)
    for (let i = 0; i < count; i++) curve[i] = level((i * length) / (count - 1))
    shape.gain.setValueCurveAtTime(curve, start, length / 1000)
    source.stop(at(length))
  } else {
    // a note its signal may release: straight segments, not one value
    // curve, since Firefox can't cancel a value curve under way
    shape.gain.setValueAtTime(0, start)
    shape.gain.linearRampToValueAtTime(1, at(attack))
    shape.gain.linearRampToValueAtTime(sustain, at(attack + decay))
    if (releaseAt !== Infinity) {
      shape.gain.setValueAtTime(sustain, at(releaseAt))
      shape.gain.linearRampToValueAtTime(0, at(releaseAt + release))
      source.stop(at(releaseAt + release))
    }
  }
  const releaseNow = () => {
    // from the level it has reached, worked out from the envelope: 0
    // before it starts, so one aborted before its `when` never sounds
    const now = context.currentTime
    const into = (now - start) * 1000
    if (into >= releaseAt) return // its own release is under way already
    shape.gain.cancelScheduledValues(now)
    shape.gain.setValueAtTime(into > 0 ? held(into) : 0, now)
    shape.gain.linearRampToValueAtTime(0, now + release / 1000)
    source.stop(now + release / 1000) // a later stop replaces an earlier one
  }
  if (signal?.aborted) releaseNow()
  else signal?.addEventListener('abort', releaseNow, { once: true })
  const ended = new Promise<void>((resolve) =>
    source.addEventListener(
      'ended',
      () => {
        signal?.removeEventListener('abort', releaseNow)
        gain.disconnect()
        resolve()
      },
      { once: true },
    ),
  )
  return { source, volume: gain.gain, ended }
}
