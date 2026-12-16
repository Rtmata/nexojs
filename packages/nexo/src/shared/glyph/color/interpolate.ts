import {
  oklabToOklch,
  oklabToRgb,
  oklchToOklab,
  rgbToOklab,
  type Rgb,
} from './spaces'

/** The spaces glyph mixes in, by CSS's names. */
export const MIX_SPACES = ['srgb', 'oklab', 'oklch'] as const

export type MixSpace = (typeof MIX_SPACES)[number]

/** Whether glyph mixes in `space`; CSS knows more spaces than these. */
export function isMixSpace(space: string): space is MixSpace {
  return (MIX_SPACES as readonly string[]).includes(space)
}

/** Which way a hue goes round the wheel in a polar space (CSS Color 4 §12.4). */
export const HUE_METHODS = [
  'shorter',
  'longer',
  'increasing',
  'decreasing',
] as const

export type HueMethod = (typeof HUE_METHODS)[number]

/**
 * A mix as CSS keeps it: its space, its three components there (sRGB's
 * channels, OKLab's L a b, OKLCH's L C H; a hue `null` for a grey), and
 * alpha.
 */
export interface Mixed {
  readonly space: MixSpace
  readonly components: readonly [number, number, number | null]
  readonly alpha: number
}

/**
 * `weight` of `x` and the rest of `y`, mixed in `space` as CSS Color 4 §12
 * interpolates: both converted to it, every component but the hue
 * premultiplied by alpha, a grey taking the other's hue, the hue going
 * round as `hue` says.
 */
export function interpolate(
  x: Rgb,
  y: Rgb,
  weight: number,
  space: MixSpace,
  hue: HueMethod = 'shorter',
): Mixed {
  const [a, b] = [componentsIn(x, space), componentsIn(y, space)]
  const alpha = x.alpha * weight + y.alpha * (1 - weight)
  const between = (i: 0 | 1 | 2) =>
    premultiplied(a[i]! * x.alpha, b[i]! * y.alpha, weight, alpha)
  const third =
    space === 'oklch' ? hueBetween(a[2], b[2], weight, hue) : between(2)
  return { space, components: [between(0), between(1), third], alpha }
}

/** The mix as sRGB, for contrast. */
export function mixedToRgb({ space, components, alpha }: Mixed): Rgb {
  const [p, q, r] = components
  if (space === 'srgb') return { red: p, green: q, blue: r!, alpha }
  if (space === 'oklab') return oklabToRgb({ lightness: p, a: q, b: r!, alpha })
  const lab = oklchToOklab({ lightness: p, chroma: q, hue: r, alpha })
  return oklabToRgb(lab)
}

/**
 * The mix as CSS text, in its own space, as browsers write a computed
 * `color-mix()`: `color(srgb …)`, `oklab(…)`, `oklch(…)`; alpha only
 * when not 1. It keeps colours sRGB can't show: the browser fits them.
 */
export function mixedText({ space, components, alpha }: Mixed): string {
  const [p, q, r] = components
  const third = space === 'oklch' ? round(r ?? 0, 2) : round(r!, 4)
  const color = `${round(p, 4)} ${round(q, 4)} ${third}`
  const shown = alpha === 1 ? color : `${color} / ${round(alpha, 4)}`
  return space === 'srgb' ? `color(srgb ${shown})` : `${space}(${shown})`
}

function componentsIn(
  color: Rgb,
  space: MixSpace,
): [number, number, number | null] {
  if (space === 'srgb') return [color.red, color.green, color.blue]
  const lab = rgbToOklab(color)
  if (space === 'oklab') return [lab.lightness, lab.a, lab.b]
  const lch = oklabToOklch(lab)
  return [lch.lightness, lch.chroma, lch.hue]
}

/** Both values were multiplied by their alpha; the mix is divided by its own. */
function premultiplied(
  x: number,
  y: number,
  weight: number,
  alpha: number,
): number {
  if (alpha === 0) return 0 // fully transparent: nothing to see, nothing to divide by
  return (x * weight + y * (1 - weight)) / alpha
}

/** A grey has no hue: the other's is used. Between two hues, the arc `method` names. */
function hueBetween(
  x: number | null,
  y: number | null,
  weight: number,
  method: HueMethod,
): number | null {
  if (x === null || y === null) return x ?? y
  let [from, to] = [x, y]
  const turn = to - from
  if (method === 'shorter') {
    if (turn > 180) from += 360
    else if (turn < -180) to += 360
  } else if (method === 'longer') {
    if (turn > 0 && turn < 180) from += 360
    else if (turn > -180 && turn <= 0) to += 360
  } else if (method === 'increasing') {
    if (turn < 0) to += 360
  } else if (turn > 0) from += 360 // decreasing
  return (((from * weight + to * (1 - weight)) % 360) + 360) % 360
}

function round(value: number, digits: number): number {
  return Number(value.toFixed(digits)) + 0 // + 0 turns -0 into 0
}
