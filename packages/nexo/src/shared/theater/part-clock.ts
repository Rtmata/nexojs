/**
 * Where a part of a sequence is at each moment of the sequence: the
 * time a sequence's parts read, so a whole sequence can repeat (and
 * alternate) as one, as Web Animations Level 2's group effects do.
 *
 * A clock is a list of points: straight lines between them, and two
 * points at one `at` a jump, the later one winning (as CSS `linear()`).
 * It covers one iteration of the whole sequence, from 0 to its length.
 */

export interface ClockPoint {
  /** The moment of the sequence, in ms. */
  at: number
  value: number
}

export type Clock = readonly ClockPoint[]

/** A part's own timing inside what holds it. */
export interface Run {
  /** When it starts, in ms of what holds it. */
  start: number
  /** One iteration, in ms. */
  length: number
  /** Finite: something endless has no place in a sequence. */
  iterations: number
  direction: PlaybackDirection
  /** Held between one iteration and the next, in ms (gsap's `repeatDelay`). */
  repeatDelay: number
}

/**
 * How long `iterations` iterations of `length` ms last, with `repeatDelay` ms
 * between each two (none after the last). An iteration of no length
 * has nothing to rest from: 0, as WAAPI's 0 × Infinity is.
 */
export function activeLength({
  length,
  iterations,
  repeatDelay,
}: Pick<Run, 'length' | 'iterations' | 'repeatDelay'>): number {
  if (length === 0 || iterations === 0) return 0
  const rests =
    repeatDelay === 0 ? 0 : repeatDelay * (Math.ceil(iterations) - 1) // 0 × Infinity is no number
  return length * iterations + rests
}

/** Time running straight from 0 to `length`: the clock of a whole sequence's own parts. */
export function steady(length: number): Clock {
  return [
    { at: 0, value: 0 },
    { at: length, value: length },
  ]
}

/**
 * Where `run` is inside its current iteration, 0 to 1 with its direction
 * applied (WAAPI's directed progress), at each moment of `[0, span]`: its
 * first state before it starts and its last after it ends.
 *
 *   runClock({ start: 100, length: 200, iterations: 2, direction: 'alternate' }, 600)
 *   // 0 until 100, up to 1 at 300, back to 0 at 500, 0 until 600
 */
export function runClock(run: Run, span: number): Clock {
  const { start, length, iterations, direction, repeatDelay } = run
  if (!Number.isFinite(iterations)) {
    throw new RangeError(
      'theater: an endless segment has no end for a sequence to place',
    )
  }
  const end = start + activeLength(run)
  const first = directed(direction, 0, 0)
  const points: ClockPoint[] = [
    { at: 0, value: first },
    { at: start, value: first },
  ]
  if (length > 0) {
    const count = Math.ceil(iterations)
    for (let k = 0; k < count; k++) {
      const from = start + k * (length + repeatDelay)
      const within = Math.min(k + 1, iterations) - k
      const ended = directed(direction, k, within)
      points.push(
        { at: from, value: directed(direction, k, 0) },
        { at: from + within * length, value: ended },
      )
      // the rest holds where it ended, until the next one starts
      if (k < count - 1)
        points.push({ at: from + length + repeatDelay, value: ended })
    }
  }
  const last = lastProgress(direction, iterations)
  points.push({ at: end, value: last }, { at: span, value: last })
  return deduplicated(points)
}

/**
 * Where it ends, as WAAPI's after phase: a whole number of iterations ends
 * at the end of the last one, a fraction partway through the next, none
 * at the start.
 */
function lastProgress(
  direction: PlaybackDirection,
  iterations: number,
): number {
  if (iterations === 0) return directed(direction, 0, 0)
  const whole = Number.isInteger(iterations)
  const index = whole ? iterations - 1 : Math.floor(iterations)
  return directed(direction, index, whole ? 1 : iterations - index)
}

/** Progress `within` iteration `index`, turned back on the iterations that run backwards. */
function directed(
  direction: PlaybackDirection,
  index: number,
  within: number,
): number {
  return backwards(direction, index) ? 1 - within : within
}

/** Whether iteration `index` plays backwards, as WAAPI's directed progress says. */
export function backwards(
  direction: PlaybackDirection,
  index: number,
): boolean {
  const odd = index % 2 === 1
  return (
    direction === 'reverse' ||
    (direction === 'alternate' && odd) ||
    (direction === 'alternate-reverse' && !odd)
  )
}

/**
 * The moments, in ms of what holds `run`, at which its own time reaches
 * `at` moving forwards: once in each iteration that plays forwards and
 * gets that far, never in one played backwards. Only those after `from`
 * and up to `to`, so an endless run can be asked a stretch at a time.
 * A run of no length passes once, as it takes no time
 * (`activeLength`). What a sequence's function segments run on.
 *
 *   forwardPasses({ start: 0, length: 100, iterations: 3, direction: 'alternate', repeatDelay: 0 }, 40)
 *   // [40, 240]: the second iteration plays backwards
 */
export function forwardPasses(
  run: Run,
  at: number,
  from = -Infinity,
  to = Infinity,
): number[] {
  const { start, length, iterations, direction, repeatDelay } = run
  const cycle = length + repeatDelay
  const started = Math.ceil(iterations) // a part-iteration is one started too
  const count = length === 0 ? Math.min(1, started) : started
  // the iterations from the one `from` falls in to the one `to` falls in
  const first =
    length === 0 || from === -Infinity
      ? 0
      : Math.max(0, Math.floor((from - start) / cycle))
  const last =
    length === 0 || to === Infinity
      ? count - 1
      : Math.min(count - 1, Math.floor((to - start) / cycle))
  const moments: number[] = []
  for (let k = first; k <= last; k++) {
    if (backwards(direction, k)) continue
    const within = Math.min(k + 1, iterations) - k // a last part-iteration plays only so far
    const moment = start + k * cycle + at
    if (at <= within * length && moment > from && moment <= to)
      moments.push(moment)
  }
  return moments
}

/** Every value multiplied by `factor`: progress into time. */
export function scaled(clock: Clock, factor: number): Clock {
  return clock.map((point) => ({ at: point.at, value: point.value * factor }))
}

/**
 * The value at `t`: `right` as the later point wins (and coming from
 * after), `left` coming from before.
 */
export function valueAt(
  clock: Clock,
  t: number,
  side: 'left' | 'right' = 'right',
): number {
  return side === 'right' ? rightAt(clock, t) : leftAt(clock, t)
}

function rightAt(clock: Clock, t: number): number {
  const i = clock.findLastIndex((p) => p.at <= t)
  if (i === -1) return clock[0]!.value
  if (i === clock.length - 1) return clock[i]!.value
  return along(clock[i]!, clock[i + 1]!, t)
}

function leftAt(clock: Clock, t: number): number {
  const j = clock.findIndex((p) => p.at >= t)
  if (j === -1) return clock[clock.length - 1]!.value
  if (j === 0 || clock[j]!.at === t) return clock[j]!.value
  return along(clock[j - 1]!, clock[j]!, t)
}

function along(a: ClockPoint, b: ClockPoint, t: number): number {
  return a.value + ((b.value - a.value) * (t - a.at)) / (b.at - a.at)
}

/**
 * `inner` read at the times `outer` gives: the clock of a part inside a
 * nested sequence, in the moments of the sequence that holds it all.
 * Jumps in either are kept where they land.
 */
export function compose(outer: Clock, inner: Clock): Clock {
  const points: ClockPoint[] = []
  for (let i = 0; i < outer.length - 1; i++) {
    const [a, b] = [outer[i]!, outer[i + 1]!]
    if (a.at === b.at) continue // a jump: the next stretch starts where it lands
    if (a.value === b.value) {
      const held = rightAt(inner, a.value)
      points.push({ at: a.at, value: held }, { at: b.at, value: held })
      continue
    }
    const timeOf = (u: number) =>
      a.at + ((u - a.value) / (b.value - a.value)) * (b.at - a.at)
    const up = b.value > a.value
    const [low, high] = up ? [a.value, b.value] : [b.value, a.value]
    const between = inner.filter((p) => p.at > low && p.at < high)
    points.push({ at: a.at, value: rightAt(inner, a.value) })
    if (!up) points.push({ at: a.at, value: leftAt(inner, a.value) })
    for (const p of up ? between : between.toReversed()) {
      points.push({ at: timeOf(p.at), value: p.value })
    }
    const end = up ? leftAt(inner, b.value) : rightAt(inner, b.value)
    points.push({ at: b.at, value: end })
  }
  // where it ends: the later point wins at the very end too, so a jump there is kept
  const last = outer[outer.length - 1]!
  points.push({ at: last.at, value: rightAt(inner, last.value) })
  return deduplicated(points)
}

/** Points repeated one after another say nothing more. */
function deduplicated(points: ClockPoint[]): ClockPoint[] {
  return points.filter((p, i) => {
    const before = points[i - 1]
    return !before || before.at !== p.at || before.value !== p.value
  })
}

/** One stop of `linear()` every 10 ms where the part moves, as theater samples easings. */
const MS_PER_STOP = 10
const DECIMALS = 10
const PERCENT_DECIMALS = 5

/**
 * The clock as a CSS `linear()` easing over one iteration of `total` ms,
 * each value turned into the part's progress by `progress` (its own
 * easing): what the browser runs to play the part at its place.
 *
 *   cssOf(runClock(run, 1000), 1000, (f) => curve.at(f * curve.duration))
 */
export function cssOf(
  clock: Clock,
  total: number,
  progress: (fraction: number) => number,
): string {
  if (total === 0) {
    const end = rounded(progress(clock[clock.length - 1]!.value))
    return `linear(${end}, ${end})`
  }
  const stops: string[] = []
  const add = (at: number, fraction: number) => {
    const stop = `${rounded(progress(fraction))} ${percent(at / total)}`
    if (stops[stops.length - 1] !== stop) stops.push(stop)
  }
  for (let i = 0; i < clock.length - 1; i++) {
    const [a, b] = [clock[i]!, clock[i + 1]!]
    if (a.at === b.at) {
      // a jump: both its sides at one input, the one at the very end too
      add(a.at, a.value)
      add(b.at, b.value)
      continue
    }
    const count =
      a.value === b.value
        ? 1
        : Math.max(1, Math.ceil((b.at - a.at) / MS_PER_STOP))
    for (let s = 0; s <= count; s++) {
      const share = s / count
      add(a.at + (b.at - a.at) * share, a.value + (b.value - a.value) * share)
    }
  }
  return `linear(${stops.join(', ')})`
}

function rounded(value: number): string {
  return String(roundedProgress(value))
}

/**
 * A progress as `cssOf` writes it: what the browser reads back, so a
 * keyframe offset rounded alike is met exactly.
 */
export function roundedProgress(value: number): number {
  return Number(value.toFixed(DECIMALS))
}

/**
 * WAAPI timing that plays `clock` (one iteration, `length` ms) with
 * `repeatDelay` ms between iterations, as gsap's `repeatDelay`: WAAPI has no
 * rest, so every iteration is made `repeatDelay` longer and its easing holds
 * where the iteration ended. Played backwards (`reverse`), the hold
 * goes first in the clock, to come last in time. With `alternate` half
 * of it goes at each end, so the two halves meet at each turn and rest
 * there whole; the first half is skipped (`iterationStart`). The rest
 * after the last iteration is left out with a negative `endDelay`.
 *
 *   restingTiming(runClock(run, 300), { length: 300, repeatDelay: 1000, iterations: Infinity, direction: 'alternate' }, (f) => f)
 */
export function restingTiming(
  clock: Clock,
  timing: Omit<Run, 'start'>,
  progress: (fraction: number) => number,
): {
  duration: number
  easing: string
  iterationStart: number
  endDelay: number
} {
  const { length, iterations, direction } = timing
  const repeatDelay = length === 0 ? 0 : timing.repeatDelay // nothing to rest from, as `activeLength`
  const cycle = length + repeatDelay
  const alternates =
    direction === 'alternate' || direction === 'alternate-reverse'
  const before = alternates
    ? repeatDelay / 2
    : direction === 'reverse'
      ? repeatDelay
      : 0
  const points: ClockPoint[] = [
    { at: 0, value: valueAt(clock, 0) },
    ...clock.map((p) => ({ at: p.at + before, value: p.value })),
    { at: cycle, value: valueAt(clock, length, 'left') },
  ]
  const endDelay = Number.isFinite(iterations)
    ? activeLength({ length, iterations, repeatDelay }) - cycle * iterations
    : 0
  return {
    duration: cycle,
    easing: cssOf(deduplicated(points), cycle, progress),
    iterationStart: alternates && repeatDelay > 0 ? before / cycle : 0,
    endDelay,
  }
}

function percent(share: number): string {
  return `${Number((share * 100).toFixed(PERCENT_DECIMALS))}%`
}
