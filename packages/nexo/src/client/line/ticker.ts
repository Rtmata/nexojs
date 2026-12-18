/** What each tick learns: the frame's time, and how long since the last one. */
export interface FrameTime {
  /** The frame's timestamp, in ms (`requestAnimationFrame`'s, or the source's). */
  readonly now: number
  /** Since the last frame, in ms, at most `maxDt`. */
  readonly dt: number
}

/** Where frames come from: `requestAnimationFrame` by default, or any clock with this shape. */
export interface FrameSource {
  request(callback: (now: number) => void): void
}

export interface TickerOptions {
  /** Stops the ticker. */
  readonly signal: AbortSignal
  /** Another clock, as a value (a test's, a game's fixed step). */
  readonly source?: FrameSource
  /** The longest `dt` a tick gets, in ms: 40 by default, so a tab back from the background doesn't jump. */
  readonly maxDt?: number
}

/** The first tick pretends one 60 Hz frame went by. */
const FIRST_DT = 1000 / 60

/**
 * Calls `tick` every frame until `signal` aborts. What a frame does is
 * written in `tick`, in order, where you can read it. An error in `tick`
 * is reported, and the next frame still comes.
 *
 *   ticker(({ dt }) => {
 *     ship.x += 0.06 * dt
 *     draw(renderer, stage)
 *   }, { signal })
 */
export function ticker(
  tick: (time: FrameTime) => void,
  options: TickerOptions,
): void {
  const maxDt = checkedMaxDt(options.maxDt ?? 40)
  if (options.signal.aborted) return
  new Ticker(
    tick,
    options.source ?? animationFrames(),
    maxDt,
    options.signal,
  ).next()
}

class Ticker {
  readonly #tick: (time: FrameTime) => void
  readonly #source: FrameSource
  readonly #maxDt: number
  readonly #signal: AbortSignal

  #last: number | null = null

  constructor(
    tick: (time: FrameTime) => void,
    source: FrameSource,
    maxDt: number,
    signal: AbortSignal,
  ) {
    this.#tick = tick
    this.#source = source
    this.#maxDt = maxDt
    this.#signal = signal
  }

  next(): void {
    this.#source.request((now) => this.#frame(now))
  }

  #frame(now: number): void {
    if (this.#signal.aborted) return
    const dt = this.#last === null ? FIRST_DT : Math.max(0, now - this.#last)
    this.#last = now
    try {
      this.#tick({ now, dt: Math.min(dt, this.#maxDt) })
    } catch (error) {
      reportError(error)
    }
    this.next()
  }
}

/** The platform's frames, a dedicated worker's too (Chromium, Firefox and WebKit have them); a worker without them needs a `source`. */
function animationFrames(): FrameSource {
  if (typeof requestAnimationFrame === 'function')
    return { request: (callback) => void requestAnimationFrame(callback) }
  throw new Error(
    'line: there is no requestAnimationFrame here (a worker in this browser); give ticker a source',
  )
}

function checkedMaxDt(maxDt: number): number {
  if (Number.isFinite(maxDt) && maxDt > 0) return maxDt
  throw new RangeError(
    `line: maxDt is ${maxDt}; it's a number of ms above 0, such as 40`,
  )
}
