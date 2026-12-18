import {
  interpolate,
  isMixSpace,
  MIX_SPACES,
  mixedToRgb,
  type Mixed,
  type MixSpace,
} from './interpolate'
import { MAX_DEPTH } from '../grammar/math'
import { NUMBER_SOURCE } from '../grammar/numbers'
import { mixParts, type MixParts } from './mix-text'
import { NAMED_COLORS } from './named'
import { oklabToRgb, oklchToOklab, type Rgb } from './spaces'

/** A CSS number with its unit, if any: `50%`, `.5`, `120deg`, `1e2`. */
const NUMBER = new RegExp(`^(${NUMBER_SOURCE})(%|deg|grad|rad|turn)?$`)

/** The functions CSS still reads with commas between every component (CSS Color 4's legacy syntax). */
const COMMA_SYNTAX = new Set(['rgb', 'rgba', 'hsl', 'hsla'])

const HEX = /^([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/

/** Degrees in one of each hue unit; a bare number is degrees. */
const DEGREES: Record<string, number> = {
  '': 1,
  deg: 1,
  grad: 0.9,
  rad: 180 / Math.PI,
  turn: 360,
}

/** How much 100% is, where a percentage stands for a number (CSS Color 4). */
const FULL = { rgb: 255, alpha: 1, hslPercent: 100, lightness: 1, chroma: 0.4 }

/**
 * A CSS colour as sRGB, read by glyph itself (zero dependencies):
 * hex, `rgb()`/`rgba()`, `hsl()`/`hsla()`, `oklch()`, `oklab()`,
 * `color(srgb …)` — comma or space syntax, `/ alpha` — the named colours,
 * and `color-mix()` of them in srgb, oklab or oklch, computed as CSS
 * does. A token reference or any other CSS (`currentColor`) throws: glyph
 * computes with values, not with what only the page can resolve.
 *
 *   readColor('#3b82f6')          // { red: 0.23, green: 0.51, blue: 0.96, alpha: 1 }
 *   readColor('color-mix(in oklch, #3b82f6 20%, white)')
 */
export function readColor(text: string): Rgb {
  return new ColorReader(text).read()
}

/**
 * A `color-mix()` glyph can compute, in its own space, so it can be
 * written as the colour it gives; `undefined` for any other text and for a
 * mix only the browser can compute (another space, `currentColor`), which
 * stays as written.
 *
 *   readMix('color-mix(in srgb, red, blue)') // { space: 'srgb', components: [0.5, 0, 0.5], alpha: 1 }
 */
export function readMix(text: string): Mixed | undefined {
  const parts = mixParts(text)
  if (!parts || !isMixSpace(parts.space)) return undefined
  const [x, y] = parts.sides.map((side) => readableColor(side.color))
  // a colour inside it glyph can't read: the browser can
  if (!x || !y) return undefined
  return mixed(x, y, parts, parts.space)
}

/** What glyph throws for text it can't read as a colour. */
class UnreadableColor extends Error {}

/** `text` as sRGB, or `undefined` when it is not a colour glyph can read. */
function readableColor(text: string): Rgb | undefined {
  try {
    return readColor(text)
  } catch (error) {
    if (error instanceof UnreadableColor) return undefined
    throw error
  }
}

/** Two colours mixed as CSS Color 5 says, in the space the mix names. */
function mixed(x: Rgb, y: Rgb, parts: MixParts, space: MixSpace): Mixed {
  const { weight, alphaScale } = parts.weights
  const result = interpolate(x, y, weight, space, parts.hue)
  return { ...result, alpha: result.alpha * alphaScale }
}

/**
 * Reads one colour; every mistake names the text it was given. `depth`
 * counts the `color-mix()`es around it.
 */
class ColorReader {
  private readonly source: string

  constructor(
    private readonly text: string,
    private readonly depth = 0,
  ) {
    this.source = text.trim().toLowerCase()
  }

  read(): Rgb {
    if (this.source.startsWith('#')) return this.hex(this.source.slice(1))
    if (this.source.startsWith('color-mix(')) return mixedToRgb(this.mix())
    const call = /^([a-z]+)\((.*)\)$/.exec(this.source)
    if (!call) return this.named()
    return this.call(call[1]!, call[2]!)
  }

  /**
   * Each side read, then mixed in the space it names. Past `MAX_DEPTH`
   * mixes the text is not a value a person writes, and reading on would
   * only spend the stack.
   */
  private mix(): Mixed {
    if (this.depth >= MAX_DEPTH)
      throw new UnreadableColor(
        `glyph: color-mix() nests color-mix() more than ${MAX_DEPTH} deep, down to "${this.text}"; write the colour a mix gives instead`,
      )
    const parts = mixParts(this.source)
    if (!parts)
      throw new UnreadableColor(
        `glyph: "${this.text}" is not a color-mix() glyph can read; write color-mix(in oklch, <colour> <percent>%, <colour>)`,
      )
    if (!isMixSpace(parts.space))
      throw new UnreadableColor(
        `glyph: "${this.text}" mixes in ${parts.space}; glyph computes color-mix() in ${MIX_SPACES.slice(0, -1).join(', ')} and ${MIX_SPACES.at(-1)}`,
      )
    const [x, y] = parts.sides.map((side) =>
      new ColorReader(side.color, this.depth + 1).read(),
    )
    return mixed(x!, y!, parts, parts.space)
  }

  private hex(digits: string): Rgb {
    if (!HEX.test(digits)) this.fail()
    const short = digits.length <= 4
    const pairs = short ? [...digits].map((d) => d + d) : digits.match(/../g)!
    const [red, green, blue, alpha = 1] = pairs.map(
      (p) => parseInt(p, 16) / 255,
    )
    return { red: red!, green: green!, blue: blue!, alpha }
  }

  private named(): Rgb {
    if (this.source === 'transparent')
      return { red: 0, green: 0, blue: 0, alpha: 0 }
    if (!Object.hasOwn(NAMED_COLORS, this.source)) this.fail()
    return this.hex(NAMED_COLORS[this.source]!.slice(1))
  }

  /** `rgb(…)` and its kin: three components and an optional alpha. */
  private call(name: string, inside: string): Rgb {
    const { values, alpha: a } = this.components(name, inside)
    const alpha = clamp(a === undefined ? 1 : this.scaled(a, FULL.alpha))
    if (name === 'color') return this.srgb(values, alpha)
    if (values.length !== 3) this.fail()
    const [x, y, z] = values as [string, string, string]
    if (name === 'rgb' || name === 'rgba') return this.rgb(x, y, z, alpha)
    if (name === 'hsl' || name === 'hsla') return this.hsl(x, y, z, alpha)
    if (name === 'oklch') return this.oklch(x, y, z, alpha)
    if (name === 'oklab') return this.oklab(x, y, z, alpha)
    return this.fail()
  }

  private rgb(r: string, g: string, b: string, alpha: number): Rgb {
    const [red, green, blue] = [r, g, b].map((c) =>
      clamp(this.scaled(c, FULL.rgb) / 255),
    )
    return { red: red!, green: green!, blue: blue!, alpha }
  }

  /**
   * What is inside the parentheses, as CSS Color 4 separates it: spaces
   * between the components and the alpha after a `/`, or, in `rgb()` and
   * `hsl()` only, a comma between every one, the alpha fourth.
   */
  private components(
    name: string,
    inside: string,
  ): { values: string[]; alpha?: string } {
    const isSingleComponent = (part: string) => /^\S+$/.test(part)
    if (inside.includes(',')) {
      const parts = inside.split(',').map((part) => part.trim())
      const fits = parts.length === 3 || parts.length === 4
      if (!COMMA_SYNTAX.has(name) || !fits || !parts.every(isSingleComponent))
        this.fail()
      return { values: parts.slice(0, 3), alpha: parts[3] }
    }
    const [main = '', alpha, ...more] = inside.split('/')
    const values = main.trim().split(/\s+/).filter(Boolean)
    if (more.length > 0) this.fail()
    if (alpha === undefined) return { values }
    if (!isSingleComponent(alpha.trim())) this.fail()
    return { values, alpha: alpha.trim() }
  }

  /** `color(srgb r g b / a)`: channels 0–1, kept beyond them as CSS keeps a wider colour. */
  private srgb([space, ...channels]: string[], alpha: number): Rgb {
    if (space !== 'srgb' || channels.length !== 3) this.fail()
    const [red, green, blue] = channels.map((c) => this.scaled(c, 1))
    return { red: red!, green: green!, blue: blue!, alpha }
  }

  /** Saturation and lightness are percentages, `%` written or not (CSS Color 4). */
  private hsl(h: string, s: string, l: string, alpha: number): Rgb {
    const [saturation, lightness] = [s, l].map((c) =>
      clamp(this.scaled(c, FULL.hslPercent) / 100),
    )
    return hslToRgb(this.hue(h), saturation!, lightness!, alpha)
  }

  private oklch(l: string, c: string, h: string, alpha: number): Rgb {
    const lightness = clamp(this.scaled(l, FULL.lightness))
    const chroma = Math.max(0, this.scaled(c, FULL.chroma))
    return oklabToRgb(
      oklchToOklab({ lightness, chroma, hue: this.hue(h), alpha }),
    )
  }

  private oklab(l: string, a: string, b: string, alpha: number): Rgb {
    const lightness = clamp(this.scaled(l, FULL.lightness))
    const [x, y] = [a, b].map((c) => this.scaled(c, FULL.chroma))
    return oklabToRgb({ lightness, a: x!, b: y!, alpha })
  }

  /** A number, or a percentage of `full`. `none` (a missing component) is 0. */
  private scaled(arg: string, full: number): number {
    const { value, unit } = this.number(arg)
    if (unit === '') return value
    if (unit === '%') return (value / 100) * full
    return this.fail()
  }

  private hue(arg: string): number {
    const { value, unit } = this.number(arg)
    if (!Object.hasOwn(DEGREES, unit)) this.fail()
    return (((value * DEGREES[unit]!) % 360) + 360) % 360
  }

  private number(arg: string): { value: number; unit: string } {
    if (arg === 'none') return { value: 0, unit: '' }
    const match = NUMBER.exec(arg)
    if (!match) this.fail()
    return { value: Number(match[1]), unit: match[2] ?? '' }
  }

  private fail(): never {
    if (this.source.startsWith('var('))
      throw new UnreadableColor(
        `glyph: "${this.text}" is a token, not a colour; colour maths needs the colour itself`,
      )
    throw new UnreadableColor(
      `glyph: "${this.text}" is not a colour glyph can read; write hex, rgb(), hsl(), oklch(), oklab(), color(srgb), color-mix() or a CSS colour name`,
    )
  }
}

/** CSS Color 4's `hslToRgb`: each channel from where the hue sits on the wheel. */
function hslToRgb(
  hue: number,
  saturation: number,
  lightness: number,
  alpha: number,
): Rgb {
  const reach = saturation * Math.min(lightness, 1 - lightness)
  const channel = (n: number) => {
    const k = (n + hue / 30) % 12
    return lightness - reach * Math.max(-1, Math.min(k - 3, 9 - k, 1))
  }
  return { red: channel(0), green: channel(8), blue: channel(4), alpha }
}

function clamp(value: number): number {
  return Math.min(1, Math.max(0, value))
}
