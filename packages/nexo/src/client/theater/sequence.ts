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
  roundedProgress,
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
import { animateElement, runningKeyframes, settle } from './element'
import { AnimationGroup } from './group'
import {
  framesOf,
  inTurn,
  propertiesOf,
  type Keyframes,
  type PropertyFrame,
  type PropertyTurn,
} from './keyframes'
import { cssName } from '../../shared/theater/reduce'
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
  create(
    clock: Clock,
    start: number,
    span: number,
    whole: Whole,
    gates: readonly Gate[],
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
  readonly options: AnimateOptions
  readonly speed: number
  readonly curve: Curve
  /** Its directed fraction at each moment of one time through the whole. */
  readonly fractions: Clock
  /** The starts it waits for, its own last. */
  readonly gates: readonly Gate[]
}

/** What a part makes: a running animation, or an element's turn to place. */
type Member = Playback | ElementTurn

function isTurn(member: Member): member is ElementTurn {
  return 'fractions' in member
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

  create(
    clock: Clock,
    start: number,
    span: number,
    _whole: Whole,
    gates: readonly Gate[],
  ): Member[] {
    return this.list.map((el, i) => {
      const run = this.runOf(start + this.offsets[i]!)
      return {
        el,
        keyframes: this.keyframes,
        options: this.options,
        speed: this.speed,
        curve: this.curve,
        fractions: compose(clock, runClock(run, span)),
        gates: [...gates, { clock, start: run.start }],
      }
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

  create(
    clock: Clock,
    start: number,
    span: number,
    whole: Whole,
    gates: readonly Gate[],
  ): Playback[] {
    const run = {
      start,
      length: this.track.duration,
      iterations: this.iterations,
      direction: this.direction,
    }
    const fractions = compose(clock, runClock(run, span))
    // before its place in this time through, it writes nothing: the value
    // is left as the parts before it left it (two parts may move one value)
    const own = [...gates, { clock, start }]
    const waiting = (ms: number) => !passed(own, ms, 'right')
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

  create(
    clock: Clock,
    start: number,
    span: number,
    whole: Whole,
    gates: readonly Gate[],
  ): Member[] {
    const run = {
      start,
      length: this.once,
      iterations: this.iterations,
      direction: this.direction,
    }
    const inner = compose(clock, scaled(runClock(run, span), this.once))
    return this.members(inner, whole, [...gates, { clock, start }])
  }

  /** Its parts' animations, read through `clock` (the moments of its own time). */
  members(clock: Clock, whole: Whole, gates: readonly Gate[]): Member[] {
    return this.parts.flatMap((part, i) =>
      part.create(clock, this.starts[i]!, this.once, whole, gates),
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
  const members = whole.members(steady(whole.once), repeat, [])
  return new Sequence(animated(members, repeat), whole.once, options.signal)
}

/**
 * Every member running: an element's turn plays the properties no other
 * turn of that element plays as its own animation, placed by its clock;
 * a property several turns play is one animation, the turns in their
 * order, so none shows outside its own stretch over another.
 */
function animated(members: Member[], whole: Whole): Playback[] {
  const turns = members.filter(isTurn).map((turn) => ({
    ...turn,
    keyframes: runningKeyframes(turn.el, turn.keyframes, turn.options),
  }))
  const shared = sharedProperties(turns)
  const playbacks: Playback[] = []
  let next = 0
  for (const member of members) {
    if (!isTurn(member)) {
      playbacks.push(member)
      continue
    }
    const turn = turns[next++]!
    const others = shared.get(turn.el)
    const own = others
      ? only(turn.keyframes, (p) => !others.has(p))
      : turn.keyframes
    if (others && propertiesOf(own).length === 0) continue
    playbacks.push(
      animateElement(turn.el, own, turn.options, placeOf(turn, whole)),
    )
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

/** The keyframes with only the properties `kept` says. */
function only(keyframes: Keyframes, kept: (p: string) => boolean): Keyframes {
  const NOT_PROPERTIES = ['offset', 'easing', 'composite']
  const keep = (frame: object) =>
    Object.fromEntries(
      Object.entries(frame).filter(
        ([key]) => NOT_PROPERTIES.includes(key) || kept(key),
      ),
    )
  return Array.isArray(keyframes) ? keyframes.map(keep) : keep(keyframes)
}

/** Where a turn plays its own animation: the whole sequence long, its clock as the easing. */
function placeOf(turn: ElementTurn, whole: Whole) {
  return {
    duration: whole.length,
    easing: cssOf(turn.fractions, whole.length, (f) =>
      progressOf(turn.curve, f),
    ),
    iterations: whole.iterations,
    direction: whole.direction,
    speed: turn.speed,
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
  const easing = cssOf(
    clockOf(
      ordered.map(({ turn }) => turn),
      total,
      positionAt,
    ),
    total,
    (p) => p,
  )
  return el.animate(frames, {
    duration: total,
    easing,
    iterations: whole.iterations,
    direction: whole.direction,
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

/** One written value every 10 ms of a turn, as `cssOf` places its stops. */
const MS_PER_VALUE = 10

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
  const count = Math.max(1, Math.ceil(curve.duration / MS_PER_VALUE))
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
    const count = Math.max(1, Math.ceil((b - a) / 10))
    for (let s = 0; s < count; s++) {
      const t = a + ((b - a) * s) / count
      points.push({ at: t, value: positionAt(t, 'right') })
    }
  }
  points.push({ at: total, value: positionAt(total, 'left') })
  return points
}
