import { checkNote, enveloped, PLAIN } from './envelope'
import type { Ending, Envelope } from './envelope'
import type { Voice } from './play'

/** White hisses evenly from low to high; pink falls 3 dB an octave (rain, wind); brown 6 dB (surf, rumble). */
export type NoiseColor = 'white' | 'pink' | 'brown'

export type NoiseOptions = {
  readonly color: NoiseColor
  /** 5 ms up, held whole, 20 ms down when left out: no clicks at either end. */
  readonly envelope?: Envelope
  /** The voice's gain: 1 when left out. */
  readonly volume?: number
  /** When to start, on the context's clock in seconds, as `play`'s: now when left out. */
  readonly when?: number
} & Ending

const COLORS: readonly NoiseColor[] = ['white', 'pink', 'brown']

/** How long each colour's buffer is, in seconds: long enough that its loop isn't heard. */
const BUFFER_SECONDS = 5

/**
 * Each context's noise, one buffer per colour, made on its first use.
 * Module state, never held across an await; a context that goes takes
 * its buffers with it.
 */
const buffers = new WeakMap<BaseAudioContext, Map<NoiseColor, AudioBuffer>>()

/**
 * Noise through an envelope, as a voice: a hit, a breath, wind, the
 * snare of a drum line. Held and released by the same rules as `tone`:
 * for `duration` ms, or until `signal` aborts. Each context makes one
 * buffer of each colour, once, and loops it; every voice starts it at a
 * random place, so two hits in a row don't sound alike. Shape it with
 * the platform's `BiquadFilterNode` between it and its bus.
 *
 *   noise(context, effects, { color: 'white', duration: 40, envelope: { attack: 1, decay: 30, sustain: 0, release: 10 } })
 *   const wind = noise(context, ambience, { color: 'pink', volume: 0.3, signal })
 */
export function noise(
  context: BaseAudioContext,
  destination: AudioNode,
  options: NoiseOptions,
): Voice {
  const { color, volume = 1, envelope = PLAIN } = options
  if (!COLORS.includes(color))
    throw new Error(
      `jungle: noise's color is ${color}; it's 'white', 'pink' or 'brown'`,
    )
  checkNote('noise', options.duration, options.signal, envelope)
  const start = Math.max(options.when ?? 0, context.currentTime)
  let byColor = buffers.get(context)
  if (!byColor) buffers.set(context, (byColor = new Map()))
  let buffer = byColor.get(color)
  if (!buffer) {
    // this context's buffer of this colour, made once at its rate
    const length = Math.round(BUFFER_SECONDS * context.sampleRate)
    buffer = new AudioBuffer({ length, sampleRate: context.sampleRate })
    buffer.copyToChannel(noiseSamples(color, length), 0)
    byColor.set(color, buffer)
  }
  const source = new AudioBufferSourceNode(context, { buffer, loop: true })
  source.start(start, Math.random() * buffer.duration) // before the envelope stops it
  return enveloped(context, source, destination, {
    ...options,
    start,
    volume,
    envelope,
  })
}

/**
 * `length` samples of noise of `color`, its loudest at full scale (1).
 * White is a random number each sample; pink is white through Paul
 * Kellet's filter (within 0.05 dB of -3 dB an octave at 44.1 kHz);
 * brown is white summed with a slight leak, so it drifts instead of
 * jumping. Pink and brown end where they start, so they loop with no
 * jump.
 */
export function noiseSamples(
  color: NoiseColor,
  length: number,
): Float32Array<ArrayBuffer> {
  const data = new Float32Array(length)
  let [b0, b1, b2, b3, b4, b5, b6] = [0, 0, 0, 0, 0, 0, 0]
  let last = 0
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1
    if (color === 'white') data[i] = white
    else if (color === 'pink') {
      b0 = 0.99886 * b0 + white * 0.0555179
      b1 = 0.99332 * b1 + white * 0.0750759
      b2 = 0.969 * b2 + white * 0.153852
      b3 = 0.8665 * b3 + white * 0.3104856
      b4 = 0.55 * b4 + white * 0.5329522
      b5 = -0.7616 * b5 - white * 0.016898
      data[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362
      b6 = white * 0.115926 // after the sum: the sum takes the previous sample's b6
    } else {
      last = (last + 0.02 * white) / 1.02
      data[i] = last
    }
  }
  if (color !== 'white') {
    // the loop closes on itself: a slow slope, level around the middle so
    // the noise stays centred, meets the last sample with the first, so the
    // turn back to the start is no jump (white drifts nowhere: any sample
    // may follow any other)
    const drift = data[length - 1]! - data[0]!
    for (let i = 0; i < length; i++)
      data[i] = data[i]! - drift * (i / (length - 1) - 0.5)
  }
  let loudest = 0
  for (const v of data) loudest = Math.max(loudest, Math.abs(v))
  if (loudest > 0) for (let i = 0; i < length; i++) data[i] = data[i]! / loudest
  return data
}
