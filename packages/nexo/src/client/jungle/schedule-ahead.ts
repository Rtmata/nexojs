/** A stretch of the audio clock to place sounds in, in seconds, as `when`: from `from`, up to `to`. */
export interface AudioWindow {
  readonly from: number
  readonly to: number
}

export interface ScheduleAheadOptions {
  /** How far past the clock each window reaches, in ms: 100 when left out. It wakes about twice in that time. */
  readonly lookahead?: number
  /** Required: nothing else ends it. Aborting stops its timer. */
  readonly signal: AbortSignal
}

/**
 * The two clocks of web.dev's "A tale of two clocks": a timer wakes
 * about every `lookahead / 2` ms and calls `fn` with the next window of
 * the audio clock, up to `lookahead` ms past it, and `fn` places the
 * sounds that fall inside with `when`. The timer is loose; the audio
 * clock is exact to the sample. The windows follow each other with no
 * gap and no overlap, the first from now: a wake that comes late gets a
 * window that starts where the last one ended, already past, so nothing
 * is skipped (a sound placed in the past plays at once). On a clock
 * that stands still (a suspended context) nothing new comes due, and
 * `fn` isn't called. The timer runs in a worker, whose timers the browser
 * holds back less than the page's (in a background tab above all); `fn`
 * still runs on the page, so a busy page delays it, and the next window
 * then reaches back to where the last one ended. Tempo, notes and parts
 * are yours: `nextBeat` finds the beats inside a window.
 *
 *   scheduleAhead(context, ({ from, to }) => {
 *     for (let beat = nextBeat(from, { bpm: 120, start: songStart }); beat < to; beat += 0.5)
 *       tone(context, music, { frequency: 440, type: 'square', duration: 50, when: beat })
 *   }, { signal })
 */
export function scheduleAhead(
  context: BaseAudioContext,
  fn: (window: AudioWindow) => void,
  options: ScheduleAheadOptions,
): void {
  const { lookahead = 100, signal } = options
  if (!(lookahead > 0))
    throw new Error(
      `jungle: scheduleAhead's lookahead is ${lookahead}; it's ms above 0`,
    )
  if (signal.aborted) return
  let placedUpTo = context.currentTime
  const next = () => {
    const to = Math.max(placedUpTo, context.currentTime + lookahead / 1000)
    if (to === placedUpTo) return // the clock stood still: nothing new is due
    const from = placedUpTo
    placedUpTo = to
    fn({ from, to })
  }
  {
    // the timer, in a worker made from a Blob, as Tone.js's Ticker:
    // the browser throttles a worker's timers less than the page's.
    // Made and tied to the signal before the first window: that window
    // may end the piece (abort), and the worker must end with it
    const code = `const tick = () => { postMessage(0); setTimeout(tick, ${lookahead / 2}) }
setTimeout(tick, ${lookahead / 2})`
    const url = URL.createObjectURL(
      new Blob([code], { type: 'text/javascript' }),
    )
    const refused = () =>
      new Error(
        "jungle: scheduleAhead's timer worker didn't start: the page's Content-Security-Policy must allow it, with worker-src 'self' blob:",
      )
    let timer: Worker
    try {
      timer = new Worker(url)
    } catch {
      URL.revokeObjectURL(url)
      throw refused() // refused on the spot (an engine may say so later, as an error event)
    }
    const end = () => {
      timer.terminate()
      URL.revokeObjectURL(url)
    }
    timer.addEventListener('message', next, { signal }) // a tick already sent isn't heard after the abort
    timer.addEventListener('error', () => (end(), reportError(refused())), {
      signal,
    })
    signal.addEventListener('abort', end, { once: true })
  }
  next() // the first window now, not a wake later
}
