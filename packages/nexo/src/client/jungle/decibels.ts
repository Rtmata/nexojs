/**
 * A gain in decibels, as mixers and sound designers count it: 1 is
 * 0 dB, half is about -6 dB, 0 is -Infinity.
 *
 *   gainToDecibels(music.gain.value) // -12
 */
export function gainToDecibels(gain: number): number {
  return 20 * Math.log10(gain)
}

/**
 * Decibels as the gain a `GainNode` takes: -6 dB is about 0.5.
 *
 *   music.gain.value = decibelsToGain(-12)
 */
export function decibelsToGain(decibels: number): number {
  return 10 ** (decibels / 20)
}
