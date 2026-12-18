import { cssString } from '../css-string'
import { round } from '../grammar/numbers'
import { isRecord as isJson } from '../token-group'
import { CSS_NAME } from '../token-group'
import { defineTokens, type Tokens } from '../tokens'
import { GROUP_TYPES, typed, type TokenType } from '../typed'
import { DTCG_TYPE, Mistakes, WEIGHT_WORDS, type Json } from './common'

/** What `readDtcg` gives: token objects whose groups are known only when the file is read. */
export type DtcgTokens = Tokens<Record<string, Record<string, unknown>>>

/** One token found in the file: where, the types it says or inherits, and its value as written. */
interface Found {
  readonly path: string[]
  readonly ownType?: string
  readonly inherited?: string
  readonly value: unknown
}

/** A token ready for its glyph group. */
interface Placed {
  /** Where the file has it: `color.blue.500`. */
  readonly where: string
  readonly name: string
  readonly value: unknown
  readonly type: TokenType
}

/** DTCG's `$type`s glyph has a type for, back to glyph's names. */
const GLYPH_TYPE = Object.fromEntries(
  Object.entries(DTCG_TYPE).map(([glyph, dtcg]) => [dtcg, glyph]),
) as Record<string, TokenType>

/** CSS's generic families: written bare, every other name quoted. */
const GENERIC_FAMILIES = new Set([
  ...['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui'],
  ...['ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded', 'emoji'],
  ...['math', 'fangsong'],
])

/**
 * DTCG 2025.10 JSON as glyph's tokens: a token file, or a resolver
 * whose one modifier has only `light` and `dark` contexts — colours that
 * differ become `{ light, dark }`. A resolver is read as its
 * `resolutionOrder` says, a later set or context overriding an earlier one
 * in both schemes; a source may point to a set. A top-level group is a
 * glyph group; deeper levels join with `-` (`color.blue.500` →
 * `--color-blue-500`), and two paths that join to one name are a mistake.
 * References, `{a.b}` or a `$ref` to a whole token, stay references. What
 * glyph has no form for (`$extends`, a `$ref` to part of a value, a
 * gradient, a file a resolver points to, a second modifier or another
 * context) is a mistake: all of them are thrown in one message.
 *
 *   const tokens = readDtcg(JSON.parse(await Bun.file('tokens.json').text()))
 */
export function readDtcg(json: unknown): DtcgTokens {
  const reader = new DtcgReader()
  const groups = reader.groups(json)
  reader.mistakes.throwIfAny()
  return defineTokens(groups as never) as unknown as DtcgTokens // a file's names: TS can't know them
}

class DtcgReader {
  readonly mistakes = new Mistakes('readDtcg')
  /** Every token, with its light value: a token file's only side, a resolver's light one. */
  private readonly light = new Map<string, Found>()
  /** A resolver's dark side: what its sets and the modifier's dark context give, by path. */
  private readonly dark = new Map<string, Found>()
  private hasReadModifier = false
  /** Sets, groups and tokens read so far: a set two others read is read twice, so nested ones could grow without end. */
  private nodesRead = 0

  /** The file's tokens grouped as glyph wants them, ready for `defineTokens`. */
  groups(json: unknown): Record<string, unknown> {
    if (!isJson(json)) {
      this.mistakes.add('the file is not a JSON object')
      return {}
    }
    this.readTokens(json)
    const groups = [...this.byGroup()].map(([name, tokens]) => [
      name,
      this.group(name, tokens),
    ])
    return Object.fromEntries(groups)
  }

  /** Fills `light`, and `dark` too when the file is a resolver. */
  private readTokens(json: Json): void {
    if ('resolutionOrder' in json) return this.resolver(json)
    this.walk(json, [], undefined, [this.light])
  }

  /** The tokens glyph can hold, by their top-level group. */
  private byGroup() {
    const byGroup = new Map<string, Placed[]>()
    for (const token of this.light.values()) {
      const placed = this.placed(token)
      const group = token.path[0]!
      if (placed) byGroup.set(group, [...(byGroup.get(group) ?? []), placed])
    }
    return byGroup
  }

  /**
   * A resolver, as DTCG's Resolver Module orders it: each item in turn,
   * a later one overriding an earlier one. A set gives both sides; the
   * modifier's light context gives the light side, its dark context the dark.
   */
  private resolver(json: Json): void {
    if (json.version !== undefined && !RESOLVER_VERSIONS.has(json.version))
      this.mistakes.add(
        `version ${JSON.stringify(json.version)}: glyph reads the resolver of DTCG 2025.10 ("2025.10", or the older "2025-10-01")`,
      )
    const order = json.resolutionOrder
    if (!Array.isArray(order) || order.length === 0) {
      this.mistakes.add(
        'resolutionOrder lists the sets and modifiers to read, in order',
      )
      return
    }
    for (const item of order) this.step(json, item)
    this.checkLightToo()
  }

  /** One item of the order: a set's sources walked into both sides, or the modifier read. */
  private step(json: Json, item: unknown): void {
    const target = pointed(json, item)
    if (isJson(target) && Array.isArray(target.sources))
      return this.source(json, item, [this.light, this.dark], new Set())
    if (isJson(target) && isJson(target.contexts))
      return this.modifier(json, target.contexts)
    this.mistakes.add(
      `resolutionOrder: ${JSON.stringify(item)} is neither a set nor a modifier glyph can read`,
    )
  }

  /** The one modifier glyph holds: its light context into the light side, its dark into the dark. */
  private modifier(json: Json, contexts: Json): void {
    if (this.hasReadModifier) {
      this.mistakes.add(
        'a second modifier: glyph reads one, with light and dark',
      )
      return
    }
    this.hasReadModifier = true
    const { light, dark } = contexts
    const names = Object.keys(contexts)
    if (!Array.isArray(light) || !Array.isArray(dark) || names.length !== 2) {
      this.mistakes.add(
        `a modifier with contexts ${names.join(', ')}: glyph reads one with only light and dark`,
      )
      return
    }
    for (const source of light)
      this.source(json, source, [this.light], new Set())
    for (const source of dark) this.source(json, source, [this.dark], new Set())
  }

  /** Every token the dark side has, the light one has too. */
  private checkLightToo(): void {
    for (const path of this.dark.keys())
      if (!this.light.has(path))
        this.mistakes.add(
          `${path}: only the dark context has it; glyph needs a light value too`,
        )
  }

  /**
   * Inline tokens, or a pointer within the resolver: to tokens, or to a
   * set, whose sources are read in its place. `sets` holds the sets on
   * the way here, so a set that points back to itself stops; a set two
   * others read is read twice, which is no cycle.
   */
  private source(
    json: Json,
    source: unknown,
    into: readonly Map<string, Found>[],
    sets: Set<unknown>,
  ): void {
    const target = pointed(json, source)
    if (isJson(target) && Array.isArray(target.sources)) {
      if (sets.has(target)) {
        this.mistakes.add(
          `${JSON.stringify(source)}: the set points back to itself`,
        )
        return
      }
      this.countRead()
      if (this.nodesRead > MAX_NODES_READ) return
      sets.add(target)
      for (const s of target.sources) this.source(json, s, into, sets)
      sets.delete(target)
      return
    }
    if (isJson(target) && isJson(target.contexts)) {
      this.mistakes.add(
        `${JSON.stringify(source)}: a source can't point to a modifier; only resolutionOrder may`,
      )
      return
    }
    if (isJson(target) && !('$ref' in target))
      return this.walk(target, [], undefined, into)
    this.mistakes.add(
      `${JSON.stringify(source)}: glyph reads a resolver's sources inline or within it, not other files; put the tokens inline`,
    )
  }

  /** Every token under `node`, its `$type` inherited from the nearest group that says one. */
  private walk(
    node: Json,
    path: string[],
    inherited: string | undefined,
    into: readonly Map<string, Found>[],
  ): void {
    this.countRead()
    if (this.nodesRead > MAX_NODES_READ) return
    const ownType = typeof node.$type === 'string' ? node.$type : undefined
    if ('$value' in node) {
      const value = node.$value
      const token = { path, ownType, inherited, value }
      for (const side of into) side.set(path.join('.'), token)
      return
    }
    if ('$extends' in node) this.extendsNotRead(path)
    this.walkChildren(node, path, ownType ?? inherited, into)
  }

  /** Counts one more set, group or token read; passing the limit is said once, as a mistake. */
  private countRead(): void {
    this.nodesRead++
    if (this.nodesRead === MAX_NODES_READ + 1)
      this.mistakes.add(
        `the resolver reads over ${MAX_NODES_READ} sets, groups and tokens; point to each set fewer times`,
      )
  }

  private extendsNotRead(path: string[]): void {
    this.mistakes.add(
      `${path.join('.') || 'the file'}: $extends isn't read by glyph; write the group's tokens out`,
    )
  }

  private walkChildren(
    node: Json,
    path: string[],
    type: string | undefined,
    into: readonly Map<string, Found>[],
  ): void {
    for (const [key, child] of Object.entries(node)) {
      if (key.startsWith('$') && key !== '$root') continue
      const next = key === '$root' ? path : [...path, key] // $root is its group's own token
      if (isJson(child)) this.walk(child, next, type, into)
      else
        this.mistakes.add(`${next.join('.')}: a token is an object with $value`)
    }
  }

  /** The token as glyph holds it, or a mistake that says why it can't be. */
  private placed(token: Found): Placed | undefined {
    const where = token.path.join('.')
    const name = this.nameOf(token.path, where)
    if (name === undefined) return undefined
    const dtcgType = this.typeOf(token, new Set())
    const type = ownEntry(GLYPH_TYPE, dtcgType)
    if (!type)
      return this.mistakes.add(
        `${where}: glyph has no ${dtcgType ?? 'untyped'} tokens`,
      )
    const darkValue = this.dark.get(where)?.value
    return { where, name, type, value: this.bothSides(type, token, darkValue) }
  }

  /** The token's name in its group: the path after the group, joined with `-`. */
  private nameOf(path: string[], where: string): string | undefined {
    const [group, ...rest] = path
    if (!group || rest.length === 0)
      return this.mistakes.add(
        `${where}: a token sits in a group in glyph; put it in one`,
      )
    const name = rest.join('-')
    if ([group, name].every((n) => CSS_NAME.test(n))) return name
    return this.mistakes.add(
      `${where}: names in glyph use letters, digits, - and _`,
    )
  }

  /** The value read; when the dark context differs, `{ light, dark }`. */
  private bothSides(
    type: TokenType,
    token: Found,
    darkValue: unknown,
  ): unknown {
    const where = token.path.join('.')
    const light = this.value(type, token.value, where)
    const same =
      darkValue === undefined ||
      JSON.stringify(darkValue) === JSON.stringify(token.value)
    return same ? light : this.dual(type, light, darkValue, where)
  }

  /** Its own `$type`, else the type of the token it points to (DTCG §5.2.2), else its group's. */
  private typeOf(token: Found, seen: Set<Found>): string | undefined {
    if (token.ownType) return token.ownType
    const path = referencePath(token.value)
    const target = path === undefined ? undefined : this.light.get(path)
    if (target && !seen.has(target)) return this.typeOf(target, seen.add(token))
    return token.inherited
  }

  private dual(
    type: TokenType,
    light: unknown,
    dark: unknown,
    where: string,
  ): unknown {
    if (type !== 'color')
      return this.mistakes.add(
        `${where}: only colours change with the scheme in glyph`,
      )
    return { light, dark: this.value(type, dark, where) }
  }

  /** One glyph group: a known name with its own type, else `typed`. */
  private group(name: string, tokens: Placed[]): unknown {
    const type = this.oneType(name, tokens)
    if (type === undefined) return undefined
    if (this.reportNameClashes(tokens)) return undefined
    const values = Object.fromEntries(tokens.map((t) => [t.name, t.value]))
    const known = ownEntry(GROUP_TYPES as Record<string, TokenType>, name)
    if (known === undefined) return typed(type, values as never) // a file's names: TS can't know them
    if (known === type) return values
    return this.mistakes.add(
      `${name}: in glyph the group ${name} holds ${known} tokens, the file gives ${type}`,
    )
  }

  /** Notes each pair of paths that give one name (`blue-500`, `blue.500`) as a mistake; true if any. */
  private reportNameClashes(tokens: Placed[]): boolean {
    const first = new Map<string, Placed>()
    let clash = false
    for (const token of tokens) {
      const earlier = first.get(token.name)
      if (!earlier) {
        first.set(token.name, token)
        continue
      }
      clash = true
      const property = `--${token.where.split('.')[0]}-${token.name}`
      this.mistakes.add(
        `${earlier.where} and ${token.where} are both ${property}; rename one`,
      )
    }
    return clash
  }

  private oneType(name: string, tokens: Placed[]): TokenType | undefined {
    const types = [...new Set(tokens.map((t) => t.type))]
    if (types.length === 1) return types[0]
    return this.mistakes.add(
      `${name}: a glyph group holds one type, this one has ${types.join(' and ')}`,
    )
  }

  /** A reference as `var()`, else the value read as its type. */
  private value(type: TokenType, value: unknown, where: string): unknown {
    if (isReference(value)) return this.reference(value, where)
    return this.readers[type](value, where)
  }

  /** `var(--a-b)` for a whole token in the file; a `$ref` into part of a value is a mistake. */
  private reference(value: unknown, where: string): string | undefined {
    const path = referencePath(value)
    if (path === undefined)
      return this.mistakes.add(
        `${where}: a $ref to part of a value (${(value as Json).$ref}) isn't read by glyph; point to a whole token`,
      )
    if (!this.light.has(path))
      return this.mistakes.add(
        `${where}: ${JSON.stringify(value)} points to no token in the file`,
      )
    return `var(--${path.split('.').join('-')})`
  }

  private readonly readers: Record<
    TokenType,
    (value: unknown, where: string) => unknown
  > = {
    color: (v, w) => this.color(v, w),
    dimension: (v, w) =>
      this.measure(v, w, ['px', 'rem'], (n, u) => `${n}${u}`),
    fontFamily: (v, w) => this.families(v, w),
    fontWeight: (v, w) => this.weight(v, w),
    shadow: (v, w) => this.shadow(v, w),
    duration: (v, w) =>
      this.measure(v, w, ['ms', 's'], (n, u) =>
        u === 's' ? round(n * 1000) : n,
      ),
    easing: (v, w) => this.curve(v, w),
    number: (v, w) =>
      typeof v === 'number'
        ? v
        : this.mistakes.add(`${w}: a number token holds a JSON number`),
  }

  /**
   * DTCG's colour object as CSS: its space and components, which the hex
   * only stands in for (an oklch's hex is a clipped sRGB one). The hex is
   * read where glyph doesn't know the space, or where it is the same sRGB
   * colour to the byte, written as the file wrote it.
   */
  private color(value: unknown, where: string): unknown {
    const { colorSpace, components, alpha, hex } = isJson(value) ? value : {}
    const validHex = typeof hex === 'string' && HEX.test(hex) ? hex : undefined
    const known = COLOR_SPACES.has(colorSpace)
    if (!known && validHex) {
      if (alpha === undefined || alpha === 1) return validHex
      if (typeof alpha === 'number' && alpha >= 0 && alpha <= 1)
        return (
          validHex +
          Math.round(alpha * 255)
            .toString(16)
            .padStart(2, '0')
        )
      return this.mistakes.add(
        `${where}: a colour's alpha is a number from 0 to 1`,
      )
    }
    const problem = colorProblem(colorSpace, components, alpha)
    if (problem) return this.mistakes.add(`${where}: ${problem}`)
    const alphaSuffix =
      alpha !== undefined && alpha !== 1 ? ` / ${alpha as number}` : ''
    const parts = (components as unknown[]).map((x) =>
      x === 'none' ? 'none' : round(Number(x)),
    )
    if (validHex && !alphaSuffix && colorSpace === 'srgb') {
      const bytes = parts.map((x) => (x === 'none' ? 0 : Math.round(x * 255)))
      const fromHex = [1, 3, 5].map((i) =>
        parseInt(validHex.slice(i, i + 2), 16),
      )
      if (bytes.every((b, i) => b === fromHex[i])) return validHex
    }
    return colorText(colorSpace as string, parts, alphaSuffix)
  }

  private measure(
    value: unknown,
    where: string,
    units: string[],
    written: (n: number, unit: string) => unknown,
  ): unknown {
    if (
      isJson(value) &&
      typeof value.value === 'number' &&
      units.includes(String(value.unit))
    )
      return written(value.value, String(value.unit))
    return this.mistakes.add(
      `${where}: expected { value, unit } with unit ${units.join(' or ')}`,
    )
  }

  private families(value: unknown, where: string): unknown {
    const names = typeof value === 'string' ? [value] : value
    if (!Array.isArray(names) || !names.every((n) => typeof n === 'string'))
      return this.mistakes.add(
        `${where}: a font family is a name or a list of names`,
      )
    const quoted = (n: string) => `"${cssString(n)}"` // a file's text never leaves its string
    return names
      .map((n) => (GENERIC_FAMILIES.has(n) ? n : quoted(n)))
      .join(', ')
  }

  private weight(value: unknown, where: string): unknown {
    if (typeof value === 'number' && value >= 1 && value <= 1000) return value
    return (
      ownEntry(WEIGHT_WORDS, String(value)) ??
      this.mistakes.add(
        `${where}: ${JSON.stringify(value)} is not a DTCG font weight`,
      )
    )
  }

  private curve(value: unknown, where: string): unknown {
    if (
      Array.isArray(value) &&
      value.length === 4 &&
      value.every((n) => typeof n === 'number')
    )
      return `cubic-bezier(${value.join(', ')})`
    return this.mistakes.add(`${where}: a cubicBezier is four numbers`)
  }

  /** One or several shadow objects as CSS; each slot, or a whole layer, may be a reference. */
  private shadow(value: unknown, where: string): unknown {
    const layers = Array.isArray(value) ? value : [value]
    const written = layers.map((layer) => this.layer(layer, where))
    return written.includes(undefined) ? undefined : written.join(', ')
  }

  private layer(layer: unknown, where: string): string | undefined {
    if (isReference(layer)) return this.reference(layer, where)
    if (!isJson(layer))
      return this.mistakes.add(
        `${where}: a shadow is { color, offsetX, offsetY, blur, spread }`,
      )
    const parts = this.layerParts(layer, where)
    return parts.includes(undefined) ? undefined : parts.join(' ')
  }

  /** `inset` if it is, the four lengths (a missing one is zero), the colour: as CSS writes a layer. */
  private layerParts(layer: Json, where: string): unknown[] {
    const length = (key: string) =>
      this.value('dimension', layer[key] ?? ZERO, `${where}.${key}`)
    const lengths = ['offsetX', 'offsetY', 'blur', 'spread'].map(length)
    const color = this.value('color', layer.color, `${where}.color`)
    return [...(layer.inset === true ? ['inset'] : []), ...lengths, color]
  }
}

/** What is wrong with a colour object's space, components and alpha, if anything; checked in this order. */
function colorProblem(
  colorSpace: unknown,
  components: unknown,
  alpha: unknown,
): string | undefined {
  const shaped =
    typeof colorSpace === 'string' &&
    Array.isArray(components) &&
    components.length === 3
  if (!shaped) return 'a colour is { colorSpace, components }'
  if (!components.every((x) => typeof x === 'number' || x === 'none'))
    return "a colour's components are numbers or none; a $ref inside a value isn't read by glyph"
  if (!COLOR_SPACES.has(colorSpace))
    return `${JSON.stringify(colorSpace)} is not one of DTCG's colour spaces`
  const isAlpha = typeof alpha === 'number' && alpha >= 0 && alpha <= 1
  if (alpha !== undefined && !isAlpha)
    return "a colour's alpha is a number from 0 to 1"
  return undefined
}

/**
 * More reads (sets, groups, tokens) than any real file needs: past it, sets
 * that read each other twice over (2^n reads, of whatever they hold) would
 * hang whatever reads the file. Each read is kept, not cached, because a
 * later read must win over an earlier one.
 */
const MAX_NODES_READ = 1_000_000

/** A missing shadow length: DTCG makes blur and spread optional; glyph also reads a missing offset as zero. */
const ZERO = { value: 0, unit: 'px' }

/** The resolver's version: 2025.10's own, and the date earlier drafts wrote. */
const RESOLVER_VERSIONS = new Set<unknown>(['2025.10', '2025-10-01'])

/** DTCG's 6-digit hex, the one form it allows. */
const HEX = /^#[0-9a-f]{6}$/i

/** DTCG 2025.10's colour spaces: anything else never reaches the CSS. */
const COLOR_SPACES = new Set<unknown>([
  ...['srgb', 'srgb-linear', 'hsl', 'hwb', 'lab', 'lch', 'oklab', 'oklch'],
  ...['display-p3', 'a98-rgb', 'prophoto-rgb', 'rec2020', 'xyz-d65', 'xyz-d50'],
])

/** A CSS function of its own for these spaces; the rest go through `color()`. */
const SPACES_WITH_FUNCTION = new Set(['lab', 'lch', 'oklab', 'oklch'])

/** The colour as CSS: rgb() for sRGB, percentages where hsl and hwb take them, else the space's function. */
function colorText(
  space: string,
  components: unknown[],
  alphaSuffix: string,
): string {
  const percent = (x: unknown) => (x === 'none' ? x : `${x}%`)
  const [first, second, third] = components
  if (space === 'srgb') {
    const bytes = components.map((x) =>
      x === 'none' ? x : round(Number(x) * 255),
    )
    return `rgb(${bytes.join(' ')}${alphaSuffix})`
  }
  if (space === 'hsl' || space === 'hwb')
    return `${space}(${first} ${percent(second)} ${percent(third)}${alphaSuffix})`
  if (SPACES_WITH_FUNCTION.has(space))
    return `${space}(${components.join(' ')}${alphaSuffix})`
  return `color(${space} ${components.join(' ')}${alphaSuffix})`
}

/** A table's own entry, never one its prototype lends (`constructor`). */
function ownEntry<T>(
  table: Record<string, T>,
  key: string | undefined,
): T | undefined {
  return key !== undefined && Object.hasOwn(table, key) ? table[key] : undefined
}

/** A `{ "$ref": "#/…" }` followed within `json`; anything else as it is. */
function pointed(json: Json, item: unknown): unknown {
  const keys = pointerKeys(item)
  if (!keys) return item
  return keys.reduce<unknown>(
    (at, key) => (isJson(at) && Object.hasOwn(at, key) ? at[key] : undefined),
    json,
  )
}

/** `{ "$ref": "#/a/b" }` → `['a', 'b']`; `undefined` for anything else. */
function pointerKeys(value: unknown): string[] | undefined {
  if (!isJson(value) || typeof value.$ref !== 'string') return undefined
  if (!value.$ref.startsWith('#/')) return undefined
  return value.$ref.slice(2).split('/').map(unescapePointer)
}

/** `{a.b}`, or an object with a `$ref`: a reference, whole or not. */
function isReference(value: unknown): boolean {
  if (typeof value === 'string') return /^\{[^{}]+\}$/.test(value)
  return isJson(value) && typeof value.$ref === 'string'
}

/**
 * The token path a reference names, `$root` folded into its group as the
 * walk does: `{a.b}`, `{ "$ref": "#/a/b" }` or `#/a/b/$value` → `a.b`;
 * `undefined` for a pointer into part of a value or outside the file.
 */
function referencePath(value: unknown): string | undefined {
  const keys =
    typeof value === 'string'
      ? /^\{([^{}]+)\}$/.exec(value)?.[1]?.split('.')
      : pointerKeys(value)
  if (!keys) return undefined
  const whole = (keys.at(-1) === '$value' ? keys.slice(0, -1) : keys).filter(
    (k) => k !== '$root',
  )
  return whole.some((k) => k.startsWith('$')) ? undefined : whole.join('.')
}

/** JSON Pointer's two escapes (RFC 6901). */
function unescapePointer(key: string): string {
  return key.replace(/~1/g, '/').replace(/~0/g, '~')
}
