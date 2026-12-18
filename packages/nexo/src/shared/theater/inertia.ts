import {
  oscillatorOf,
  physicsOf,
  restTime,
  type Oscillator,
  type Release,
  type SpringOptions,
} from './spring'

/** A flung value, slowing down by itself. */
export interface InertiaOptions {
  /** Speed at release, in units per second (panel `gesture`, a wheel…). */
  velocity?: number
  /** How far it goes: 1 keeps the release speed at the start. 0.8 by default. */
  power?: number
  /** How long it takes to slow down, in ms. 700 by default. */
  timeConstant?: number
  /** Where it must stay; past an edge it springs back to it. */
  bounds?: { min?: number; max?: number }
  /** The spring at an edge (either form). Motion's 500 / 10 by default. */
  edge?: SpringOptions
  /** Where it may stop: a function, or the points to choose the nearest of. */
  snap?: ((value: number) => number) | number[]
  /** Resting: this close to the end, in units. Half a pixel by default. */
  restDelta?: number
  /** Resting: slower than this, in units per second. */
  restSpeed?: number
}

type Defaults = Required<
  Pick<
    InertiaOptions,
    'power' | 'timeConstant' | 'edge' | 'restDelta' | 'restSpeed'
  >
>

const DEFAULTS: Defaults = {
  power: 0.8,
  timeConstant: 700,
  edge: { stiffness: 500, damping: 10 },
  restDelta: 0.5,
  restSpeed: 2,
}

/** The decay: the target minus a gap that shrinks by e every time constant. */
class Decay {
  readonly #gap: number

  constructor(
    readonly target: number,
    gap: number,
    readonly timeConstantSeconds: number,
  ) {
    this.#gap = gap
  }

  valueAt(seconds: number): number {
    const shrink = Math.exp(-seconds / this.timeConstantSeconds)
    return this.target - this.#gap * shrink
  }

  velocityAt(seconds: number): number {
    const shrink = Math.exp(-seconds / this.timeConstantSeconds)
    return (this.#gap / this.timeConstantSeconds) * shrink
  }

  /** When it crosses `edge` on its way to a target past it, in seconds. */
  crossing(edge: number): number {
    const left = (this.target - edge) / this.#gap
    return -this.timeConstantSeconds * Math.log(left)
  }

  /** When, in seconds, the gap left is under `delta` and its speed under `speed`. */
  restsAfter(delta: number, speed: number): number {
    const gap = Math.abs(this.#gap)
    const close =
      gap <= delta ? 0 : this.timeConstantSeconds * Math.log(gap / delta)
    const startSpeed = gap / this.timeConstantSeconds
    const slow =
      startSpeed <= speed
        ? 0
        : this.timeConstantSeconds * Math.log(startSpeed / speed)
    return Math.max(close, slow)
  }
}

/** The spring at an edge, after the decay reached it at `start` seconds. */
interface Bounce {
  start: number
  edge: number
  oscillator: Oscillator
}

/**
 * Where a flung value goes, in its own units: it decays from the
 * release speed toward a target (`snap` moves the target), and when it
 * would cross an edge it hands its speed to the edge spring. Not a 0 → 1
 * curve: its end is computed and may even be where it started.
 *
 *   const path = new InertiaPath(0, { velocity: -1800, bounds: { min: -4000, max: 0 } })
 *   path.to           // where it rests
 *   path.valueAt(100) // where it is 100 ms in
 */
export class InertiaPath {
  readonly to: number
  readonly duration: number
  readonly #decay: Decay
  readonly #bounce: Bounce | null
  readonly #options: InertiaOptions & Defaults

  constructor(
    readonly from: number,
    options: InertiaOptions,
  ) {
    // each option or its default: one given as undefined takes the default too
    this.#options = {
      ...options,
      power: options.power ?? DEFAULTS.power,
      timeConstant: options.timeConstant ?? DEFAULTS.timeConstant,
      edge: options.edge ?? DEFAULTS.edge,
      restDelta: options.restDelta ?? DEFAULTS.restDelta,
      restSpeed: options.restSpeed ?? DEFAULTS.restSpeed,
    }
    const velocity = checkedFinite('velocity', options.velocity ?? 0)
    const power = checkedFinite('power', this.#options.power)
    const delta = checkedPositive('restDelta', this.#options.restDelta)
    const speed = checkedPositive('restSpeed', this.#options.restSpeed)

    // the decay: from the release speed toward a target, which snap may move
    {
      const seconds = checkedTimeConstant(this.#options.timeConstant) / 1000
      const target = snapped(from + power * velocity * seconds, options.snap)
      this.#decay = new Decay(target, target - from, seconds)
    }

    // the edge spring, if any: at once when released outside the bounds, else where the decay crosses an edge
    const edgeReleasedPast = this.#outside(from)
    const edgeCrossed = this.#outside(this.#decay.target)
    if (edgeReleasedPast !== null) {
      const release = { offset: from - edgeReleasedPast, velocity }
      this.#bounce = this.#springFrom(0, edgeReleasedPast, release)
    } else if (edgeCrossed !== null) {
      const start = this.#decay.crossing(edgeCrossed)
      const release = { offset: 0, velocity: this.#decay.velocityAt(start) }
      this.#bounce = this.#springFrom(start, edgeCrossed, release)
    } else this.#bounce = null
    this.to = this.#bounce?.edge ?? this.#decay.target

    // when it rests: close enough to the end and slow enough
    this.duration = this.#bounce
      ? this.#bounce.start * 1000 +
        restTime(this.#bounce.oscillator, { delta, speed })
      : Math.ceil(this.#decay.restsAfter(delta, speed) * 1000)
  }

  valueAt(ms: number): number {
    if (ms >= this.duration) return this.to // exactly where it rests: on the snap point, on the edge
    const seconds = Math.max(ms, 0) / 1000
    if (this.#bounce && seconds >= this.#bounce.start) {
      const offset = this.#bounce.oscillator.offset(
        seconds - this.#bounce.start,
      )
      return this.#bounce.edge + offset
    }
    return this.#decay.valueAt(seconds)
  }

  /** Units per second: what a new target starts with. */
  velocityAt(ms: number): number {
    if (ms >= this.duration) return 0
    const seconds = Math.max(ms, 0) / 1000
    if (this.#bounce && seconds >= this.#bounce.start) {
      return this.#bounce.oscillator.velocity(seconds - this.#bounce.start)
    }
    return this.#decay.velocityAt(seconds)
  }

  /** The edge `value` is past, or null when it's inside. */
  #outside(value: number): number | null {
    const { min = -Infinity, max = Infinity } = this.#options.bounds ?? {}
    if (value < min) return min
    if (value > max) return max
    return null
  }

  #springFrom(start: number, edge: number, release: Release): Bounce {
    return {
      start,
      edge,
      oscillator: oscillatorOf(physicsOf(this.#options.edge), release),
    }
  }
}

/** NaN or Infinity would make a path that never ends, silently. */
function checkedFinite(name: string, value: number): number {
  if (Number.isFinite(value)) return value
  throw new RangeError(
    `theater: inertia's ${name} must be a finite number, got ${value}`,
  )
}

/** 0 would never be reached (the gap and speed only shrink toward it). */
function checkedPositive(name: string, value: number): number {
  if (value > 0 && Number.isFinite(value)) return value
  throw new RangeError(
    `theater: inertia's ${name} must be a finite number above 0, got ${value}`,
  )
}

/** A negative one would grow the gap instead of closing it; 0 divides by zero. */
function checkedTimeConstant(ms: number): number {
  if (ms > 0 && Number.isFinite(ms)) return ms
  throw new RangeError(
    `theater: inertia's timeConstant is in ms and above 0, got ${ms}`,
  )
}

/** Where `value` stops once `snap` has its say. */
function snapped(value: number, snap: InertiaOptions['snap']): number {
  if (snap === undefined) return value
  if (typeof snap !== 'function' && snap.length === 0)
    throw new RangeError('theater: inertia snap needs at least one point')
  const target =
    typeof snap === 'function'
      ? snap(value)
      : snap.reduce((best, point) =>
          Math.abs(point - value) < Math.abs(best - value) ? point : best,
        )
  if (Number.isFinite(target)) return target
  throw new RangeError(
    `theater: inertia's snap must give a finite number, got ${target}`,
  )
}
