/** A curve over progress, 0 to 1: theater's easings are ones (`cubicOut`), and so is any function `t → t`. */
export type Easing = (t: number) => number

export interface RampToOptions {
  /** How long the ramp takes, in ms; 0 sets the value at once. */
  readonly duration: number
  /** The shape of the way there: linear when left out. */
  readonly easing?: Easing
  /** Stops the ramp where it is. */
  readonly signal?: AbortSignal
}

/**
 * Each param's latest ramp, by the controller of its listener on that
 * ramp's signal: a new ramp on the param stops the one before from
 * listening, so aborting an old ramp's signal never stops a newer one.
 * Module state, never held across an await.
 */
const listening = new WeakMap<AudioParam, AbortController>()

/**
 * Moves an `AudioParam` from where it is now to `value` on `context`'s
 * clock, along `easing`: a volume fade, a filter sweep, a pan. Called
 * again before it ends, it turns from wherever it has got to, with no
 * jump.
 *
 *   rampTo(context, music.gain, 0, { duration: 1000 })
 *   rampTo(context, voice.volume, 1, { duration: 400, easing: cubicOut })
 */
export function rampTo(
  context: BaseAudioContext,
  param: AudioParam,
  value: number,
  options: RampToOptions,
): void {
  const { duration, easing = (t: number) => t, signal } = options
  if (!(duration >= 0 && Number.isFinite(duration)))
    throw new Error(
      `jungle: rampTo's duration is ${duration}; it's ms from 0, and 0 sets the value at once`,
    )
  if (signal?.aborted) return
  listening.get(param)?.abort()
  listening.delete(param)
  const now = context.currentTime
  const from = param.value
  param.cancelScheduledValues(now) // every change still to come, a ramp under way included
  if (duration === 0) {
    param.setValueAtTime(value, now)
    return
  }
  {
    // the easing as straight ramps between stops 10 ms apart, as theater
    // samples one for CSS; ramps, not one value curve: Firefox can't
    // cancel a value curve under way, so it couldn't be turned
    const stops = Math.max(1, Math.ceil(duration / 10))
    param.setValueAtTime(from, now)
    for (let i = 1; i <= stops; i++)
      param.linearRampToValueAtTime(
        from + (value - from) * easing(i / stops),
        now + (duration / 1000) * (i / stops),
      )
  }
  if (signal) {
    const controller = new AbortController()
    listening.set(param, controller)
    const hold = () => {
      const time = context.currentTime
      const where = param.value
      param.cancelScheduledValues(time)
      param.setValueAtTime(where, time)
    }
    signal.addEventListener('abort', hold, {
      once: true,
      signal: controller.signal,
    })
  }
}
