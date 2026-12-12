import { splitTop } from '../grammar/split'
import { HUE_METHODS, type HueMethod } from './interpolate'

/** One colour of a `color-mix()`, as written, and its percent if it has one. */
export interface MixSide {
  readonly color: string
  readonly percent?: number
}

/** A `color-mix()` read into its parts; the colours are still text. */
export interface MixParts {
  /** As written: glyph computes some spaces, CSS knows more. */
  readonly space: string
  /** How the hue goes round; only a polar space has one, `shorter` unless written. */
  readonly hue?: HueMethod
  readonly sides: readonly [MixSide, MixSide]
  /** What the two percents come to: see `mixWeights`. */
  readonly weights: MixWeights
}

/** How much of the first colour, and what the result's alpha is multiplied by. */
export interface MixWeights {
  readonly weight: number
  readonly alphaScale: number
}

/** A percent of a side: `25%`, `12.5%`. */
const PERCENT = /^(\d+(?:\.\d+)?|\.\d+)%$/

/** The spaces CSS mixes in with a hue, the only ones a hue method fits. */
const POLAR_SPACES = ['hsl', 'hwb', 'lch', 'oklch']

/**
 * `color-mix(in <space> [<hue> hue], <colour> [<p>%], <colour> [<p>%])`
 * read into its parts, or `undefined` when `text` isn't one: another
 * colour, or a mix CSS rejects or glyph can't read (three colours, a
 * percent over 100, both at 0%, a hue method in a space without hue).
 *
 *   mixParts('color-mix(in srgb, var(--color-text) 16%, white)')
 *   // { space: 'srgb', sides: [{ color: 'var(--color-text)', percent: 16 }, { color: 'white' }],
 *   //   weights: { weight: 0.16, alphaScale: 1 } }
 */
export function mixParts(text: string): MixParts | undefined {
  const call = /^color-mix\((.*)\)$/is.exec(text.trim())
  const args = call && splitTop(call[1]!, ',')
  if (!args || args.length !== 3) return undefined
  const how = args[0]!.toLowerCase().split(/\s+/)
  const [first, second] = [side(args[1]!), side(args[2]!)]
  const weights = first && second && mixWeights(first.percent, second.percent)
  if (how[0] !== 'in' || !first || !second || !weights) return undefined
  const space = how[1]!
  const isPolar = POLAR_SPACES.includes(space)
  const sides = [first, second] as const
  if (how.length === 2)
    return isPolar
      ? { space, hue: 'shorter', sides, weights }
      : { space, sides, weights }
  const hue = how[2] as HueMethod
  const isHueMethod =
    how.length === 4 && how[3] === 'hue' && HUE_METHODS.includes(hue)
  return isHueMethod && isPolar ? { space, hue, sides, weights } : undefined
}

/** A colour and at most one percent, in either order. */
function side(arg: string): MixSide | undefined {
  const parts = splitTop(arg, ' ')
  if (!parts || parts.length === 0 || parts.length > 2) return undefined
  const percents = parts.filter((part) => PERCENT.test(part))
  const colors = parts.filter((part) => !PERCENT.test(part))
  if (colors.length !== 1) return undefined
  if (percents.length === 0) return { color: colors[0]! }
  const percent = Number(percents[0]!.slice(0, -1))
  return percent <= 100 ? { color: colors[0]!, percent } : undefined
}

/**
 * How much of the first colour, and what the result's alpha is
 * multiplied by, from the two percents (CSS Color 5 §2.1): one left out
 * is the rest of 100%, both left out are half each, two that don't add up
 * to 100% are scaled to it, and under 100% what is missing is
 * transparency. `undefined` when both are 0%.
 */
function mixWeights(first?: number, second?: number): MixWeights | undefined {
  const p1 = first ?? (second === undefined ? 50 : 100 - second)
  const p2 = second ?? 100 - p1
  const sum = p1 + p2
  if (sum === 0) return undefined
  return { weight: p1 / sum, alphaScale: Math.min(1, sum / 100) }
}
