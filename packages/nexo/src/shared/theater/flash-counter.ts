/**
 * WCAG 2.3.1's counter, the one concept both sources feed: a
 * region's colour over time in, flashes per second out. Definitions from
 * WCAG 2.2's glossary ("general flash and red flash thresholds").
 */

/** One moment of a region: when (ms), and its colour (sRGB, 0–255). */
export interface ColorSample {
  t: number
  r: number
  g: number
  b: number
}

/** sRGB channel to linear light (WCAG 2.2's relative luminance). */
function linear(channel: number): number {
  const c = channel / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

/** WCAG's relative luminance, 0 (black) to 1 (white). */
export function luminance({ r, g, b }: Omit<ColorSample, 't'>): number {
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
}

/** CIE 1976 UCS chromaticity (u′, v′) of an sRGB colour. */
function chromaticity({ r, g, b }: Omit<ColorSample, 't'>): [number, number] {
  const [R, G, B] = [linear(r), linear(g), linear(b)]
  const X = 0.4124 * R + 0.3576 * G + 0.1805 * B
  const Y = 0.2126 * R + 0.7152 * G + 0.0722 * B
  const Z = 0.0193 * R + 0.1192 * G + 0.9505 * B
  const d = X + 15 * Y + 3 * Z
  return d === 0 ? [0, 0] : [(4 * X) / d, (9 * Y) / d]
}

/** Saturated red (Note 3): R / (R + G + B) ≥ 0.8. */
function saturatedRed({ r, g, b }: Omit<ColorSample, 't'>): boolean {
  const sum = r + g + b
  return sum > 0 && r / sum >= 0.8
}

/** Which transitions a change between two colours makes: one, both (black to red) or none. */
interface Change {
  general: boolean
  red: boolean
}

/**
 * General: luminance changes by 10 % of the maximum or more, the darker
 * state under 0.80. Red: one side saturated red and the chromaticity
 * moving by more than 0.2. Judged apart, as WCAG defines them apart.
 */
function changeBetween(a: ColorSample, b: ColorSample): Change {
  const [la, lb] = [luminance(a), luminance(b)]
  const [ua, va] = chromaticity(a)
  const [ub, vb] = chromaticity(b)
  const moved = Math.hypot(ua - ub, va - vb) > 0.2
  return {
    general: Math.abs(la - lb) >= 0.1 && Math.min(la, lb) < 0.8,
    red: moved && (saturatedRed(a) || saturatedRed(b)),
  }
}

/** The two kinds WCAG counts apart: a general flash and a red flash. */
type Kind = keyof Change

/** One counted transition: when, and which way (up or down in luminance). */
interface Transition {
  t: number
  up: boolean
}

/**
 * Finds the transitions of one kind between turning points. A change is
 * measured from the real turning point — the darkest colour since the last
 * transition down, the brightest since the last one up — so a wave whose
 * samples never sit on its peaks still counts. Changes on in the same
 * direction are the same transition (a gradual ramp is one change, not
 * many), so the transitions found always alternate up and down.
 */
class Transitions {
  readonly found: Transition[] = []
  private darkest: ColorSample
  private brightest: ColorSample

  constructor(
    first: ColorSample,
    private readonly kind: Kind,
  ) {
    this.darkest = this.brightest = first
  }

  /** Takes the next sample; counts a transition when it makes one. */
  add(sample: ColorSample): void {
    this.widen(sample)
    const transition = this.transitionTo(sample)
    if (transition) this.count(transition, sample)
  }

  private widen(sample: ColorSample): void {
    if (luminance(sample) < luminance(this.darkest)) this.darkest = sample
    if (luminance(sample) > luminance(this.brightest)) this.brightest = sample
  }

  /** The transition `sample` ends, if any: up from the darkest unless the last went up, else down from the brightest. */
  private transitionTo(sample: ColorSample): Transition | null {
    const lastWentUp = this.found.at(-1)?.up // undefined: none yet
    const up =
      lastWentUp === true ? null : this.between(this.darkest, sample, true)
    if (up || lastWentUp === false) return up
    return this.between(this.brightest, sample, false)
  }

  private between(
    turn: ColorSample,
    sample: ColorSample,
    up: boolean,
  ): Transition | null {
    if (!changeBetween(turn, sample)[this.kind]) return null
    return { t: sample.t, up }
  }

  /** The sample that ends a transition is where the next one is measured from. */
  private count(transition: Transition, sample: ColorSample): void {
    this.found.push(transition)
    this.darkest = this.brightest = sample
  }
}

/** When each transition of one kind happened, in ms, in order. */
function transitionTimes(samples: ColorSample[], kind: Kind): number[] {
  const [first, ...rest] = samples
  if (!first)
    throw new RangeError(
      'theater: countFlashes needs at least one sample; measure for longer than 0 s',
    )
  const transitions = new Transitions(first, kind)
  for (const sample of rest) transitions.add(sample)
  return transitions.found.map((transition) => transition.t)
}

/** When each kind's transitions happened, in ms, in order. */
export interface FlashTimes {
  general: number[]
  red: number[]
}

/** Every transition of both kinds, each kind apart, as WCAG defines them apart. */
export function flashTimes(samples: ColorSample[]): FlashTimes {
  return {
    general: transitionTimes(samples, 'general'),
    red: transitionTimes(samples, 'red'),
  }
}

/** The first index of `times` (in order) at `ms` or later. */
function firstFrom(times: number[], ms: number): number {
  let [low, high] = [0, times.length]
  while (low < high) {
    const middle = (low + high) >> 1
    if (times[middle]! < ms) low = middle + 1
    else high = middle
  }
  return low
}

/**
 * The flashes in the second from `start`: transitions alternate up and
 * down, so each two in it are a flash.
 *
 *   flashesInSecond([0, 100, 200, 300], 0) // 2
 */
export function flashesInSecond(times: number[], start: number): number {
  const inside = firstFrom(times, start + 1000) - firstFrom(times, start)
  return Math.floor(inside / 2)
}

/** The most flashes in any one-second window: one starting at each transition is enough to find it. */
function mostPerSecond(times: number[]): number {
  return Math.max(0, ...times.map((start) => flashesInSecond(times, start)))
}

/** WCAG 2.3.1: more flashes than this in any one second fails. */
export const FLASH_LIMIT = 3

/** What the counter says about one region: general and red flashes, counted apart. */
export interface FlashCount {
  /** The most general flashes in any one-second window. */
  perSecond: number
  /** The most red flashes in any one-second window. */
  redPerSecond: number
}

/** The most flashes of each kind in any one-second window, from their transitions' times. */
export function countTimes(times: FlashTimes): FlashCount {
  return {
    perSecond: mostPerSecond(times.general),
    redPerSecond: mostPerSecond(times.red),
  }
}

/**
 * The most flashes in any one-second window: a flash is a pair of
 * opposing transitions (WCAG 2.2), general and red counted apart, as WCAG
 * defines them. More than three of either fails 2.3.1 unless the area is
 * small enough.
 *
 *   countFlashes(samples).perSecond // 5 → fails
 */
export function countFlashes(samples: ColorSample[]): FlashCount {
  return countTimes(flashTimes(samples))
}

/** WCAG's 10 degree field: a 341 × 256 rectangle at 1024 × 768 (Note 1), as a share of the viewport each way. */
export const FIELD = { width: 341 / 1024, height: 256 / 768 }

/**
 * The area WCAG lets flash: 25 % of a 10 degree field (0.006 steradians,
 * its general flash threshold), as a share of the viewport. Flashes more
 * often than three a second must cover no more than this in any one field.
 */
export const SAFE_AREA_SHARE = 0.25 * FIELD.width * FIELD.height
