import {
  curveOf,
  delayOf,
  directionOf,
  iterationsOf,
  repeatDelayOf,
  type AnimateOptions,
  type ValueAnimateOptions,
} from '../../shared/theater/options'
import type { Curve } from '../../shared/theater/curve'
import {
  activeLength,
  compose,
  forwardPasses,
  restingTiming,
  roundedProgress,
  runClock,
  scaled,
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
import {
  animateElement,
  runningKeyframes,
  settle,
  type ElementAnimateOptions,
  type Place,
} from './element'
import { AnimationGroup } from './group'
import {
  framesOf,
  inTurn,
  propertiesOf,
  type Keyframes,
  type PropertyFrame,
  type PropertyTurn,
  without,
} from './keyframes'
import { cssName } from '../../shared/theater/reduce'
import { writerOf, type Playback, type ValueTarget } from './playback'
import { reducedMotion } from '../motion/reduce'
import { pageSpeed } from '../motion/speed'
import { listOf, type Targets } from './targets'
import { isValueCall, ValueAnimation, valueTrack, type Track } from './value'

/** Where a segment goes: every segment's options have these. */
interface SegmentPlace {
  /** Start with the previous segment (`'previous'`) or at a label. */
  with?: string
  /** An absolute time, in ms before speed, as `delay` is. */
  at?: number
}

/** An element's segment: `animate`'s element options (no `fill`: the sequence holds its frames), plus where it goes. */
export interface ElementSegmentOptions
  extends Omit<ElementAnimateOptions, 'fill'>, SegmentPlace {}

/** A value's segment: `animate`'s value options, plus where it goes. */
export interface ValueSegmentOptions
  extends ValueAnimateOptions, SegmentPlace {}

/** A nested sequence: where it goes (a number `delay` shifts it) and how it repeats. */
export interface SequenceSegmentOptions
  extends
    SegmentPlace,
    Pick<SequenceOptions, 'iterations' | 'direction' | 'repeatDelay'> {
  /** In ms before speed: shifts it from its place. */
  delay?: number
}

/** A function's segment: only where it goes (it takes no time). */
export interface CallSegmentOptions extends SegmentPlace {
  /** In ms before speed: shifts it from its place. */
  delay?: number
}

/**
 * One part of a sequence: an element (or list), a value, a whole
 * sequence, or a function to run at its place, each with its own options.
 */
export type Segment =
  | readonly [Targets, Keyframes, ElementSegmentOptions?]
  | readonly [readonly number[], ValueTarget<number>, ValueSegmentOptions?]
  | readonly [readonly SequenceItem[], SequenceSegmentOptions?]
  | readonly [() => unknown, CallSegmentOptions?]

/** A segment, or a label: a plain string marking a moment. */
export type SequenceItem = Segment | string

/** Options of a whole sequence. */
export interface SequenceOptions {
  /** How many times the whole sequence plays; `Infinity` loops. 1 by default. */
  iterations?: number
  /** WAAPI's, for the whole sequence: `alternate` plays every other time backwards. */
  direction?: PlaybackDirection
  /** In ms, before speed: how long the whole sequence waits before it starts. */
  delay?: number
  /**
   * In ms, before speed: a rest between one time through and the next,
   * holding where that one ended, as gsap's `repeatDelay`. With
   * `alternate` it rests at both ends.
   */
  repeatDelay?: number
  /** Aborting stops every part where it is. */
  signal?: AbortSignal
}

/** How the whole sequence waits, repeats and rests, which every part's animation plays by. */
interface Whole {
  /** One iteration, in ms after speed. */
  length: number
  iterations: number
  direction: PlaybackDirection
  /** Before it starts, in ms after speed. */
  delay: number
  /** Between iterations, in ms after speed. */
  repeatDelay: number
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
   * through the whole sequence). `passes` gives the moments of one time
   * through the whole at which what holds it reaches a moment of its own
   * time moving forwards.
   */
  create(
    clock: Clock,
    start: number,
    span: number,
    whole: Whole,
    gates: readonly Gate[],
    passes: (ms: number) => number[],
  ): Member[]
}

/**
 * One element's part, placed but not yet animated: the sequence first
 * sees which of its properties other parts of the same element play
 * too, and plays those in turn (`inTurn`), as Motion's sequences do.
 */
interface ElementTurn {
  readonly el: Element
  readonly keyframes: Keyframes
  readonly options: ElementAnimateOptions
  readonly curve: Curve
  /** Its directed fraction at each moment of one iteration of the whole. */
  readonly fractions: Clock
  /** The starts it waits for, its own last. */
  readonly gates: readonly Gate[]
}

/**
 * One value's part, placed: the sequence writes all of them together, in
 * order (`writeValues`).
 */
interface ValueTurn {
  /** Whether it is before its place, at a moment of one iteration of the whole. */
  readonly waiting: (ms: number) => boolean
  /** Its value at a moment of one iteration of the whole: its first one before its place. */
  readonly valueAt: (ms: number) => number
  readonly write: (value: number) => void
  /** Whether it has written from its place since the clock last left it behind. */
  ran: boolean
}

/** One function segment, placed: the moments of one iteration of the whole at which it runs. */
interface CallTurn {
  readonly call: () => unknown
  readonly moments: readonly number[]
}

/** What a part makes: an element's turn to place, a value's, or a function's. */
type Member = ElementTurn | ValueTurn | CallTurn

function isElementTurn(member: Member): member is ElementTurn {
  return 'fractions' in member
}

function isValueTurn(member: Member): member is ValueTurn {
  return 'waiting' in member
}

function isCallTurn(member: Member): member is CallTurn {
  return 'moments' in member
}

/**
 * One start a part waits for: `start` in the time `clock` gives at each
 * moment of the whole. A part inside nested sequences waits for each
 * sequence's start and then its own.
 */
interface Gate {
  readonly clock: Clock
  readonly start: number
}

/** Whether every gate is passed at `t`: from `t` on (`right`), or coming from before (`left`). */
function passed(
  gates: readonly Gate[],
  t: number,
  side: 'left' | 'right',
): boolean {
  return gates.every((gate) => {
    const time = valueAt(gate.clock, t, side)
    return side === 'right' ? time >= gate.start : time > gate.start
  })
}

/** The first moment of `[0, total]` every gate is passed (`total` if never). */
function firstPassed(gates: readonly Gate[], total: number): number {
  return Math.max(0, ...gates.map((g) => firstReach(g.clock, g.start, total)))
}

/**
 * Where the segment asks to go; a numeric `delay` is a shift. In
 * ms after speed, as lengths are, so the whole sequence keeps one time.
 */
function positionOf(
  options: SegmentPlace & Pick<AnimateOptions, 'delay'>,
  speed: number,
): Position {
  const shift = typeof options.delay === 'number' ? delayOf(options) : 0
  const at = options.at === undefined ? undefined : options.at / speed
  return { with: options.with, at, delay: shift / speed }
}

/** Its own options: the position taken out, the sequence's signal in. */
function ownOptions<T extends SegmentPlace & AnimateOptions>(
  options: T,
  signal?: AbortSignal,
): Omit<T, keyof SegmentPlace> {
  const { with: _with, at: _at, delay, ...rest } = options
  const stagger = typeof delay === 'function' ? delay : 0
  return { ...rest, delay: stagger, signal } as Omit<T, keyof SegmentPlace>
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
  readonly #list: Element[]
  readonly #keyframes: Keyframes
  readonly #options: ElementAnimateOptions

  readonly length: number
  readonly #offsets: number[]
  readonly #curve: Curve
  readonly #iterations: number
  readonly #direction: PlaybackDirection
  readonly #repeatDelay: number

  constructor(
    list: Element[],
    keyframes: Keyframes,
    options: ElementAnimateOptions,
    speed: number,
    readonly position: Position,
  ) {
    this.#list = list
    this.#keyframes = keyframes
    this.#options = options
    const count = list.length
    this.#offsets = list.map((_, i) => delayOf(options, i, count) / speed)
    this.#curve = curveOf(options, speed)
    this.#iterations = iterationsIn(options)
    this.#direction = directionOf(options)
    this.#repeatDelay = repeatDelayOf(options) / speed
    const run = activeLength({
      length: this.#curve.duration,
      iterations: this.#iterations,
      repeatDelay: this.#repeatDelay,
    })
    // The last one to end; an empty list takes no time.
    this.length = Math.max(0, ...this.#offsets.map((at) => at + run))
  }

  create(
    clock: Clock,
    start: number,
    span: number,
    _whole: Whole,
    gates: readonly Gate[],
  ): Member[] {
    return this.#list.map((el, i) => {
      const run = this.#runOf(start + this.#offsets[i]!)
      return {
        el,
        keyframes: this.#keyframes,
        options: this.#options,
        curve: this.#curve,
        fractions: compose(clock, runClock(run, span)),
        gates: [...gates, { clock, start: run.start }],
      }
    })
  }

  #runOf(start: number): Run {
    return {
      start,
      length: this.#curve.duration,
      iterations: this.#iterations,
      direction: this.#direction,
      repeatDelay: this.#repeatDelay,
    }
  }
}

/** A value on the frame loop, built as `animate` builds one. */
class ValuePart implements Part {
  readonly #target: ValueTarget<number>
  readonly #options: ValueAnimateOptions

  readonly length: number
  readonly #track: Track
  readonly #iterations: number
  readonly #direction: PlaybackDirection
  readonly #repeatDelay: number

  constructor(
    keyframes: readonly number[],
    target: ValueTarget<number>,
    options: ValueAnimateOptions,
    speed: number,
    readonly position: Position,
  ) {
    this.#target = target
    this.#options = options
    this.#track = valueTrack(keyframes, options, speed)
    this.#iterations = iterationsIn(options)
    this.#direction = directionOf(options)
    this.#repeatDelay = repeatDelayOf(options) / speed
    this.length = activeLength({
      length: this.#track.duration,
      iterations: this.#iterations,
      repeatDelay: this.#repeatDelay,
    })
  }

  create(
    clock: Clock,
    start: number,
    span: number,
    whole: Whole,
    gates: readonly Gate[],
  ): ValueTurn[] {
    const run = {
      start,
      length: this.#track.duration,
      iterations: this.#iterations,
      direction: this.#direction,
      repeatDelay: this.#repeatDelay,
    }
    const fractions = compose(clock, runClock(run, span))
    const track = this.#track
    const at = (ms: number) =>
      track.valueAt(valueAt(fractions, ms) * track.duration) // no length: its end
    const write = writerOf(this.#target)
    if (reducedMotion() && this.#options.reduce === 'jump') {
      // as `animate`'s, it ends at once: where one iteration ends it
      write(at(whole.length))
      return []
    }
    const own = [...gates, { clock, start }]
    const waiting = (ms: number) => !passed(own, ms, 'right')
    return [{ waiting, valueAt: at, write, ran: false }]
  }
}

/**
 * Writes every value part at `ms` of one iteration, as gsap's
 * timeline renders its children. First each part the clock has left
 * behind (it wrote from its place, and `ms` is before it now: a new time
 * through, the way back of `alternate`, a seek back) writes its first
 * value once, the last part first, so an earlier part moving the same
 * value ends on top. Then every part from its place on writes where it
 * is, in order, so a later one wins. A part the clock has not reached
 * writes nothing: two parts can move one value one after the other.
 */
function writeValues(turns: ValueTurn[], ms: number): void {
  for (const turn of turns.toReversed()) {
    if (!turn.ran || !turn.waiting(ms)) continue
    turn.ran = false
    turn.write(turn.valueAt(ms))
  }
  for (const turn of turns) {
    if (turn.waiting(ms)) continue
    turn.ran = true
    turn.write(turn.valueAt(ms))
  }
}

/** A function run at its place: it takes no time. */
class CallPart implements Part {
  readonly #call: () => unknown

  readonly length = 0

  constructor(
    call: () => unknown,
    readonly position: Position,
  ) {
    this.#call = call
  }

  create(
    _clock: Clock,
    start: number,
    _span: number,
    _whole: Whole,
    _gates: readonly Gate[],
    passes: (ms: number) => number[],
  ): CallTurn[] {
    return [{ call: this.#call, moments: passes(start) }]
  }
}

/**
 * The function segments, run on the frame loop each time the sequence's
 * own time reaches one moving forwards, as gsap's `timeline.call` and
 * anime.js's `call` do: each iteration that plays forwards, never on
 * the way back (`reverse()`, `alternate`'s), never on a seek. Its time
 * is the whole sequence's (delay, iterations and rests included), kept
 * by a `ValueAnimation` it holds, so it pauses, seeks, reverses and
 * finishes with the rest; `finish()` runs the ones still to come, in
 * order. On theater's frame, a function runs up to a frame after its
 * moment. One that throws is reported, and the others still run.
 * (pattern: decorator — the animation's own `Playback`, telling a seek
 * from a pass.)
 */
class Calls implements Playback {
  readonly #turns: readonly CallTurn[]
  readonly #whole: Whole

  readonly #animation: ValueAnimation
  /** The time last seen; before the start, nothing yet. */
  #last = -Infinity
  #seeking = false

  constructor(turns: readonly CallTurn[], whole: Whole, signal?: AbortSignal) {
    this.#turns = turns
    this.#whole = whole
    this.#animation = wholeClock(whole, () => this.#moved(), signal)
  }

  play(): void {
    this.#animation.play()
  }

  pause(): void {
    this.#animation.pause()
  }

  reverse(): void {
    this.#animation.reverse()
  }

  finish(): void {
    this.#animation.finish()
  }

  cancel(): void {
    this.#animation.cancel()
  }

  get currentTime(): number | null {
    return this.#animation.currentTime
  }

  /** A seek: what it goes over doesn't run. */
  set currentTime(ms: CSSNumberish | null) {
    this.#seeking = true
    try {
      this.#animation.currentTime = ms
    } finally {
      this.#seeking = false
    }
  }

  get playbackRate(): number {
    return this.#animation.playbackRate
  }

  set playbackRate(rate: number) {
    this.#animation.playbackRate = rate
  }

  get playState(): AnimationPlayState {
    return this.#animation.playState
  }

  get finished(): Promise<unknown> {
    return this.#animation.finished
  }

  /** The time moved (a frame, a play, a seek, `finish`): runs what it passed going forwards. */
  #moved(): void {
    const now = this.#animation.currentTime
    if (now === null || this.#seeking) {
      // cancelled (it starts over), or a seek: nothing runs
      this.#last = now ?? -Infinity
      return
    }
    const forwards = this.#animation.playbackRate > 0
    if (forwards && now < this.#last) this.#last = -Infinity // played again from its start, as WAAPI rewinds: its start is reached anew
    if (forwards) this.#runBetween(this.#last, now)
    this.#last = now
  }

  /** Every function whose moment lies after `from` and up to `to`, by moment, then in the sequence's order. */
  #runBetween(from: number, to: number): void {
    const { length, iterations, direction, delay, repeatDelay } = this.#whole
    const run = { start: delay, length, iterations, direction, repeatDelay }
    const due = this.#turns.flatMap((turn, order) =>
      turn.moments.flatMap((at) =>
        forwardPasses(run, at, from, to).map((moment) => ({ moment, order })),
      ),
    )
    due.sort((a, b) => a.moment - b.moment || a.order - b.order)
    for (const { order } of due) {
      try {
        this.#turns[order]!.call()
      } catch (error) {
        reportError(error) // as a panel's handler: the sequence goes on
      }
    }
  }
}

/** A whole sequence: its segments placed by `schedule`, repeated as its options say. */
class SequencePart implements Part {
  readonly length: number
  /** One iteration, in ms after speed. */
  readonly onceLength: number
  readonly #parts: Part[]
  readonly #starts: number[]
  readonly #iterations: number
  readonly #direction: PlaybackDirection
  readonly #repeatDelay: number

  constructor(
    items: readonly SequenceItem[],
    speed: number,
    signal: AbortSignal | undefined,
    readonly position: Position = {},
    options: SequenceSegmentOptions = {},
  ) {
    const planned = items.map((item) => slotOf(item, speed, signal))
    const { starts, end } = schedule(planned)
    this.#parts = planned.filter((slot): slot is Part => 'create' in slot)
    this.#starts = starts
    this.onceLength = end
    this.#iterations = iterationsIn(options)
    this.#direction = directionOf(options)
    this.#repeatDelay = repeatDelayOf(options) / speed
    this.length = activeLength({
      length: end,
      iterations: this.#iterations,
      repeatDelay: this.#repeatDelay,
    })
  }

  create(
    clock: Clock,
    start: number,
    span: number,
    whole: Whole,
    gates: readonly Gate[],
    passes: (ms: number) => number[],
  ): Member[] {
    const run = {
      start,
      length: this.onceLength,
      iterations: this.#iterations,
      direction: this.#direction,
      repeatDelay: this.#repeatDelay,
    }
    const inner = compose(clock, scaled(runClock(run, span), this.onceLength))
    // a moment of its own time, on each of its iterations that plays forwards, then through what holds it
    const own = (ms: number) => forwardPasses(run, ms).flatMap(passes)
    return this.members(inner, whole, [...gates, { clock, start }], own)
  }

  /** Its parts' animations, read through `clock` (the moments of its own time); `passes` as `Part.create`'s. */
  members(
    clock: Clock,
    whole: Whole,
    gates: readonly Gate[],
    passes: (ms: number) => number[],
  ): Member[] {
    return this.#parts.flatMap((part, i) =>
      part.create(
        clock,
        this.#starts[i]!,
        this.onceLength,
        whole,
        gates,
        passes,
      ),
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
  if (typeof item[0] === 'function') {
    const options = (item[1] ?? {}) as CallSegmentOptions
    return new CallPart(item[0], positionOf(options, speed))
  }
  if (isSequence(item[0])) {
    const options = (item[1] ?? {}) as SequenceSegmentOptions
    const position = positionOf(options, speed)
    return new SequencePart(item[0], speed, signal, position, options)
  }
  return partOf(item, speed, signal)
}

function partOf(segment: Segment, speed: number, signal?: AbortSignal): Part {
  if (isValueCall(segment[0], segment[1])) {
    const options = (segment[2] ?? {}) as ValueSegmentOptions
    const own = ownOptions(options, signal)
    const target = segment[1] as ValueTarget<number>
    const position = positionOf(options, speed)
    return new ValuePart(segment[0], target, own, speed, position)
  }
  const options = (segment[2] ?? {}) as ElementSegmentOptions
  const own = ownOptions(options, signal)
  const list = listOf(segment[0] as Targets)
  const position = positionOf(options, speed)
  return new ElementsPart(list, segment[1] as Keyframes, own, speed, position)
}

/** A sequence: a list of segments (arrays) and labels (strings). */
export function isSequence(value: unknown): value is readonly SequenceItem[] {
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
    const retire = () => this.#retire()
    // Once every part settles, ended or failed: `finished` rejects as soon
    // as one part does (a value whose write threw), and the others must
    // still be settled when they end. An abort before that settles them
    // where they are.
    const settled = Promise.allSettled(members.map((m) => m.finished))
    settled.then(retire)
    onAbortUntil(signal, retire, settled)
  }

  #retire(): void {
    // a worker has no WAAPI, and no element parts to settle
    if (typeof Animation === 'undefined') return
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
 * whole sequence reads its speed from `<html>` (in a worker, the page's as
 * `followMotion` heard it). `iterations` and `direction` repeat all of it
 * together, every part back at its start each time through (a nested
 * sequence takes them in its own options too). A
 * function (`[fn]`, `[fn, { with, at, delay }]`) runs when the sequence's
 * own time reaches it moving forwards (see `Calls`).
 *
 *   animate([
 *     [title, { opacity: [0, 1] }],
 *     [shelves, { translate: ['0 40px', '0 0'] }, { with: 'previous', delay: 200 }],
 *     [[0, 1200], show, { delay: -100 }],
 *     [creak, { with: 'previous' }],
 *   ])
 */
export function animateSequence(
  items: readonly SequenceItem[],
  options: SequenceOptions = {},
): Sequence {
  const speed = pageSpeed()
  const root = new SequencePart(items, speed, options.signal)
  const whole: Whole = {
    length: root.onceLength,
    iterations: iterationsOf(options),
    direction: directionOf(options),
    delay: delayOf(options) / speed,
    repeatDelay: repeatDelayOf(options) / speed,
  }
  const once = steady(root.onceLength)
  const members = root.members(once, whole, [], (ms) => [ms])
  const playbacks = animated(members, whole, options.signal)
  return new Sequence(playbacks, root.onceLength, options.signal)
}

/**
 * Every member running: an element's turn plays the properties no other
 * turn of that element plays as its own animation, placed by its clock;
 * a property several turns play is one animation, the turns in their
 * order, so none shows outside its own stretch over another. The values
 * are one animation on the frame loop, writing them all in order.
 */
function animated(
  members: Member[],
  whole: Whole,
  signal?: AbortSignal,
): Playback[] {
  const turns = members.filter(isElementTurn).map((turn) => ({
    ...turn,
    keyframes: runningKeyframes(turn.el, turn.keyframes, turn.options),
  }))
  const shared = sharedProperties(turns)
  const playbacks: Playback[] = []
  for (const turn of turns) {
    const others = shared.get(turn.el)
    const own = others
      ? without(turn.keyframes, (p) => others.has(p))
      : turn.keyframes
    if (others && propertiesOf(own).length === 0) continue
    const progress = (f: number) => progressOf(turn.curve, f)
    const place = placeOf(turn.fractions, whole, progress)
    playbacks.push(animateElement(turn.el, own, turn.options, place))
  }
  for (const [el, properties] of shared) {
    for (const property of properties) {
      const playing = turns.filter(
        (turn) =>
          turn.el === el && framesOf(turn.keyframes, property).length > 0,
      )
      playbacks.push(inTurns(el, property, playing, whole))
    }
  }
  const values = members.filter(isValueTurn)
  if (values.length > 0) {
    const write = (ms: number) => writeValues(values, ms)
    const animation = wholeClock(whole, write, signal)
    animation.play()
    playbacks.push(animation)
  }
  const calls = members.filter(isCallTurn)
  if (calls.length > 0) {
    // after the values: a function sees what this frame wrote
    const running = new Calls(calls, whole, signal)
    running.play()
    playbacks.push(running)
  }
  return playbacks
}

/** For each element, the properties more than one of its turns play. */
function sharedProperties(turns: ElementTurn[]): Map<Element, Set<string>> {
  const counts = new Map<Element, Map<string, number>>()
  for (const turn of turns) {
    const count = counts.get(turn.el) ?? new Map<string, number>()
    for (const property of propertiesOf(turn.keyframes))
      count.set(property, (count.get(property) ?? 0) + 1)
    counts.set(turn.el, count)
  }
  const shared = new Map<Element, Set<string>>()
  for (const [el, count] of counts) {
    const many = [...count].filter(([, n]) => n > 1).map(([p]) => p)
    if (many.length > 0) shared.set(el, new Set(many))
  }
  return shared
}

/**
 * The whole sequence's own time, on the frame loop: its track is the time
 * itself, so only where it is matters (each value part reads its own
 * value from it, the functions their moments). It waits, repeats, rests
 * and turns as the whole does.
 */
function wholeClock(
  whole: Whole,
  write: (ms: number) => void,
  signal?: AbortSignal,
): ValueAnimation {
  const time = {
    duration: whole.length,
    valueAt: (ms: number) => ms,
    velocityAt: () => 1000, // ms per second
  }
  const { delay, iterations, direction, repeatDelay } = whole
  const timing = { delay, iterations, direction, repeatDelay }
  return new ValueAnimation(time, write, timing, signal)
}

/**
 * Where an element's animation plays `clock` (one iteration of the
 * whole, each moment's value made a progress by `progress`): the whole
 * sequence long, as late, as often, resting and in its direction.
 */
function placeOf(
  clock: Clock,
  whole: Whole,
  progress: (fraction: number) => number,
): Place {
  const { iterations, direction } = whole
  return {
    ...restingTiming(clock, whole, progress),
    iterations,
    direction,
    delay: whole.delay,
  }
}

/**
 * One property of `el` played by `turns` one after another: one animation
 * whose easing says, at each moment, which turn has the property (the
 * last one that has started, or the first before any) and where that
 * turn is; `inTurn` lays their frames out to match.
 */
function inTurns(
  el: Element,
  property: string,
  turns: ElementTurn[],
  whole: Whole,
): Animation {
  const total = whole.length
  const ordered = turns
    .map((turn, i) => ({ turn, i, from: firstPassed(turn.gates, total) }))
    .sort((a, b) => a.from - b.from || a.i - b.i)
  const exact: PropertyTurn[] = []
  const played: PropertyTurn[] = []
  const written: boolean[] = []
  ordered.forEach(({ turn, from }, j) => {
    const composite = turn.options.composite ?? 'replace'
    let frames = framesOf(turn.keyframes, property)
    if (j > 0 && frames[0]!.offset !== 0) {
      // only where to go: from where the turn before is when this one starts
      const before = ordered[j - 1]!.turn
      const progress = progressOf(
        before.curve,
        valueAt(before.fractions, from, 'left'),
      )
      const start = valueOn(el, property, exact[j - 1]!, progress)
      frames = [{ value: start, offset: 0 }, ...frames]
    }
    exact.push({ frames, composite })
    // a curve past 0 or 1 would reach into the stretches beside it: its
    // values are written out instead, the browser's own, and run straight
    const leaves = leavesRange(turn.curve)
    written.push(leaves)
    played.push(
      leaves
        ? {
            frames: sampled(el, property, exact[j]!, turn.curve),
            composite: 'replace',
          }
        : exact[j]!,
    )
  })
  const positions = 2 * ordered.length - 1
  const place = (position: number) => roundedProgress(position / positions)
  const frames = inTurn(property, played, place)
  const positionAt = (t: number, side: 'left' | 'right') => {
    let j = 0
    ordered.forEach(({ turn }, k) => {
      if (passed(turn.gates, t, side)) j = k
    })
    const turn = ordered[j]!.turn
    const fraction = valueAt(turn.fractions, t, side)
    const progress = written[j] ? fraction : progressOf(turn.curve, fraction)
    // measured between the offsets as written, so their rounding cancels
    const [from, to] = [place(2 * j), place(2 * j + 1)]
    return from + (to - from) * progress
  }
  const clock = clockOf(
    ordered.map(({ turn }) => turn),
    total,
    positionAt,
  )
  return el.animate(frames, {
    ...placeOf(clock, whole, (p) => p),
    fill: 'both',
  })
}

/** Whether a curve goes below 0 or past 1 (a spring, a back easing): looked at every ms. */
function leavesRange(curve: Curve): boolean {
  for (let ms = 0; ms <= curve.duration; ms++) {
    const progress = curve.at(ms)
    if (progress < 0 || progress > 1) return true
  }
  return false
}

/**
 * Where a curve is written out as CSS, one point every 10 ms of it (a
 * turn's values, a property's clock), as `cssOf` places its stops.
 */
const SAMPLE_MS = 10

/**
 * A turn's values along its curve, as frames at its own time (0 to 1):
 * played straight, they show the curve however far past its ends it goes.
 * Computed with composite applied, so they replace what is under them.
 */
function sampled(
  el: Element,
  property: string,
  turn: PropertyTurn,
  curve: Curve,
): PropertyFrame[] {
  const count = Math.max(1, Math.ceil(curve.duration / SAMPLE_MS))
  return Array.from({ length: count + 1 }, (_, s) => ({
    value: valueOn(el, property, turn, progressOf(curve, s / count)),
    offset: s / count,
  }))
}

/**
 * What `el` shows for `property` with `turn`'s frames at `progress`, as
 * the browser works it out (past 0 or 1 it carries the end frames on, as
 * WAAPI does): a paused animation held at that progress, read, removed.
 */
function valueOn(
  el: Element,
  property: string,
  turn: PropertyTurn,
  progress: number,
): string {
  const frames = turn.frames.map((frame) => ({
    [property]: frame.value,
    offset: frame.offset,
    easing: frame.easing ?? 'linear',
    composite: frame.composite ?? turn.composite,
  }))
  const at = roundedProgress(progress)
  const probe = el.animate(frames, {
    duration: 1,
    easing: `linear(${at}, ${at})`,
    fill: 'both',
  })
  probe.pause()
  try {
    return getComputedStyle(el).getPropertyValue(cssName(property))
  } finally {
    probe.cancel()
  }
}

/** The first moment of `[0, total]` at which `time` reaches `value` (`total` if never). */
function firstReach(time: Clock, value: number, total: number): number {
  if (time[0]!.value >= value) return 0
  for (let i = 0; i < time.length - 1; i++) {
    const [a, b] = [time[i]!, time[i + 1]!]
    if (b.value < value) continue
    if (a.at === b.at || b.value === a.value) return b.at
    return a.at + ((value - a.value) / (b.value - a.value)) * (b.at - a.at)
  }
  return total
}

/**
 * `positionAt` as a clock over `[0, total]`: a point every 10 ms, and at
 * every moment a turn's clock bends or one starts, its value coming from
 * before and its value from there on (a jump where they differ).
 */
function clockOf(
  turns: ElementTurn[],
  total: number,
  positionAt: (t: number, side: 'left' | 'right') => number,
): Clock {
  if (total === 0) return [{ at: 0, value: positionAt(0, 'right') }]
  const moments = new Set([0, total])
  for (const turn of turns) {
    const clocks = [turn.fractions, ...turn.gates.map((g) => g.clock)]
    for (const p of clocks.flat())
      if (p.at > 0 && p.at < total) moments.add(p.at)
    for (const gate of turn.gates) {
      const from = firstReach(gate.clock, gate.start, total)
      if (from > 0 && from < total) moments.add(from)
    }
  }
  const sorted = [...moments].sort((a, b) => a - b)
  const points: { at: number; value: number }[] = []
  for (let i = 0; i < sorted.length - 1; i++) {
    const [a, b] = [sorted[i]!, sorted[i + 1]!]
    if (i > 0) points.push({ at: a, value: positionAt(a, 'left') })
    const count = Math.max(1, Math.ceil((b - a) / SAMPLE_MS))
    for (let s = 0; s < count; s++) {
      const t = a + ((b - a) * s) / count
      points.push({ at: t, value: positionAt(t, 'right') })
    }
  }
  points.push({ at: total, value: positionAt(total, 'left') })
  return points
}
