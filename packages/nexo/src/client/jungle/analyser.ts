/**
 * How loud `analyser`'s input is now, 0 to 1: the root mean square of
 * its last `fftSize` samples (a full-scale sine is about 0.71). For a
 * meter, or to move something with the music. Reads into `into` when
 * given, so a frame needn't make a new array.
 *
 *   const meter = new AnalyserNode(context)
 *   music.connect(meter)
 *   const samples = new Float32Array(meter.fftSize)
 *   ticker(() => (bar.style.scale = `${readLevel(meter, samples)} 1`), { signal })
 */
export function readLevel(
  analyser: AnalyserNode,
  into: Float32Array<ArrayBuffer> = new Float32Array(analyser.fftSize),
): number {
  if (into.length !== analyser.fftSize)
    throw new Error(
      `jungle: readLevel's array has ${into.length} numbers; it needs the analyser's fftSize, ${analyser.fftSize}`,
    )
  analyser.getFloatTimeDomainData(into)
  let sum = 0
  for (const sample of into) sum += sample * sample
  return Math.min(1, Math.sqrt(sum / into.length))
}

/**
 * How loud each band of frequencies is now, low to high, 0 to 1:
 * `analyser.frequencyBinCount` bands, each the analyser's decibels placed
 * between its `minDecibels` (0) and `maxDecibels` (1), as its byte data
 * is but without rounding. Into `into` when given, so a frame needn't
 * make a new array.
 *
 *   const bands = new Float32Array(meter.frequencyBinCount)
 *   readSpectrum(meter, bands)
 */
export function readSpectrum(
  analyser: AnalyserNode,
  into: Float32Array<ArrayBuffer> = new Float32Array(
    analyser.frequencyBinCount,
  ),
): Float32Array<ArrayBuffer> {
  if (into.length !== analyser.frequencyBinCount)
    throw new Error(
      `jungle: readSpectrum's array has ${into.length} numbers; it needs the analyser's frequencyBinCount, ${analyser.frequencyBinCount}`,
    )
  analyser.getFloatFrequencyData(into)
  const { minDecibels, maxDecibels } = analyser
  for (let i = 0; i < into.length; i++) {
    const placed = (into[i]! - minDecibels) / (maxDecibels - minDecibels)
    into[i] = Math.min(1, Math.max(0, placed))
  }
  return into
}
