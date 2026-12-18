/**
 * The four moments of a frame, in order: `read` the page (sizes,
 * positions), `update` (compute), `render` (write), and `after`. Reads
 * before writes, so a frame never
 * makes the browser lay the page out twice (Motion's frameloop does the
 * same, with more steps). `after` comes last, once all of theater has
 * written: it is `afterAnimations`' own, for whoever draws what theater
 * moves.
 */
export type Phase = 'read' | 'update' | 'render' | 'after'

/** What a job learns each frame: the time, and how long since the last. */
export interface FrameTime {
  /** The frame's timestamp, in ms (`requestAnimationFrame`'s). */
  now: number
  /** Since the last frame, in ms: at least 1, at most 40. */
  delta: number
}

export type Job = (time: FrameTime) => void

/** Where frames come from: `requestAnimationFrame`, or a test's own. */
export interface FrameSource {
  request(callback: (now: number) => void): void
}

const PHASES: Phase[] = ['read', 'update', 'render', 'after']
/** A tab coming back from the background doesn't jump (Motion's 40 ms). */
const LONGEST_DELTA = 40
/** The first frame after a pause pretends one 60 Hz frame went by. */
const FIRST_DELTA = 1000 / 60

/**
 * One `requestAnimationFrame` for everything theater runs itself (values
 * only): jobs run every frame, phase by phase, until their
 * signal aborts. It sleeps while no job is left. An error in a job is
 * reported and the others keep going.
 *
 *   frames().every('update', ({ delta }) => step(delta), { signal })
 */
export class FrameLoop {
  readonly #source: FrameSource

  readonly #jobs = new Map<Phase, Set<Job>>(
    PHASES.map((phase) => [phase, new Set()]),
  )
  #last: number | null = null
  #awake = false
  /** The timestamp of the frame being run; null between frames. */
  #running: number | null = null

  constructor(source: FrameSource) {
    this.#source = source
  }

  /**
   * The time now, on the frames' own clock: inside a frame its timestamp,
   * so everything started in one frame starts together; between frames
   * the page's `performance.now()` (Motion's sync-time does the same).
   */
  now(): number {
    return this.#running ?? performance.now()
  }

  /** Runs `job` in `phase` of every frame until `signal` aborts. */
  every(phase: Phase, job: Job, options: { signal: AbortSignal }): void {
    if (options.signal.aborted) return
    this.#jobs.get(phase)!.add(job)
    const stop = () => this.#jobs.get(phase)!.delete(job)
    options.signal.addEventListener('abort', stop, { once: true })
    this.#wake()
  }

  /** Runs `job` once, in `phase` of the next frame. */
  next(phase: Phase, job: Job): void {
    const once = new AbortController()
    const run: Job = (time) => {
      once.abort()
      job(time)
    }
    this.every(phase, run, { signal: once.signal })
  }

  /** How many jobs are waiting: none means the loop is asleep. */
  get size(): number {
    return PHASES.reduce((sum, phase) => sum + this.#jobs.get(phase)!.size, 0)
  }

  #wake(): void {
    if (this.#awake) return
    this.#awake = true
    this.#source.request((now) => this.#frame(now))
  }

  #frame(now: number): void {
    const time = { now, delta: this.#deltaTo(now) }
    this.#running = now
    for (const phase of PHASES) this.#run(phase, time)
    this.#running = null
    this.#awake = false
    if (this.size > 0) this.#wake()
    else this.#last = null
  }

  #deltaTo(now: number): number {
    const last = this.#last
    this.#last = now
    if (last === null) return FIRST_DELTA
    return Math.min(Math.max(now - last, 1), LONGEST_DELTA)
  }

  #run(phase: Phase, time: FrameTime): void {
    const jobs = this.#jobs.get(phase)!
    for (const job of [...jobs]) {
      if (!jobs.has(job)) continue // cancelled by a job before it in this frame: a replaced animation must not write again
      try {
        job(time)
      } catch (error) {
        reportError(error)
      }
    }
  }
}

/** The page's frames: `requestAnimationFrame`. */
const animationFrames: FrameSource = {
  request: (callback) => requestAnimationFrame(callback),
}

/** Module-level on purpose: one loop per page, made on first use. */
let shared: FrameLoop | null = null

/**
 * The page's frame loop, made the first time something asks (never at
 * import). Only in a browser: elsewhere there are no frames, and saying
 * so beats a loop that silently never runs.
 */
export function frames(): FrameLoop {
  if (typeof requestAnimationFrame === 'undefined') {
    throw new Error(
      'theater: the frame loop needs a browser (requestAnimationFrame); test values with a FrameLoop over your own FrameSource',
    )
  }
  shared ??= new FrameLoop(animationFrames)
  return shared
}

/**
 * Frames that come after theater's: a callback asked for here runs last
 * in theater's loop, its own `after` phase, once every value has been
 * written, by animations (`update`) and by the scroll (`render`). Give it
 * to a ticker that draws what theater moves, and each frame draws what
 * was written in that same frame; on its own `requestAnimationFrame` the
 * ticker may run first, and draw the frame before. In `render` it would
 * still run before a scroll's write asked for later in the frame.
 *
 *   ticker(() => draw(), { signal, source: afterAnimations })
 */
export const afterAnimations: FrameSource = {
  request(callback) {
    frames().next('after', ({ now }) => callback(now))
  },
}
