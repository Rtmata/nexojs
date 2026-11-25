/**
 * The moment the speakers play what the context renders at a time,
 * matched to the page's clock (`performance.now()`): the platform's
 * `getOutputTimestamp`, which counts the output's latency. It means
 * something only while the context runs and once its output has played
 * (a context time above 0); before that, or while the clock stands
 * still, the match is the context's time now with the page's now.
 */
function matchOf(context: AudioContext): {
  readonly contextTime: number
  readonly performanceTime: number
} {
  const { contextTime = 0, performanceTime = 0 } = context.getOutputTimestamp()
  if (context.state === 'running' && contextTime > 0)
    return { contextTime, performanceTime }
  return {
    contextTime: context.currentTime,
    performanceTime: performance.now(),
  }
}

/**
 * A page time (`performance.now()`, an event's `timeStamp`, a frame's
 * time, in ms) as the audio clock's time when the speakers play it, in
 * seconds: the `when` that sounds at that moment.
 *
 *   trigger(hit, { when: toAudioTime(context, event.timeStamp + 200) })
 */
export function toAudioTime(context: AudioContext, pageTime: number): number {
  const { contextTime, performanceTime } = matchOf(context)
  return contextTime + (pageTime - performanceTime) / 1000
}

/**
 * An audio clock time, in seconds, as the page time (ms, as
 * `performance.now()`) when the speakers play it: to draw something
 * when a sound is heard.
 *
 *   const heard = toPageTime(context, voiceStart)
 */
export function toPageTime(context: AudioContext, audioTime: number): number {
  const { contextTime, performanceTime } = matchOf(context)
  return performanceTime + (audioTime - contextTime) * 1000
}
