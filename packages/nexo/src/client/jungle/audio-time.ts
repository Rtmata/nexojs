/**
 * One reading of the two clocks, as the platform's `AudioTimestamp`: the
 * audio clock's `contextTime` (seconds) that the speakers play at the
 * page's `performanceTime` (ms, as `performance.now()`), and the two ways
 * between them through that reading. Through one reading, a time taken
 * one way and back is the time it was.
 */
export interface AudioClock {
  readonly contextTime: number
  readonly performanceTime: number
  /** A page time, in ms, as the audio clock's time when the speakers play it, in seconds: the `when` that sounds then. */
  toAudioTime(pageTime: number): number
  /** An audio clock time, in seconds, as the page time (ms) when the speakers play it. */
  toPageTime(audioTime: number): number
}

/**
 * Reads the two clocks once: the platform's `getOutputTimestamp`, which
 * counts the output's latency. It means something only while the
 * context runs and once its output has played (a context time above 0);
 * before that, or while the clock stands still, the reading is the
 * context's time now with the page's now. Each call reads again, and two
 * readings differ a little (the audio clock moves in blocks of samples,
 * the page's smoothly): keep one reading to convert both ways.
 *
 *   const clock = audioClock(context)
 *   const when = clock.toAudioTime(event.timeStamp + 200)
 *   trigger(hit, { when })
 *   const heard = clock.toPageTime(when)
 */
export function audioClock(context: AudioContext): AudioClock {
  const timestamp = context.getOutputTimestamp()
  const hasPlayed =
    context.state === 'running' && (timestamp.contextTime ?? 0) > 0
  const contextTime = hasPlayed ? timestamp.contextTime! : context.currentTime
  const performanceTime = hasPlayed
    ? timestamp.performanceTime!
    : performance.now()
  return {
    contextTime,
    performanceTime,
    toAudioTime: (pageTime) =>
      contextTime + (pageTime - performanceTime) / 1000,
    toPageTime: (audioTime) =>
      performanceTime + (audioTime - contextTime) * 1000,
  }
}

/**
 * A page time (`performance.now()`, an event's `timeStamp`, a frame's
 * time, in ms) as the audio clock's time when the speakers play it, in
 * seconds, through a new reading of the clocks: the `when` that sounds
 * at that moment.
 *
 *   trigger(hit, { when: toAudioTime(context, event.timeStamp + 200) })
 */
export function toAudioTime(context: AudioContext, pageTime: number): number {
  return audioClock(context).toAudioTime(pageTime)
}

/**
 * An audio clock time, in seconds, as the page time (ms, as
 * `performance.now()`) when the speakers play it, through a new reading
 * of the clocks: to draw something when a sound is heard.
 *
 *   const heard = toPageTime(context, voiceStart)
 */
export function toPageTime(context: AudioContext, audioTime: number): number {
  return audioClock(context).toPageTime(audioTime)
}
