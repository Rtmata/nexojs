import { readColor } from '../color/read'
import { oklabToOklch, rgbToOklab, type Rgb } from '../color/spaces'
import { splitTop } from '../grammar/split'
import { dimensionOf, isLength, numberOf, round } from '../grammar/numbers'
import type { TokenGroup } from '../token-group'
import { referenceName } from '../reference'
import type { Sheet } from '../sheet'
import { DEFINITION, type Defined } from '../token-set'
import { isLightDark } from '../token-group'
import type { TokenType } from '../typed'
import {
  DTCG_TYPE,
  EASING_CURVES,
  Mistakes,
  WEIGHT_WORDS,
  type Json,
} from './common'

/** What `writeDtcg` gives: the token file, and a resolver when colours change with the scheme. */
export interface DtcgOutput {
  /** The tokens; a `{ light, dark }` colour holds its light value here. */
  readonly tokens: Json
  /** DTCG's Resolver Module: a `colorScheme` modifier with light and dark contexts. */
  readonly resolver?: Json
}

/**
 * glyph's tokens as DTCG 2025.10 JSON, for Figma, Style Dictionary
 * and others: each group a top-level group with its `$type`, references as
 * `{group.token}`. Several token objects go in one file, so references
 * between them (a palette) stay references. Objects that share a group
 * (a palette's `color` and the meanings' `color`) write one DTCG group; the
 * same token from two of them is a mistake. A colour outside sRGB keeps its
 * own space (`oklch`, `oklab`), never clipped. A value DTCG has no form for
 * (`1em`, `steps()`, a colour glyph can't read) is a mistake: all of them
 * are thrown in one message.
 *
 *   const { tokens: json, resolver } = writeDtcg(palette, tokens)
 */
export function writeDtcg(...sources: readonly Defined<unknown>[]): DtcgOutput {
  const writer = new DtcgWriter(sources)
  const files = writer.files()
  writer.mistakes.throwIfAny()
  return files
}

/** One group of the file: the glyph groups of that name, from every object given. */
interface FileGroup {
  readonly type: TokenType
  readonly parts: TokenGroup[]
}

class DtcgWriter {
  readonly mistakes = new Mistakes('writeDtcg')
  /** Each group name once, its parts in the order the objects were given. */
  private readonly groups = new Map<string, FileGroup>()
  /** `color-primary` → its path and type: every property a reference may name. */
  private readonly targets = new Map<
    string,
    { path: string; type: TokenType }
  >()

  constructor(sources: readonly Defined<unknown>[]) {
    const given = sources.flatMap((source, index) =>
      source[DEFINITION].groups.map((group) => ({ group, index, source })),
    )
    // One file group per name: a DTCG group has one $type
    for (const { group } of given) {
      const known = this.groups.get(group.name)
      if (!known) {
        this.groups.set(group.name, { type: group.type, parts: [group] })
        continue
      }
      if (known.type !== group.type)
        this.mistakes.add(
          `${group.name}: the objects given hold it as ${known.type} and ${group.type}; a DTCG group has one $type`,
        )
      known.parts.push(group)
    }
    // Which object gave each token: one given by two is a mistake naming both. Also every property a reference may name (targets).
    const givenBy = new Map<string, number>()
    for (const { group, index, source } of given)
      for (const t of group.tokenNames()) {
        const path = `${group.name}.${t}`
        const earlier = givenBy.get(path)
        if (earlier !== undefined)
          this.mistakes.add(
            `${path}: token objects ${earlier + 1} and ${index + 1} given (${nameOf(sources[earlier]!)}, ${nameOf(source)}) both define it; keep it in one`,
          )
        givenBy.set(path, index)
        this.targets.set(`${group.name}-${t}`, { path, type: group.type })
      }
  }

  files(): DtcgOutput {
    const tokens = this.lightTokens()
    const tokenGroups = [...this.groups.values()].flatMap(
      (fileGroup) => fileGroup.parts,
    )
    if (!tokenGroups.some((g) => g.hasLightDark())) return { tokens }
    const contexts = {
      light: [this.dualOnly('light')],
      dark: [this.dualOnly('dark')],
    }
    return { tokens, resolver: resolverOf(tokens, contexts) }
  }

  /** Every group, a `{ light, dark }` colour by its light value (the resolver holds the dark one). */
  private lightTokens(): Json {
    return Object.fromEntries(
      [...this.groups].map(([name, { type, parts }]) => [
        name,
        {
          $type: DTCG_TYPE[type],
          ...this.tokensOfAll(parts, 'light', () => true),
        },
      ]),
    )
  }

  /** Only the `{ light, dark }` colours, for a resolver context. */
  private dualOnly(scheme: 'light' | 'dark'): Json {
    const dual = [...this.groups].filter(([, { parts }]) =>
      parts.some((g) => g.hasLightDark()),
    )
    return Object.fromEntries(
      dual.map(([name, { parts }]) => [
        name,
        {
          $type: 'color',
          ...this.tokensOfAll(parts, scheme, (g, t) =>
            isLightDark(g.valueOf(t)),
          ),
        },
      ]),
    )
  }

  /** The tokens of every part of one file group, together. */
  private tokensOfAll(
    parts: readonly TokenGroup[],
    scheme: 'light' | 'dark',
    keep: (g: TokenGroup, token: string) => boolean,
  ): Json {
    const each = parts.map((g) => this.tokensOf(g, scheme, (t) => keep(g, t)))
    return Object.assign({}, ...each) as Json
  }

  private tokensOf(
    g: TokenGroup,
    scheme: 'light' | 'dark',
    keep: (token: string) => boolean,
  ): Json {
    const tokens = g.tokenNames().filter(keep)
    return Object.fromEntries(
      tokens.map((t) => {
        const written = g.valueOf(t)
        const side = isLightDark(written) ? written[scheme] : written
        const where = `${g.name}.${t}`
        return [t, { $value: this.value(g.type, side, where) }]
      }),
    )
  }

  private value(type: TokenType, value: unknown, where: string): unknown {
    const name = typeof value === 'string' ? referenceName(value) : undefined
    if (name !== undefined) return this.reference(name, value as string, where)
    return this.writers[type](value, where)
  }

  private readonly writers: Record<
    TokenType,
    (value: unknown, where: string) => unknown
  > = {
    color: (v, w) => this.color(v, w),
    dimension: (v, w) => this.dimension(v, w),
    fontFamily: (v) => families(String(v)),
    fontWeight: (v, w) => this.weight(v, w),
    shadow: (v, w) => this.shadow(String(v), w),
    duration: (v) => ({ value: v, unit: 'ms' }),
    easing: (v, w) => this.easing(String(v), w),
    number: (v) => v,
  }

  /** `name` is the property `text` (`var(--name)`) points to. */
  private reference(
    name: string,
    text: string,
    where: string,
  ): string | undefined {
    const target = this.targets.get(name)
    if (target) return `{${target.path}}`
    return this.mistakes.add(
      `${where}: ${text} points to a token none of these define; pass its token object too`,
    )
  }

  /** sRGB components and the 6-digit hex, or a colour outside sRGB in its own space; alpha when not opaque. */
  private color(value: unknown, where: string): unknown {
    try {
      const text = String(value)
      const rgb = readColor(text)
      return inSrgb(rgb) ? srgbColor(rgb) : wideColor(text, rgb)
    } catch {
      return this.mistakes.add(
        `${where}: ${JSON.stringify(value)} is a colour glyph can't read, so it has no DTCG form`,
      )
    }
  }

  private dimension(value: unknown, where: string): unknown {
    const found = dimensionOf(String(value).trim())
    if (found && (found.unit === 'px' || found.unit === 'rem'))
      return { value: found.value, unit: found.unit }
    if (found?.unit === '' && found.value === 0) return { value: 0, unit: 'px' }
    return this.mistakes.add(
      `${where}: ${JSON.stringify(value)} has no DTCG form; DTCG dimensions are px or rem`,
    )
  }

  private weight(value: unknown, where: string): unknown {
    const n = typeof value === 'number' ? value : weightNumber(String(value))
    if (n !== undefined && n >= 1 && n <= 1000) return n
    return this.mistakes.add(
      `${where}: ${JSON.stringify(value)} has no DTCG form; write a number from 1 to 1000`,
    )
  }

  private easing(text: string, where: string): unknown {
    const curve = curveOf(text)
    if (curve) return curve
    return this.mistakes.add(
      `${where}: ${JSON.stringify(text)} has no DTCG form; DTCG easings are cubic-bezier curves`,
    )
  }

  /** Each layer as DTCG's shadow object; a reference stays one, slot by slot. */
  private shadow(text: string, where: string): unknown {
    const split = splitTop(text, ',')
    if (split === undefined) return this.notALayer(text, where)
    const layers = split.map((layer) => this.layer(layer, where))
    if (layers.includes(undefined)) return undefined
    return layers.length === 1 ? layers[0] : layers
  }

  private layer(layer: string, where: string): Json | undefined {
    const { inset, lengths, colors } = this.partsOf(layer)
    if (!fitsLayer(lengths, colors)) return this.notALayer(layer, where)
    const [offsetX, offsetY, blur = ZERO, spread = ZERO] = lengths.map((l) =>
      this.value('dimension', l, where),
    )
    const color = this.value('color', colors[0], where)
    const shape = { color, offsetX, offsetY, blur, spread }
    return inset ? { ...shape, inset } : shape
  }

  private notALayer(layer: string, where: string): undefined {
    return this.mistakes.add(
      `${where}: ${JSON.stringify(layer)} has no DTCG form; a shadow layer is two to four lengths and a colour`,
    )
  }

  /** A shadow layer's parts by role: whether it is inset, its lengths, the rest (its colour). */
  private partsOf(layer: string) {
    const parts = splitTop(layer, ' ') ?? []
    const inset = parts.some((p) => p.toLowerCase() === 'inset')
    const rest = parts.filter((p) => p.toLowerCase() !== 'inset')
    const lengths = rest.filter((p) => this.isLength(p))
    return { inset, lengths, colors: rest.filter((p) => !this.isLength(p)) }
  }

  /** A length, or a reference to a dimension token; anything else in a layer is its colour. */
  private isLength(part: string): boolean {
    const name = referenceName(part)
    if (name !== undefined) return this.targets.get(name)?.type === 'dimension'
    const found = dimensionOf(part)
    return found !== undefined && isLength(found)
  }
}

/** Two to four lengths and one colour: what DTCG's shadow object can hold. */
function fitsLayer(lengths: string[], colors: string[]): boolean {
  return lengths.length >= 2 && lengths.length <= 4 && colors.length === 1
}

/** The resolver document: the token file as its set, light and dark as a `colorScheme` modifier. */
function resolverOf(tokens: Json, contexts: Json): Json {
  return {
    version: '2025.10', // the Resolver Module of DTCG 2025.10
    sets: { tokens: { sources: [tokens] } },
    modifiers: { colorScheme: { contexts, default: 'light' } },
    resolutionOrder: [
      { $ref: '#/sets/tokens' },
      { $ref: '#/modifiers/colorScheme' },
    ],
  }
}

/** Whether sRGB shows the colour: each channel within 0–1, give or take rounding. */
function inSrgb({ red, green, blue }: Rgb): boolean {
  return [red, green, blue].every((c) => round(c) >= 0 && round(c) <= 1)
}

/** A colour sRGB shows, as DTCG's sRGB object: components, alpha when not opaque, the 6-digit hex. */
function srgbColor({ red, green, blue, alpha }: Rgb): Json {
  const components = [red, green, blue].map((c) =>
    round(Math.min(1, Math.max(0, c))),
  )
  const hex = `#${components.map(hexByte).join('')}`
  return { colorSpace: 'srgb', components, ...opacityOf(alpha), hex }
}

/**
 * A colour outside sRGB in the space it was written in: `oklab` for an
 * `oklab()` or a mix in oklab, else `oklch`, where glyph computes wide
 * colours. No hex: a 6-digit hex would be another, clipped colour.
 */
function wideColor(text: string, rgb: Rgb): Json {
  const lab = rgbToOklab(rgb)
  const source = text.trim().toLowerCase()
  const oklab =
    source.startsWith('oklab(') || /^color-mix\(\s*in\s+oklab\b/.test(source)
  if (oklab) {
    const components = [lab.lightness, lab.a, lab.b].map(round)
    return { colorSpace: 'oklab', components, ...opacityOf(rgb.alpha) }
  }
  const { lightness, chroma, hue } = oklabToOklch(lab)
  const components = [
    round(lightness),
    round(chroma),
    hue === null ? 'none' : roundHue(hue),
  ]
  return { colorSpace: 'oklch', components, ...opacityOf(rgb.alpha) }
}

/** Hue in degrees (0 to 360), not a 0-to-1 share like the others: two decimals are already finer than any visible step. */
function roundHue(degrees: number): number {
  return Math.round(degrees * 100) / 100
}

/** DTCG's alpha, only when not opaque. */
function opacityOf(alpha: number): Json {
  return alpha === 1 ? {} : { alpha: round(alpha) }
}

function hexByte(channel: number): string {
  return Math.round(channel * 255)
    .toString(16)
    .padStart(2, '0')
}

/** A weight word (DTCG's or CSS's) or a number written as text. */
function weightNumber(word: string): number | undefined {
  return Object.hasOwn(WEIGHT_WORDS, word) ? WEIGHT_WORDS[word] : numberOf(word)
}

/** A keyword's curve, or a `cubic-bezier()`'s four numbers; else nothing. */
function curveOf(text: string): number[] | undefined {
  const keyword = text.trim().toLowerCase()
  if (Object.hasOwn(EASING_CURVES, keyword)) return [...EASING_CURVES[keyword]!]
  const call = /^cubic-bezier\((.*)\)$/i.exec(text.trim())
  const numbers = call ? splitTop(call[1]!, ',')?.map(numberOf) : undefined
  if (numbers?.length === 4 && !numbers.includes(undefined))
    return numbers as number[]
  return undefined
}

/** DTCG's zero: it wants a unit even then. */
const ZERO = { value: 0, unit: 'px' }

/** How a mistake names a token object: its sheet name (`glyph.tokens(color)`). */
function nameOf(source: Defined<unknown>): string {
  const { name } = source as Partial<Sheet>
  return typeof name === 'string' ? name : 'a token object'
}

/** A font-family list as DTCG's array of names, quotes taken off. */
function families(list: string): string[] {
  return (splitTop(list, ',') ?? [list]).map((name) =>
    name.trim().replace(/^(["'])(.*)\1$/, '$2'),
  )
}
