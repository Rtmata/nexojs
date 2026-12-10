import { checkNote, enveloped, PLAIN } from './envelope'
import type { Ending, Envelope } from './envelope'
import type { Voice } from './play'

export type ToneOptions = {
  /** In hertz: 440 is the A above middle C. */
  readonly frequency: number
  /** The oscillator's wave. */
  readonly type: Exclude<OscillatorType, 'custom'>
  /** 5 ms up, held whole, 20 ms down when left out: no clicks at either end. */
  readonly envelope?: Envelope
  /** The voice's gain: 1 when left out. */
  readonly volume?: number
  /** When to start, on the context's clock in seconds, as `play`'s: now when left out. */
  readonly when?: number
} & Ending

/**
 * A synthesized note, no file needed: an oscillator through an envelope
 * (attack, decay, sustain, release), for a blip, a beep or a chiptune
 * line. A note shorter than its attack and decay plays them whole.
 * Without a `duration` it is held until its `signal` aborts, then
 * released from where it is: a key held down, an engine's hum.
 *
 *   tone(context, effects, { frequency: 880, type: 'square', duration: 60 })
 *   tone(context, music, { frequency: 220, type: 'triangle', duration: 400, envelope: { attack: 10, decay: 100, sustain: 0.6, release: 300 } })
 *   tone(context, effects, { frequency: 110, type: 'sawtooth', signal: keyUp.signal })
 */
export function tone(
  context: BaseAudioContext,
  destination: AudioNode,
  options: ToneOptions,
): Voice<OscillatorNode> {
  const { frequency, type, volume = 1, envelope = PLAIN } = options
  checkNote('tone', options.duration, options.signal, envelope)
  const start = Math.max(options.when ?? 0, context.currentTime)
  const source = new OscillatorNode(context, { frequency, type })
  source.start(start) // before the envelope stops it
  return enveloped(context, source, destination, {
    ...options,
    start,
    volume,
    envelope,
  })
}
