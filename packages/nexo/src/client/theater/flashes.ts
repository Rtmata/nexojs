import { fromCss } from '../../shared/theater/easing/css'
import {
  countTimes,
  FIELD,
  FLASH_LIMIT,
  flashesInSecond,
  flashTimes,
  SAFE_AREA_SHARE,
  type ColorSample,
  type FlashCount,
  type FlashTimes,
} from '../../shared/theater/flash-counter'

/** What the predicted source says about one animated element. */
export interface PredictedFlash {
  element: Element
  /** The most general flashes in any second. */
  perSecond: number
  /** The most red flashes in any second. */
  redPerSecond: number
  /** The share of the viewport it covers: what shows of it on screen. */
  area: number
  /**
   * More than three a second of either kind, where the flashes at the same
   * time in one 10 degree field — its own and other elements' — cover more
   * than WCAG's safe area (2.3.1).
   */
  fails: boolean
}

type RGB = Omit<ColorSample, 't'>

const SAMPLES_PER_SECOND = 60
/** How long an endless animation is watched: its flashes repeat. */
const ENDLESS_MS = 2000
/** The least an animation is watched, however soon it ends: the counter judges whole seconds. */
const MIN_WATCH_MS = 1000

const WHITE: RGB = { r: 255, g: 255, b: 255 }

/**
 * Reads CSS colours with the browser's own parser: a canvas takes any
 * colour CSS computes, with its alpha.
 */
class ColorReader {
  private readonly context = new OffscreenCanvas(1, 1).getContext('2d', {
    willReadFrequently: true,
  })!

  /** `color` composited over `under`. */
  over(color: string, under: RGB): RGB {
    this.context.clearRect(0, 0, 1, 1)
    this.context.fillStyle = color
    this.context.fillRect(0, 0, 1, 1)
    const pixel = this.context.getImageData(0, 0, 1, 1).data
    const [r = 0, g = 0, b = 0, alpha = 0] = pixel
    return mix(under, { r, g, b }, alpha / 255)
  }
}

function mix(a: RGB, b: RGB, share: number): RGB {
  const at = (x: number, y: number) => x + (y - x) * share
  return { r: at(a.r, b.r), g: at(a.g, b.g), b: at(a.b, b.b) }
}

/** The page behind everything: the body's background over the root's, over the canvas's white. */
function pageOf(reader: ColorReader): RGB {
  const style = (el: Element) => getComputedStyle(el).backgroundColor
  const root = reader.over(style(document.documentElement), WHITE)
  return reader.over(style(document.body), root)
}

/**
 * The colours one element's keyframes show over the page, worked out as
 * the browser works them out: each value is set on a hidden probe inside
 * the element and read back computed, so `var(--x)` and `currentcolor`
 * are the element's own. A frame without a colour shows `base`, the
 * element's own background; without an opacity, it is opaque.
 */
function colorsOf(
  frames: ComputedKeyframe[],
  element: Element,
  reader: ColorReader,
  page: RGB,
  base: RGB,
): RGB[] {
  const probe = document.createElement('span')
  probe.style.display = 'none'
  element.append(probe)
  try {
    const computed = getComputedStyle(probe)
    const resolved = (property: string, value: unknown) => {
      probe.style.setProperty(property, String(value))
      return computed.getPropertyValue(property)
    }
    return frames.map((frame) => {
      const [property, own] =
        frame.backgroundColor != null
          ? ['background-color', frame.backgroundColor]
          : ['color', frame.color]
      const color =
        own == null ? base : reader.over(resolved(property, own), page)
      const opacity =
        frame.opacity == null ? 1 : Number(resolved('opacity', frame.opacity))
      return mix(page, color, opacity)
    })
  } finally {
    probe.remove()
  }
}

/** The keyframes' colours, and the colour at a progress between two of them. */
function colorAt(
  frames: ComputedKeyframe[],
  colors: RGB[],
  progress: number,
): RGB {
  const offset = (i: number) => frames[i]!.computedOffset ?? 0
  const i = Math.max(
    0,
    frames.findLastIndex((_, k) => offset(k) <= progress),
  )
  const next = Math.min(i + 1, frames.length - 1)
  const span = offset(next) - offset(i)
  const linearShare = span === 0 ? 0 : (progress - offset(i)) / span
  const share = fromCss(frames[i]!.easing ?? 'linear')(linearShare) // a keyframe's own easing (steps…)
  return mix(colors[i]!, colors[next]!, share)
}

/**
 * The animation from now on, as the counter takes it: its colour 60 times
 * a second of the page's time, at the rate it plays, until it ends, for
 * at least one second. An endless one is watched for two seconds; a long
 * finite one until its delay and two iterations (an alternating one
 * repeats every two) are past, plus a second, since its flashes repeat
 * from there. Where it is at each moment is WAAPI's own
 * answer, read from a copy of its timing on a clock of its own (delay,
 * iterations, direction and easing included); outside its run, where
 * WAAPI shows nothing of it, the element's own background.
 */
function samplesOf(
  animation: Animation,
  effect: KeyframeEffect,
  colors: RGB[],
  base: RGB,
): ColorSample[] {
  const frames = effect.getKeyframes()
  const rate = animation.playbackRate
  const now = Number(animation.currentTime ?? 0)
  const timing = effect.getComputedTiming()
  // The animation's own ms, divided by its rate: page ms. Forward to its end, backward to its start; standing still (rate 0) it never ends
  const toGoAnimationMs = rate > 0 ? Number(timing.endTime) - now : now
  const timeLeftMs = rate === 0 ? Infinity : toGoAnimationMs / Math.abs(rate)
  const delayLeftAnimationMs = Math.max(Number(timing.delay) - now, 0)
  const repeatsAfterMs =
    (delayLeftAnimationMs + 2 * Number(timing.duration)) / Math.abs(rate) +
    MIN_WATCH_MS
  const span = Number.isFinite(timeLeftMs)
    ? Math.min(Math.max(timeLeftMs, MIN_WATCH_MS), repeatsAfterMs)
    : ENDLESS_MS
  const copy = new KeyframeEffect(null, null, effect.getTiming())
  const clock = new Animation(copy, null)
  const count = Math.ceil((span * SAMPLES_PER_SECOND) / 1000)
  return Array.from({ length: count + 1 }, (_, i) => {
    const t = (i * 1000) / SAMPLES_PER_SECOND
    clock.currentTime = now + t * rate
    const progress = copy.getComputedTiming().progress
    const color = progress == null ? base : colorAt(frames, colors, progress)
    return { t, ...color }
  })
}

/** A box on screen, in px. */
interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

/** One animated element as the predictor sees it: its flashes from now on, and what shows of it. */
interface Seen extends FlashCount {
  element: Element
  times: FlashTimes
  box: Box
}

/** An animated element's flashes; null when it animates nothing inside `root`. */
function seenOf(
  animation: Animation,
  root: ParentNode,
  reader: ColorReader,
  page: RGB,
): Seen | null {
  const effect = animation.effect
  if (!(effect instanceof KeyframeEffect)) return null
  const element = effect.target
  if (!element || !root.contains(element)) return null
  const frames = effect.getKeyframes()
  if (frames.length === 0) return null // an empty animation (animateElements' calls) paints nothing
  const base = reader.over(getComputedStyle(element).backgroundColor, page)
  const colors = colorsOf(frames, element, reader, page, base)
  const times = flashTimes(samplesOf(animation, effect, colors, base))
  const box = shownBox(element.getBoundingClientRect())
  return { element, ...countTimes(times), times, box }
}

/** What of a box is on screen. */
function shownBox(rect: DOMRect): Box {
  return {
    left: Math.max(rect.left, 0),
    top: Math.max(rect.top, 0),
    right: Math.min(rect.right, innerWidth),
    bottom: Math.min(rect.bottom, innerHeight),
  }
}

/** How much of `box` lies inside `field`, in px². */
function overlap(box: Box, field: Box): number {
  const width =
    Math.min(box.right, field.right) - Math.max(box.left, field.left)
  const height =
    Math.min(box.bottom, field.bottom) - Math.max(box.top, field.top)
  return width > 0 && height > 0 ? width * height : 0
}

/** A box's area in px²; one wholly off screen, whose shown box is inside out, is 0. */
function areaOf(box: Box): number {
  return Math.max(box.right - box.left, 0) * Math.max(box.bottom - box.top, 0)
}

/**
 * How much of `field` the boxes cover together, in px²: where they overlap
 * (two animations of one element, a child inside its parent) counts once.
 * Column by column between the boxes' edges, adding the spans they cover.
 */
function coveredArea(boxes: Box[], field: Box): number {
  const inside = boxes
    .filter((box) => overlap(box, field) > 0)
    .map((box) => ({
      left: Math.max(box.left, field.left),
      top: Math.max(box.top, field.top),
      right: Math.min(box.right, field.right),
      bottom: Math.min(box.bottom, field.bottom),
    }))
  const xs = [...new Set(inside.flatMap((b) => [b.left, b.right]))].sort(
    (a, b) => a - b,
  )
  let area = 0
  for (const [i, left] of xs.slice(0, -1).entries()) {
    const right = xs[i + 1]!
    const spans = inside
      .filter((b) => b.left <= left && b.right >= right)
      .sort((a, b) => a.top - b.top)
    let reach = -Infinity
    for (const { top, bottom } of spans) {
      area += Math.max(bottom - Math.max(top, reach), 0) * (right - left)
      reach = Math.max(reach, bottom)
    }
  }
  return area
}

/**
 * The elements that flash too often together over more than the safe
 * area of one 10 degree field. The most a field holds is found where its
 * edges meet the boxes' edges, so only those places are tried.
 */
function overSafeArea(often: Seen[]): Seen[] {
  const [width, height] = [FIELD.width * innerWidth, FIELD.height * innerHeight]
  const safe = SAFE_AREA_SHARE * innerWidth * innerHeight
  const places = (edges: number[], size: number, room: number) =>
    edges
      .flatMap((edge) => [edge, edge - size])
      .map((at) => Math.min(Math.max(at, 0), Math.max(room - size, 0)))
  const lefts = places(
    often.flatMap((s) => [s.box.left, s.box.right]),
    width,
    innerWidth,
  )
  const tops = places(
    often.flatMap((s) => [s.box.top, s.box.bottom]),
    height,
    innerHeight,
  )
  const failing = new Set<Seen>()
  for (const left of lefts) {
    for (const top of tops) {
      const field = { left, top, right: left + width, bottom: top + height }
      const inside = often.filter((s) => overlap(s.box, field) > 0)
      const area = coveredArea(
        inside.map((s) => s.box),
        field,
      )
      if (area > safe) for (const s of inside) failing.add(s)
    }
  }
  return [...failing]
}

/**
 * WCAG 2.3.1's area rule over every element at once: the flashes of one
 * kind that come more than three in the same second add their areas when
 * they fall in one 10 degree field, and every element of a field whose
 * sum passes the safe area fails. Elements that flash in different
 * seconds, or far apart, are judged apart.
 */
function failing(seen: Seen[]): Set<Seen> {
  const failed = new Set<Seen>()
  for (const kind of ['general', 'red'] as const) {
    const tried = new Set<string>()
    for (const start of new Set(seen.flatMap((s) => s.times[kind]))) {
      const often = seen.filter(
        (s) => flashesInSecond(s.times[kind], start) > FLASH_LIMIT,
      )
      const key = often.map((s) => seen.indexOf(s)).join()
      if (often.length === 0 || tried.has(key)) continue
      tried.add(key)
      for (const s of overSafeArea(often)) failed.add(s)
    }
  }
  return failed
}

/**
 * The predicted source of the flash checker: from the keyframes of
 * the animations running in `root` — their background or text colour and
 * opacity, their timing, easing and rate, from now until they end — the
 * flashes each would make, counted and judged by WCAG 2.3.1's rule
 * (elements flashing in the same second in one 10 degree field add their
 * areas). Cheap enough for development; it can't see images, video or
 * canvas (the measured source can).
 *
 *   predictFlashes().filter((f) => f.fails)
 */
export function predictFlashes(root: ParentNode = document): PredictedFlash[] {
  const reader = new ColorReader()
  const page = pageOf(reader)
  const seen = document
    .getAnimations()
    .map((a) => seenOf(a, root, reader, page))
    .filter((s): s is Seen => s !== null)
  const failed = failing(seen)
  const viewport = innerWidth * innerHeight
  return seen.map((s) => ({
    element: s.element,
    perSecond: s.perSecond,
    redPerSecond: s.redPerSecond,
    area: areaOf(s.box) / viewport,
    fails: failed.has(s),
  }))
}
