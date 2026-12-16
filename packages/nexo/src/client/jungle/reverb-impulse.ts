export interface ReverbImpulseOptions {
  /** How long the tail takes to fall 60 dB, in ms: a room's reverb time (RT60). */
  readonly decay: number
  /** Silence before the tail starts, in ms: the time sound takes to reach the walls and come back. 0 when left out. */
  readonly preDelay?: number
}

/** The gain, as a natural log, the tail has fallen by at its end: 60 dB, 1/1000. */
const LN_GAIN_60_DB_DOWN = Math.log(0.001)

/**
 * A room's impulse response for the platform's `ConvolverNode`, made
 * here instead of loaded: stereo, each channel its own noise, silent for
 * `preDelay` ms, then falling exponentially, 60 dB over `decay` ms.
 * Worked out in one go, at the context's rate; make it once and keep it.
 *
 *   const hall = new ConvolverNode(context, { buffer: reverbImpulse(context, { decay: 2000, preDelay: 20 }) })
 */
export function reverbImpulse(
  context: BaseAudioContext,
  options: ReverbImpulseOptions,
): AudioBuffer {
  const { decay, preDelay = 0 } = options
  if (!(decay > 0))
    throw new Error(
      `jungle: reverbImpulse's decay is ${decay}; it's ms above 0`,
    )
  if (!(preDelay >= 0))
    throw new Error(
      `jungle: reverbImpulse's preDelay is ${preDelay}; it's ms from 0`,
    )
  const rate = context.sampleRate
  const silentSamples = Math.round((preDelay / 1000) * rate)
  const tailSamples = Math.max(1, Math.round((decay / 1000) * rate))
  const buffer = new AudioBuffer({
    numberOfChannels: 2,
    length: silentSamples + tailSamples,
    sampleRate: rate,
  })
  for (let channel = 0; channel < 2; channel++) {
    // each channel its own noise, so the room sounds wide
    const data = buffer.getChannelData(channel)
    for (let i = 0; i < tailSamples; i++)
      data[silentSamples + i] =
        (Math.random() * 2 - 1) *
        Math.exp((LN_GAIN_60_DB_DOWN * i) / tailSamples)
  }
  return buffer
}
