import type { Curve } from '../../shared/theater/curve'
import { InertiaPath } from '../../shared/theater/inertia'
import {
  curveOf,
  delayOf,
  directionOf,
  iterationsOf,
  repeatDelayOf,
  type AnimateOptions,
  type ValueAnimateOptions,
} from '../../shared/theater/options'
import { activeLength, backwards } from '../../shared/theater/part-clock'
import { frames } from './frame'
import { abortError, deferred, isValueTarget, type Playback } from './playback'
import { reducedMotion } from '../motion/reduce'

/** Where a value is at a moment of one iteration, and how long one lasts. */
export interface Track {
  readonly duration: number
  valueAt(ms: number): number
  /** Units per second at `ms`: what a new target starts with. */
  velocityAt(ms: number): number
}

/**
 * Keyframes along a curve: evenly spaced stops, as WAAPI spaces them, and
 * the curve's progress (which may overshoot) placed between them.
 *
 *   new KeyframeTrack([0, 1200], curve).valueAt(400)
 */
export class KeyframeTrack implements Track {
  readonly #keyframes: readonly number[]
  readonly #curve: Curve

  constructor(keyframes: readonly number[], curve: Curve) {
    this.#keyframes = keyframes
    this.#curve = curve
  }

  get duration(): number {
    return this.#curve.duration
  }

  velocityAt(ms: number): number {
    const { index, gaps } = this.#segmentAt(ms)
    const span = this.#keyframes[index + 1]! - this.#keyframes[index]!
    return span * gaps * this.#curve.velocityAt(ms)
  }

  valueAt(ms: number): number {
    const { index, place } = this.#segmentAt(ms)
    const [from, to] = [this.#keyframes[index]!, this.#keyframes[index + 1]!]
    return from + (to - from) * (place - index)
  }

  /** The curve's progress at `ms` across all the gaps, and the gap it is in. */
  #segmentAt(ms: number) {
    const gaps = this.#keyframes.length - 1
    const place = this.#curve.at(ms) * gaps
    const index = Math.min(Math.max(Math.floor(place), 0), gaps - 1)
    return { gaps, place, index }
  }
}

/** WAAPI's timing, for values, and gsap's rest between iterations. */
export interface ValueTiming {
  delay: number
  iterations: number
  direction: PlaybackDirection
  /** Held between one iteration and the next, in ms. */
  repeatDelay: number
}

/**
 * A value animated on theater's frame loop, shaped as WAAPI's
 * `Animation` and moving between its states as WAAPI's does. Each
 * frame it writes where the track is. `finish()` writes the end,
 * `cancel()` writes the start (WAAPI: the effect goes away); aborting the
 * signal stops it where it is. `finished` rejects with an
 * AbortError on both, as WAAPI's does, and with the error when a write
 * throws.
 */
export class ValueAnimation implements Playback {
  readonly #track: Track
  readonly #write: (value: number) => void
  readonly #timing: ValueTiming
  readonly #signal?: AbortSignal

  playbackRate = 1
  #time = 0
  /** When `time` was last moved on, on the frames' clock. */
  #ticked = 0
  #state: AnimationPlayState = 'idle'
  /** The frame job, while it runs. */
  #ticking: AbortController | null = null
  /** The caller's signal is heard only while it has something to stop. */
  #listening: AbortController | null = null
  #done = deferred<ValueAnimation>()

  constructor(
    track: Track,
    write: (value: number) => void,
    timing: ValueTiming,
    signal?: AbortSignal,
  ) {
    this.#track = track
    this.#write = write
    this.#timing = timing
    this.#signal = signal
  }

  /** As WAAPI's: once finished it stays resolved until the animation moves again. */
  get finished(): Promise<ValueAnimation> {
    return this.#done.promise
  }

  get playState(): AnimationPlayState {
    return this.#state
  }

  get currentTime(): number | null {
    return this.#state === 'idle' ? null : this.#time
  }

  /** As WAAPI's: idle or paused, it holds there; running or finished, it runs on from there. */
  set currentTime(ms: CSSNumberish | null) {
    this.#time = Number(ms ?? 0)
    if (this.#state === 'running' || this.#state === 'finished') this.#run()
    else this.#holdHere()
  }

  /** The whole animation, delay and every iteration included. */
  get end(): number {
    return this.#timing.delay + this.#activeDuration
  }

  /** Every iteration's time and the rests between; 0 when one lasts 0, as WAAPI's, even endless (0 × Infinity is no number). */
  get #activeDuration(): number {
    const { iterations, repeatDelay } = this.#timing
    return activeLength({
      length: this.#track.duration,
      iterations,
      repeatDelay,
    })
  }

  play(): void {
    if (this.#signal?.aborted) return this.#fail(abortError())
    if (this.#state === 'running') return
    this.#time = this.#rewound()
    this.#run()
  }

  pause(): void {
    if (this.#state === 'idle') this.#time = this.#rewound()
    this.#hold()
  }

  /** As WAAPI's: it plays backwards, even from paused; if it can't, nothing changes. */
  reverse(): void {
    this.playbackRate = -this.playbackRate
    try {
      this.play()
    } catch (error) {
      this.playbackRate = -this.playbackRate
      throw error
    }
  }

  finish(): void {
    this.#checkFinishable()
    this.#time = this.playbackRate < 0 ? 0 : this.end
    this.#render()
    this.#complete()
  }

  /** Back to the start value; an animation already idle (cancelled, or its signal ended) stays where it is. */
  cancel(): void {
    if (this.#state === 'idle') return
    this.#abortHere()
    this.#write(this.#track.valueAt(0))
  }

  /** How fast the value moves now, in units per second (0 when it isn't). */
  get velocity(): number {
    const local = this.#time - this.#timing.delay
    if (this.#state !== 'running' || local < 0) return 0
    const { duration } = this.#track
    if (local % (duration + this.#timing.repeatDelay) > duration) return 0 // resting
    const within = this.#iterationTime(local)
    const sign = this.#backwardsAt(local) ? -1 : 1
    return sign * this.playbackRate * this.#track.velocityAt(within)
  }

  /** As WAAPI: there is no end to jump to standing still or going forever. */
  #checkFinishable(): void {
    if (this.playbackRate === 0) {
      throw invalidState(
        'theater: an animation at playbackRate 0 cannot finish',
      )
    }
    if (this.playbackRate > 0 && this.end === Infinity) {
      throw invalidState('theater: an endless animation cannot finish')
    }
  }

  /**
   * WAAPI's auto-rewind: outside its run (or idle), playing starts over
   * from the end it plays from; inside, it goes on from where it is.
   */
  #rewound(): number {
    if (this.playbackRate < 0) return this.#rewoundBackwards()
    const outside = this.#state === 'idle' || this.#time < 0
    return outside || this.#time >= this.end ? 0 : this.#time
  }

  #rewoundBackwards(): number {
    const outside = this.#state === 'idle' || this.#time <= 0
    if (!outside && this.#time <= this.end) return this.#time
    if (this.end === Infinity) {
      throw invalidState(
        'theater: an endless animation has no end to play back from',
      )
    }
    return this.end
  }

  #run(): void {
    this.#renew()
    this.#state = 'running'
    this.#listen()
    this.#loop()
    this.#update()
  }

  #hold(): void {
    this.#renew()
    this.#state = 'paused'
    this.#listen()
    this.#stopTicking()
  }

  #holdHere(): void {
    this.#hold()
    this.#render()
  }

  #complete(): void {
    this.#state = 'finished'
    this.#detach()
    this.#done.resolve(this)
  }

  /** Stops where it is, as the signal's abort does (cancel then writes the start). */
  #abortHere(): void {
    if (this.#state === 'idle') return
    this.#fail(abortError())
  }

  /** Back to idle; as WAAPI's cancel, `finished` rejects and a new one waits for the next play. */
  #fail(reason: unknown): void {
    this.#state = 'idle'
    this.#detach()
    this.#done.reject(reason)
    this.#done = deferred()
  }

  /** WAAPI: leaving the finished state makes a new `finished`; until then it stays resolved. */
  #renew(): void {
    if (this.#state === 'finished') this.#done = deferred()
  }

  /** Stops ticking and stops listening to the signal: nothing of it is left running. */
  #detach(): void {
    this.#stopTicking()
    this.#unlisten()
  }

  /** Heard while running or paused, so a finished or idle one leaves nothing on the signal. */
  #listen(): void {
    if (!this.#signal || this.#listening) return
    this.#listening = new AbortController()
    const options = { once: true, signal: this.#listening.signal }
    this.#signal.addEventListener('abort', () => this.#abortHere(), options)
  }

  #unlisten(): void {
    this.#listening?.abort()
    this.#listening = null
  }

  /**
   * Runs on real time, as an element's animation does: each frame moves
   * it by the time since the one before, however long, not by the loop's
   * capped delta, so a value and an element started together stay
   * together on a slow page. It starts counting now, not a frame ago.
   */
  #loop(): void {
    this.#stopTicking()
    this.#ticking = new AbortController()
    const loop = frames()
    this.#ticked = loop.now()
    const tick = ({ now }: { now: number }) => this.#tick(now)
    loop.every('update', tick, { signal: this.#ticking.signal })
  }

  #stopTicking(): void {
    this.#ticking?.abort()
    this.#ticking = null
  }

  #tick(now: number): void {
    // a frame's timestamp can be a little before the moment it started
    const elapsed = Math.max(now - this.#ticked, 0)
    this.#ticked = now
    const next = this.#time + elapsed * this.playbackRate
    this.#time = Math.min(Math.max(next, 0), this.end)
    this.#update()
  }

  /** Writes where it is; at the end it plays toward, it is finished. A write that aborted the signal ended it there. */
  #update(): void {
    this.#render()
    if (this.#state === 'idle') return
    const past =
      this.playbackRate < 0 ? this.#time <= 0 : this.#time >= this.end
    if (past) this.#complete()
  }

  /**
   * A write that throws ends the animation with that error: rethrown, so
   * the frame loop reports it once, and the job is already gone.
   */
  #render(): void {
    try {
      this.#draw()
    } catch (error) {
      this.#fail(error)
      throw error
    }
  }

  #draw(): void {
    const local = this.#time - this.#timing.delay
    if (local < 0) return
    this.#write(this.#track.valueAt(this.#iterationTime(local)))
  }

  #backwardsAt(local: number): boolean {
    if (this.#track.duration === 0) return false
    return backwards(this.#timing.direction, this.#iterationOf(local))
  }

  /** The time inside the current iteration, direction applied; resting after one, its end. */
  #iterationTime(local: number): number {
    const { duration } = this.#track
    if (duration === 0) return 0
    const clamped = Math.min(local, this.#activeDuration)
    const iteration = this.#iterationOf(local)
    const cycle = duration + this.#timing.repeatDelay
    const within = Math.min(clamped - iteration * cycle, duration)
    return backwards(this.#timing.direction, iteration)
      ? duration - within
      : within
  }

  /**
   * Which iteration `local` is in, as WAAPI's "current iteration": whole
   * iterations passed (each with the rest after it), up to the last one
   * started (`ceil - 1`). So 1.5 iterations end halfway through iteration
   * 1, a whole number ends at the end of its last one, not the start of
   * the next, and 0 stays at the start of iteration 0.
   */
  #iterationOf(local: number): number {
    const { duration } = this.#track
    if (duration === 0) return 0
    const { iterations, repeatDelay } = this.#timing
    const cycle = duration + repeatDelay
    const passed = Math.floor(Math.min(local, this.#activeDuration) / cycle)
    return Math.max(Math.min(passed, Math.ceil(iterations) - 1), 0)
  }
}

function invalidState(message: string): DOMException {
  return new DOMException(message, 'InvalidStateError')
}

/**
 * Whether `animate`'s arguments ask for a value: numbers, and somewhere to
 * write them. Decided by both, so an empty list of elements stays a list.
 */
export function isValueCall(
  first: unknown,
  second: unknown,
): first is readonly number[] {
  const numbers =
    Array.isArray(first) && first.every((v) => typeof v === 'number')
  return numbers && isValueTarget(second)
}

/**
 * A value's track from theater's options: keyframes along the
 * curve, or a fling from the first one; time divided by `speed`.
 * The one builder for `animate` and a sequence's value parts.
 *
 *   valueTrack([0, 1200], { duration: 800 }, pageSpeed())
 */
export function valueTrack(
  keyframes: readonly number[],
  options: ValueAnimateOptions,
  speed: number,
): Track {
  checkKeyframes(keyframes, options)
  checkNoComposite(options)
  if (!options.inertia)
    return new KeyframeTrack(keyframes, curveOf(options, speed))
  return atSpeedTrack(new InertiaPath(keyframes[0]!, options.inertia), speed)
}

function checkKeyframes(
  keyframes: readonly number[],
  options: ValueAnimateOptions,
): void {
  if (keyframes.length >= (options.inertia ? 1 : 2)) return
  throw new RangeError(
    'theater: animating a value needs at least two keyframes (or inertia and a start)',
  )
}

/** The types keep composite off a value; this says so to JavaScript. */
function checkNoComposite(options: ValueAnimateOptions): void {
  if (!('composite' in options) || options.composite === undefined) return
  throw new TypeError(
    'theater: composite is for elements; a value has nothing under it to add to',
  )
}

function atSpeedTrack(track: Track, speed: number): Track {
  if (speed === 1) return track
  return {
    duration: track.duration / speed,
    valueAt: (ms) => track.valueAt(ms * speed),
    velocityAt: (ms) => track.velocityAt(ms * speed) * speed,
  }
}

/**
 * Starts a value on `track` with theater's options. Reduced motion
 * leaves it alone unless `reduce: 'jump'`, which ends it at once.
 *
 *   startValue(valueTrack([0, 100], options, 1), write, options, 1)
 */
export function startValue(
  track: Track,
  write: (value: number) => void,
  options: AnimateOptions,
  speed: number,
): ValueAnimation {
  const jumps = reducedMotion() && options.reduce === 'jump'
  const timing = valueTiming(options, speed)
  if (jumps) timing.iterations = 1 // as an element's: a jump is one 0 ms run, so even an endless one ends
  const animation = new ValueAnimation(track, write, timing, options.signal)
  // an aborted signal stops it before it writes anything, jump or not (play says so)
  if (jumps && !options.signal?.aborted) animation.finish()
  else animation.play()
  return animation
}

/** WAAPI's timing for a value, checked; time divided by the page's speed. */
function valueTiming(options: AnimateOptions, speed: number): ValueTiming {
  return {
    delay: delayOf(options) / speed,
    iterations: iterationsOf(options),
    direction: directionOf(options),
    repeatDelay: repeatDelayOf(options) / speed,
  }
}
