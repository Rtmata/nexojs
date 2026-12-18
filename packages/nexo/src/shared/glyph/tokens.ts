import { checkProblems, contrastShortfalls, lineOf } from './contrast-checks'
import { referenceCycles } from './grammar/cycles'
import { rule, sheet, type Sheet } from './sheet'
import type { ContrastPair } from './theme'
import { groupFrom, type TokenGroup } from './token-group'
import {
  DEFINITION,
  TokenSet,
  type ColorScheme,
  type ContrastCheck,
  type Defined,
} from './token-set'
import type {
  GROUP_TYPES,
  GroupOf,
  KnownGroup,
  TokenType,
  TypedGroup,
} from './typed'

type Reserved =
  'css' | 'name' | 'from' | 'colorScheme' | 'contrastChecks' | 'within'

/** The message TS shows for a group it can't type. */
type UnknownGroup<G extends string> =
  `glyph: "${G}" is not a known token group (color, space, size, radius, font, weight, shadow, duration, easing, z); say its type: ${G}: typed('color', { … })`

type ReservedGroup<G extends string> =
  `glyph: a token group can't be called "${G}": the tokens keep .css and .name for their sheet, defineTheme reads from, colorScheme and contrastChecks as options, and defineAccent within`

/** What each group of `D` must be: its known type, a `typed` group, or an error that says why. */
export type Checked<D> = {
  [G in keyof D]: G extends Reserved
    ? ReservedGroup<G>
    : G extends KnownGroup
      ? GroupOf<(typeof GROUP_TYPES)[G]>
      : D[G] extends TypedGroup<TokenType, infer N>
        ? TypedGroup<TokenType, N>
        : UnknownGroup<G & string>
}

/** A group's token names: its own keys, or a `typed` group's. */
export type NamesOf<V> = V extends TypedGroup<TokenType, infer N> ? N : V

/** Each token read as `var(--<group>-<name>)`, the exact string it is. */
type Leaves<G extends string, N> = {
  readonly [K in keyof N & (string | number)]: `var(--${G}-${K})`
}

/**
 * What `defineTokens` returns: the groups' leaves, the sheet that defines
 * them, and its values underneath, for themes and `resolve`.
 */
export type Tokens<D> = {
  readonly [G in keyof D & string]: Leaves<G, NamesOf<D[G]>>
} & Sheet &
  Defined<D>

/** `defineTokens`' options. */
export interface TokenOptions<D> {
  /**
   * Pairs whose contrast these tokens keep, checked now and in
   * every theme made from them: `[['on-primary', 'primary', 'text']]`.
   * A name is a token of `color`; `brand.ink` names one of another colour
   * group of these tokens.
   */
  readonly contrastChecks?: readonly ContrastPair<D>[]
  /**
   * The token objects these tokens' references point into (a palette), so
   * glyph can follow them to a final value: for contrast and `resolve`.
   * The CSS doesn't need it: the browser follows `var()` itself.
   */
  readonly refersTo?: readonly Defined<unknown>[]
  /**
   * Fixes `color-scheme` on `:root`: the page is always this scheme, its
   * native controls and `light-dark()` colours too, and contrast is
   * measured in it alone. A theme without its own takes it. Without it,
   * `light dark` when a colour is `{ light, dark }`, else the browser's.
   */
  readonly colorScheme?: ColorScheme
}

/**
 * Tokens as custom properties by one visible rule, `--<group>-<name>`.
 * Each leaf of the result is the `var()` that reads its token, the
 * result is also the sheet that defines them on `:root`, in the
 * `glyph.tokens` layer. A token may point to another; a colour may be
 * `{ light, dark }`, emitted as `light-dark()` with `color-scheme`, or
 * the one `colorScheme` fixes. Pairs in `contrastChecks` that fall short
 * throw, naming each.
 *
 *   const palette = defineTokens({ blue: typed('color', { 500: '#3b82f6' }) })
 *   const tokens = defineTokens(
 *     {
 *       color: { primary: palette.blue[500], 'on-primary': '#fff', text: { light: '#222', dark: '#eee' } },
 *       space: { m: '1rem' },
 *     },
 *     { contrastChecks: [['on-primary', 'primary', 'text']], refersTo: [palette] },
 *   )
 *   tokens.color.primary // 'var(--color-primary)'
 *   tokens.css           // … :root { color-scheme: light dark; --color-primary: var(--blue-500); … }
 *   static styles = [palette, tokens]
 */
/* @__NO_SIDE_EFFECTS__ */
export function defineTokens<const D extends Checked<D>>(
  groups: D,
  options: TokenOptions<NoInfer<D>> = {},
): Tokens<D> {
  const table = Object.entries(groups).map(([name, value]) =>
    groupFrom(name, value),
  )
  return tokenObject(table, checkedSet(table, options)) as Tokens<D>
}

/** The leaves of each group, the sheet, and the values underneath: one frozen object. */
function tokenObject(table: TokenGroup[], set: TokenSet): object {
  const leaves = table.map((group) => [
    group.name,
    Object.freeze(group.references()),
  ])
  const own = tokenSheet(table, set)
  return Object.freeze({
    ...Object.fromEntries(leaves),
    ...own,
    [DEFINITION]: set,
  })
}

/**
 * The tokens' values, once their scheme is one, each custom property has
 * one token, no reference loops back, and their pairs name real colours
 * that reach the contrast asked.
 */
function checkedSet(
  table: TokenGroup[],
  options: {
    readonly contrastChecks?: readonly ContrastCheck[]
    readonly refersTo?: readonly Defined<unknown>[]
    readonly colorScheme?: ColorScheme
  },
): TokenSet {
  const { contrastChecks = [], refersTo = [], colorScheme } = options
  if (colorScheme !== undefined && !SCHEMES.includes(colorScheme))
    throw new Error(
      `glyph: colorScheme: ${JSON.stringify(colorScheme)} is not "light" or "dark"`,
    )
  ensureOneTokenPerProperty(table)
  const referred = refersTo.map((tokens) => tokens[DEFINITION])
  const set = new TokenSet(table, contrastChecks, referred, colorScheme)
  const paths = table.flatMap((group) =>
    group.tokenNames().map((token) => `${group.name}.${token}`),
  )
  // Contrast is measured last, once references and pairs are sound. A theme checks its pairs before cycles: it finds cycles in the merged tokens, which need its pairs sound.
  const cycles = referenceCycles(set, paths).map((error) => error.message)
  if (cycles.length > 0) throw new Error(`glyph: ${cycles.join('; ')}`)
  const pairProblems = checkProblems(set, contrastChecks)
  if (pairProblems.length > 0)
    throw new Error(`glyph: ${pairProblems.join('; ')}`)
  const shortfalls = contrastShortfalls(set).map(lineOf)
  if (shortfalls.length > 0) throw new Error(`glyph: ${shortfalls.join('; ')}`)
  return set
}

/**
 * `--<group>-<token>` can be spelt twice when a group name has a dash
 * (`color` + `surface-dark`, `color-surface` + `dark`): CSS would keep the
 * last, and glyph would measure and resolve the first.
 */
function ensureOneTokenPerProperty(table: readonly TokenGroup[]): void {
  const owners = new Map<string, string>()
  for (const group of table)
    for (const token of group.tokenNames()) {
      const property = `${group.name}-${token}`
      const path = `${group.name}.${token}`
      const before = owners.get(property)
      if (before)
        throw new Error(
          `glyph: ${before} and ${path} both write --${property}; rename one`,
        )
      owners.set(property, path)
    }
}

/**
 * Named after its groups, so two token objects (a palette and its meanings)
 * stay two sheets, and the same groups twice are one.
 */
function tokenSheet(table: TokenGroup[], set: TokenSet): Sheet {
  const name = `glyph.tokens(${table.map((group) => group.name).join(', ')})`
  const follows = set.hasLightDark() ? 'light dark' : undefined // light-dark() follows it
  const scheme = set.colorScheme ?? follows
  const lines = [
    ...(scheme ? [`color-scheme: ${scheme};`] : []),
    ...set.declarations(),
  ]
  return sheet(name, 'glyph.tokens', rule(':root', lines))
}

/** The schemes `:root` may fix: it has no room around it to inherit from. */
const SCHEMES: readonly ColorScheme[] = ['light', 'dark']
