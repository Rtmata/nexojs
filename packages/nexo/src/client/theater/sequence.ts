import {
  curveOf,
  delayOf,
  directionOf,
  iterationsOf,
  type AnimateOptions,
} from '../../shared/theater/options'
import type { Curve } from '../../shared/theater/curve'
import {
  compose,
  cssOf,
  runClock,
  scaled,
  slopeAt,
  steady,
  valueAt,
  type Clock,
  type Run,
} from '../../shared/theater/part-clock'
import {
  schedule,
  type Position,
  type Slot,
} from '../../shared/theater/schedule'
import { onAbortUntil } from '../settle/abort'
import { animateElement, settle } from './element'
import { AnimationGroup } from './group'
import type { Keyframes } from './keyframes'
import { writerOf, type Playback, type ValueTarget } from './playback'
import { speedOf } from '../motion/speed'
import { listOf, type Targets } from './targets'
import { isValueCall, startValue, valueTrack, type Track } from './value'

/** A segment's options: an animation's, plus where it goes. */
export interface SegmentOptions extends AnimateOptions {
  /** Start with the previous segment (`'previous'`) or at a label. */
  with?: string
  /** An absolute time, in ms before speed, as `delay` is. */
  at?: number
}

/** One part of a sequence: an element (or list), a value, or a whole sequence. */
export type Segment =
  | [Targets, Keyframes, SegmentOptions?]
  | [number[], ValueTarget<number>, SegmentOptions?]
  | [SequenceItem[], SegmentOptions?]

/** A segment, or a label: a plain string marking a moment. */
export type SequenceItem = Segment | string

/** Options of a whole sequence. */
export interface SequenceOptions {
  /** How many times the whole sequence plays; `Infinity` loops. 1 by default. */
  iterations?: number
  /** WAAPI's, for the whole sequence: `alternate` plays every other time backwards. */
  direction?: PlaybackDirection
  /** Aborting stops every part where it is. */
  signal?: AbortSignal
}

/** How the whole sequence repeats, which every part's animation plays by. */
interface Whole {
  /** One time through, in ms after speed. */
  length: number
  iterations: number
  direction: PlaybackDirection
}

/**
 * A segment measured before it is placed (pattern: composite — a nested
 * sequence is a part too): how long it is, where it asks to go, and how
 * to make its animations once placed.
 */
interface Part {
  readonly length: number
  readonly position: Position
  /**
   * Its animations, starting at `start` ms of what holds it, which is
   * `span` long and read through `clock` (from the moments of one time
   * through the whole sequence).
   */
  create(clock: Clock, start: number, span: number, whole: Whole): Playback[]
}

/**
 * Where the segment asks to go; a numeric `delay` is a shift. In
 * ms after speed, as lengths are, so the whole sequence keeps one time.
 */
function positionOf(options: SegmentOptions, speed: number): Position {
  const shift = typeof options.delay === 'number' ? delayOf(options) : 0
  const at = options.at === undefined ? undefined : options.at / speed
  return { with: options.with, at, delay: shift / speed }
}

/** Its own options: the position taken out, the sequence's signal in. */
function ownOptions(
  options: SegmentOptions,
  signal?: AbortSignal,
): AnimateOptions {
  const { with: _with, at: _at, delay, ...rest } = options
  const stagger = typeof delay === 'function' ? delay : 0
  return { ...rest, delay: stagger, signal }
}

/** How many times a segment runs: a finite number, for it to have an end. */
function iterationsIn(options: AnimateOptions): number {
  const iterations = iterationsOf(options)
  if (iterations !== Infinity) return iterations
  throw new RangeError(
    'theater: an endless segment has no end for a sequence to place',
  )
}

/**
 * A part's progress (its easing applied) at `fraction` of one of its
 * iterations. With no length it is only before (0) or after (1).
 */
function progressOf(curve: Curve, fraction: number): number {
  if (curve.duration === 0) return fraction >= 1 ? 1 : 0
  return curve.at(fraction * curve.duration)
}

/** An element, or a list staggered inside the segment. */
class ElementsPart implements Part {
  readonly length: number
  private readonly offsets: number[]
  private readonly curve: Curve
  private readonly iterations: number
  private readonly direction: PlaybackDirection

  constructor(
    private readonly list: Element[],
    private readonly keyframes: Keyframes,
    private readonly options: AnimateOptions,
    private readonly speed: number,
    readonly position: Position,
  ) {
    const count = list.length
    this.offsets = list.map((_, i) => delayOf(options, i, count) / speed)
    this.curve = curveOf(options, speed)
    this.iterations = iterationsIn(options)
    this.direction = directionOf(options)
    const run = this.curve.duration * this.iterations
    // The last one to end; an empty list takes no time.
    this.length = Math.max(0, ...this.offsets.map((at) => at + run))
  }

  create(clock: Clock, start: number, span: number, whole: Whole): Playback[] {
    return this.list.map((el, i) => {
      const run = this.runOf(start + this.offsets[i]!)
      const fractions = compose(clock, runClock(run, span))
      const easing = cssOf(fractions, whole.length, (f) =>
        progressOf(this.curve, f),
      )
      const place = {
        duration: whole.length,
        easing,
        iterations: whole.iterations,
        direction: whole.direction,
        speed: this.speed,
      }
      return animateElement(el, this.keyframes, this.options, place)
    })
  }

  private runOf(start: number): Run {
    const { iterations, direction } = this
    return { start, length: this.curve.duration, iterations, direction }
  }
}

/** A value on the frame loop, built and started as `animate` builds one. */
class ValuePart implements Part {
  readonly length: number
  private readonly track: Track
  private readonly iterations: number
  private readonly direction: PlaybackDirection

  constructor(
    keyframes: number[],
    private readonly target: ValueTarget<number>,
    private readonly options: AnimateOptions,
    private readonly speed: number,
    readonly position: Position,
  ) {
    this.track = valueTrack(keyframes, options, speed)
    this.iterations = iterationsIn(options)
    this.direction = directionOf(options)
    this.length = this.track.duration * this.iterations
  }

  create(clock: Clock, start: number, span: number, whole: Whole): Playback[] {
    const run = {
      start,
      length: this.track.duration,
      iterations: this.iterations,
      direction: this.direction,
    }
    const fractions = compose(clock, runClock(run, span))
    // before its place in this time through, it writes nothing: the value
    // is left as the parts before it left it (two parts may move one value)
    const waiting = (ms: number) => valueAt(clock, ms) < start
    const track = new PlacedTrack(fractions, this.track, waiting, whole.length)
    // The whole sequence's timing: the part's own is in its clock.
    const timing = {
      ...this.options,
      iterations: whole.iterations,
      direction: whole.direction,
    }
    const place = { delay: 0, endDelay: 0 }
    const write = writerOf(this.target)
    const written = (value: number) => {
      if (!Number.isNaN(value)) write(value)
    }
    return [startValue(track, written, timing, this.speed, place)]
  }
}

/**
 * A value's track read through its clock: one time through the whole
 * sequence, holding its last state after its run. Before its place it
 * has no value (NaN), and nothing is written.
 */
class PlacedTrack implements Track {
  constructor(
    private readonly fractions: Clock,
    private readonly own: Track,
    private readonly waiting: (ms: number) => boolean,
    readonly duration: number,
  ) {}

  valueAt(ms: number): number {
    if (this.waiting(ms)) return NaN
    const fraction = valueAt(this.fractions, ms)
    return this.own.valueAt(fraction * this.own.duration) // no length: its end
  }

  velocityAt(ms: number): number {
    const slope = slopeAt(this.fractions, ms)
    if (this.waiting(ms) || slope === 0 || this.own.duration === 0) return 0
    const fraction = valueAt(this.fractions, ms)
    const own = this.own.duration
    return this.own.velocityAt(fraction * own) * slope * own
  }
}

/** A whole sequence: its segments placed by `schedule`, repeated as its options say. */
class SequencePart implements Part {
  readonly length: number
  /** One time through. */
  readonly once: number
  private readonly parts: Part[]
  private readonly starts: number[]
  private readonly iterations: number
  private readonly direction: PlaybackDirection

  constructor(
    items: SequenceItem[],
    speed: number,
    signal: AbortSignal | undefined,
    readonly position: Position = {},
    options: AnimateOptions = {},
  ) {
    const planned = items.map((item) => slotOf(item, speed, signal))
    const { starts, end } = schedule(planned)
    this.parts = planned.filter((slot): slot is Part => 'create' in slot)
    this.starts = starts
    this.once = end
    this.iterations = iterationsIn(options)
    this.direction = directionOf(options)
    this.length = end * this.iterations
  }

  create(clock: Clock, start: number, span: number, whole: Whole): Playback[] {
    const run = {
      start,
      length: this.once,
      iterations: this.iterations,
      direction: this.direction,
    }
    const inner = compose(clock, scaled(runClock(run, span), this.once))
    return this.members(inner, whole)
  }

  /** Its parts' animations, read through `clock` (the moments of its own time). */
  members(clock: Clock, whole: Whole): Playback[] {
    return this.parts.flatMap((part, i) =>
      part.create(clock, this.starts[i]!, this.once, whole),
    )
  }
}

/** A label, or a part measured by the shape of its first entry. */
function slotOf(
  item: SequenceItem,
  speed: number,
  signal?: AbortSignal,
): Slot & (Part | { label: string }) {
  if (typeof item === 'string') return { label: item }
  if (isSequence(item[0])) {
    const options = (item[1] ?? {}) as SegmentOptions
    const position = positionOf(options, speed)
    return new SequencePart(item[0], speed, signal, position, options)
  }
  return partOf(item, speed, signal)
}

function partOf(segment: Segment, speed: number, signal?: AbortSignal): Part {
  const options = (segment[2] ?? {}) as SegmentOptions
  const own = ownOptions(options, signal)
  const position = positionOf(options, speed)
  if (isValueCall(segment[0], segment[1])) {
    const target = segment[1] as ValueTarget<number>
    return new ValuePart(segment[0], target, own, speed, position)
  }
  const list = listOf(segment[0] as Targets)
  return new ElementsPart(list, segment[1] as Keyframes, own, speed, position)
}

/** A sequence: a list of segments (arrays) and labels (strings). */
export function isSequence(value: unknown): value is SequenceItem[] {
  if (!Array.isArray(value) || value.length === 0) return false
  return value.every((item) => typeof item === 'string' || Array.isArray(item))
}

/**
 * A sequence playing as one `Animation`: `pause`, `reverse`,
 * `currentTime` and `playbackRate` act on all of it, and `duration` is one
 * time through. Every part runs for the whole sequence and ends with it;
 * then — or when the signal aborts — what is seen is written inline and
 * the element parts are retired.
 */
export class Sequence extends AnimationGroup {
  constructor(
    members: Playback[],
    readonly duration: number,
    signal?: AbortSignal,
  ) {
    super(members)
    const retire = () => this.retire()
    this.finished.then(retire, () => {})
    // Until every part settles: `finished` rejects as soon as one part is
    // cancelled, and an abort after that must still settle the others.
    const settled = Promise.allSettled(members.map((m) => m.finished))
    if (signal?.aborted) retire()
    else onAbortUntil(signal, retire, settled)
  }

  private retire(): void {
    for (const member of this.members) {
      if (member instanceof Animation) settleReporting(member)
    }
  }
}

/** One part that can't be settled is reported; the others still are. */
function settleReporting(animation: Animation): void {
  try {
    settle(animation)
  } catch (error) {
    reportError(error)
  }
}

/**
 * Plays segments as one: with no position a segment goes after
 * the previous one; `with: 'previous'` or `with: <label>` starts it there;
 * a number `delay` shifts it; `at` is absolute. A string is a label. The
 * whole sequence reads its speed from `<html>`. `iterations` and
 * `direction` repeat all of it together, every part back at its start each
 * time through (a nested sequence takes them in its own options too).
 *
 *   animate([
 *     [title, { opacity: [0, 1] }],
 *     [shelves, { translate: ['0 40px', '0 0'] }, { with: 'previous', delay: 200 }],
 *     [[0, 1200], show, { delay: -100 }],
 *   ])
 */
export function animateSequence(
  items: SequenceItem[],
  options: SequenceOptions = {},
): Sequence {
  const speed = speedOf(document.documentElement)
  const whole = new SequencePart(items, speed, options.signal)
  const repeat = {
    length: whole.once,
    iterations: iterationsOf(options),
    direction: directionOf(options),
  }
  const members = whole.members(steady(whole.once), repeat)
  return new Sequence(members, whole.once, options.signal)
}
