import type { Voice } from './play'

/** How a note's volume moves: up in `attack` ms, down to `sustain` (0 to 1) in `decay` ms, held, then to silence in `release` ms. */
export interface Envelope {
  readonly attack: number
  readonly decay: number
  readonly sustain: number
  readonly release: number
}

export interface ToneOptions {
  /** In hertz: 440 is the A above middle C. */
  readonly frequency: number
  /** The oscillator's wave. */
  readonly type: Exclude<OscillatorType, 'custom'>
  /** How long the note is held, in ms; its release comes after. */
  readonly duration: number
  /** 5 ms up, held whole, 20 ms down when left out: no clicks at either end. */
  readonly envelope?: Envelope
  /** The voice's gain: 1 when left out. */
  readonly volume?: number
  /** When to start, on the context's clock in seconds, as `play`'s: now when left out. */
  readonly when?: number
}

const PLAIN: Envelope = { attack: 5, decay: 0, sustain: 1, release: 20 }

/**
 * A synthesized note, no file needed: an oscillator through an envelope
 * (attack, decay, sustain, release), for a blip, a beep or a chiptune
 * line. A note shorter than its attack and decay plays them whole.
 *
 *   tone(context, effects, { frequency: 880, type: 'square', duration: 60 })
 *   tone(context, music, { frequency: 220, type: 'triangle', duration: 400, envelope: { attack: 10, decay: 100, sustain: 0.6, release: 300 } })
 */
export function tone(
  context: BaseAudioContext,
  destination: AudioNode,
  options: ToneOptions,
): Voice<OscillatorNode> {
  const { frequency, type, duration, volume = 1 } = options
  const { attack, decay, sustain, release } = options.envelope ?? PLAIN
  if (!(duration > 0))
    throw new Error(`jungle: tone's duration is ${duration}; it's ms above 0`)
  const start = Math.max(options.when ?? 0, context.currentTime)
  const releaseAt = Math.max(duration, attack + decay)
  const length = releaseAt + release
  const source = new OscillatorNode(context, { frequency, type })
  const shape = new GainNode(context, { gain: 0 })
  const gain = new GainNode(context, { gain: volume })
  source.connect(shape).connect(gain).connect(destination)
  {
    // the whole envelope as one curve, a point each ms: the same in every engine
    const level = (t: number) =>
      t < attack
        ? t / attack
        : t < attack + decay
          ? 1 + ((sustain - 1) * (t - attack)) / decay
          : t < releaseAt
            ? sustain
            : t < length
              ? sustain * (1 - (t - releaseAt) / release)
              : 0
    const count = Math.ceil(length) + 1
    const curve = new Float32Array(count)
    for (let i = 0; i < count; i++) curve[i] = level((i * length) / (count - 1))
    shape.gain.setValueCurveAtTime(curve, start, length / 1000)
  }
  source.start(start)
  source.stop(start + length / 1000)
  const ended = new Promise<void>((resolve) =>
    source.addEventListener(
      'ended',
      () => {
        gain.disconnect()
        resolve()
      },
      { once: true },
    ),
  )
  return { source, volume: gain.gain, ended }
}
