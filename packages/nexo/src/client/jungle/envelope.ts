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
 * Throws, before any node is made, unless `duration` is a finite number
 * of ms above 0, or left out with a `signal` to end the note, the
 * envelope's times are finite ms from 0 and its sustain is from 0 to 1:
 * what would otherwise sound wrong without a word, or leave a source
 * started and never stopped. `owner` names the piece.
 */
export function checkNote(
  owner: string,
  duration: number | undefined,
  signal: AbortSignal | undefined,
  envelope: Envelope,
): void {
  if (duration === undefined && !signal)
    throw new Error(
      `jungle: ${owner} has neither duration nor signal, so nothing would end it; give it a duration in ms, or a signal that releases it`,
    )
  if (duration !== undefined && !(duration > 0 && Number.isFinite(duration)))
    throw new Error(
      `jungle: ${owner}'s duration is ${duration}; it's ms above 0`,
    )
  for (const time of ['attack', 'decay', 'release'] as const) {
    const ms = envelope[time]
    if (!(ms >= 0 && Number.isFinite(ms)))
      throw new Error(
        `jungle: ${owner}'s envelope ${time} is ${ms}; it's ms from 0`,
      )
  }
  const { sustain } = envelope
  if (!(sustain >= 0 && sustain <= 1))
    throw new Error(
      `jungle: ${owner}'s envelope sustain is ${sustain}; it's from 0 to 1`,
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
  // times in ms from `start`, which is seconds on the audio clock
  const releaseAtMs =
    duration === undefined ? Infinity : Math.max(duration, attack + decay)
  /** The level `ms` into the note, before its release: up, down to sustain, held. */
  const held = (ms: number) =>
    ms < attack
      ? ms / attack
      : ms < attack + decay
        ? 1 + ((sustain - 1) * (ms - attack)) / decay
        : sustain
  const at = (ms: number) => start + ms / 1000
  {
    // straight segments, which a signal can cut short where it releases (Firefox can't cancel a value curve under way)
    shape.gain.setValueAtTime(0, start)
    shape.gain.linearRampToValueAtTime(1, at(attack))
    shape.gain.linearRampToValueAtTime(sustain, at(attack + decay))
    if (releaseAtMs !== Infinity) {
      shape.gain.setValueAtTime(sustain, at(releaseAtMs))
      shape.gain.linearRampToValueAtTime(0, at(releaseAtMs + release))
      source.stop(at(releaseAtMs + release))
    }
  }
  const releaseNow = () => {
    // from the level it has reached, worked out from the envelope: 0
    // before it starts, so one aborted before its `when` never sounds
    const now = context.currentTime
    const intoMs = (now - start) * 1000
    if (intoMs >= releaseAtMs) return // its own release is under way already
    shape.gain.cancelScheduledValues(now)
    shape.gain.setValueAtTime(intoMs > 0 ? held(intoMs) : 0, now)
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
