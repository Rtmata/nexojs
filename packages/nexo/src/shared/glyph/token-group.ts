import { NAME } from './reference'
import { BREAKS_OUT_OF_CSS } from './style-block'
import {
  GROUP_TYPES,
  TypedGroup,
  type LightDark,
  type TokenType,
} from './typed'

/** What may follow `--` in a custom property glyph writes, unescaped: the name rule references read too. */
export const CSS_NAME = new RegExp(`^${NAME}$`)

/**
 * Names a group can't take, and why: the token object keeps two for its
 * sheet, `defineTheme` reads three as its options beside the groups, and
 * `defineAccent` one.
 */
const RESERVED: Record<string, string> = {
  css: 'the tokens keep .css and .name for their sheet',
  name: 'the tokens keep .css and .name for their sheet',
  from: 'defineTheme reads it as an option, beside the groups',
  colorScheme: 'defineTheme reads it as an option, beside the groups',
  contrastChecks: 'defineTheme reads it as an option, beside the groups',
  within: 'defineAccent reads it as an option, beside the groups',
}

/** How each type is written in CSS; `undefined` when the value isn't one. */
const WRITERS: Record<TokenType, (value: unknown) => string | undefined> = {
  color: (v) =>
    isLightDark(v) ? `light-dark(${v.light}, ${v.dark})` : text(v),
  dimension: text,
  fontFamily: text,
  fontWeight: (v) => (isFiniteNumber(v) ? String(v) : text(v)),
  shadow: text,
  duration: (v) => (isFiniteNumber(v) ? `${v}ms` : reference(v)),
  easing: text,
  number: (v) => (isFiniteNumber(v) ? String(v) : reference(v)),
}

/** What each type expects, for the error that names a wrong value. */
export const EXPECTED: Record<TokenType, string> = {
  color: 'a CSS colour or { light, dark }',
  dimension: 'a CSS length such as "1rem"',
  fontFamily: 'a font-family list',
  fontWeight: 'a weight such as 400',
  shadow: 'a CSS shadow',
  duration: 'milliseconds as a number, such as 150',
  easing: 'a CSS easing such as "ease-out"',
  number: 'a number',
}

/** `value` as CSS for a token of `type`, or `undefined` when it isn't one. */
export function cssValue(type: TokenType, value: unknown): string | undefined {
  return WRITERS[type](value)
}

/**
 * One group of tokens and its type. Each token becomes the custom property
 * `--<group>-<name>`, the one rule, and is read through `var()` of it.
 */
export class TokenGroup {
  readonly #tokens: Readonly<Record<string, unknown>>

  /** `tokens` is copied, `{ light, dark }` too: changing the object given later changes nothing here. */
  constructor(
    readonly name: string,
    readonly type: TokenType,
    tokens: Readonly<Record<string, unknown>>,
  ) {
    checkName(name, `group "${name}"`)
    if (Object.hasOwn(RESERVED, name)) throw new Error(reservedMessage(name))
    for (const token of Object.keys(tokens))
      checkName(token, `${name}.${token}`)
    const copied = Object.entries(tokens).map(([token, value]) => [
      token,
      isRecord(value) ? Object.freeze({ ...value }) : value,
    ])
    this.#tokens = Object.freeze(Object.fromEntries(copied))
  }

  /** name → `var(--<group>-<name>)`, the leaves of the token object. */
  references(): Record<string, string> {
    const names = this.tokenNames()
    return Object.fromEntries(
      names.map((n) => [n, `var(${this.#property(n)})`]),
    )
  }

  /** One `--<group>-<name>: value;` per token, or per token of `names`. */
  declarations(names: readonly string[] = this.tokenNames()): string[] {
    return names.map(
      (token) =>
        `${this.#property(token)}: ${this.#written(token, this.#tokens[token])};`,
    )
  }

  /** Whether a colour depends on the scheme: `light-dark()` needs `color-scheme`. */
  hasLightDark(): boolean {
    return Object.values(this.#tokens).some(isLightDark)
  }

  tokenNames(): string[] {
    return Object.keys(this.#tokens)
  }

  has(token: string): boolean {
    return Object.hasOwn(this.#tokens, token)
  }

  /** The token's value as written: a value of the type, a reference or `{ light, dark }`. */
  valueOf(token: string): unknown {
    return this.has(token) ? this.#tokens[token] : undefined
  }

  /** The same group with `changes` over its values: a theme's group. */
  with(changes: Readonly<Record<string, unknown>>): TokenGroup {
    return new TokenGroup(this.name, this.type, { ...this.#tokens, ...changes })
  }

  #property(token: string): string {
    return `--${this.name}-${token}`
  }

  #written(token: string, value: unknown): string {
    const css = cssValue(this.type, value)
    const where = `${this.name}.${token}`
    if (css === undefined)
      throw new Error(
        `glyph: ${where} is ${shownValue(value)}; a ${this.type} token is ${EXPECTED[this.type]}`,
      )
    if (BREAKS_OUT_OF_CSS.test(css))
      throw new Error(
        `glyph: ${where} is ${JSON.stringify(css)}; a token's value can't hold ; { } or line breaks, which would end its declaration`,
      )
    return css
  }
}

/**
 * The group behind `name: value` in `defineTokens`: a known name gives its
 * type, `typed` states one, anything else is a mistake to fix.
 */
export function groupFrom(name: string, value: unknown): TokenGroup {
  if (value instanceof TypedGroup) return typedGroup(name, value)
  if (!Object.hasOwn(GROUP_TYPES, name))
    throw new Error(unknownGroupMessage(name))
  const type = GROUP_TYPES[name as keyof typeof GROUP_TYPES]
  return new TokenGroup(name, type, ensureTokens(name, value))
}

/** A group's tokens are an object (plain JS, or a cast, may give anything): checked before they're read. */
function ensureTokens(name: string, value: unknown): Record<string, unknown> {
  if (isRecord(value)) return value
  throw new Error(
    `glyph: "${name}" is not an object of tokens; write ${name}: { name: value }`,
  )
}

function unknownGroupMessage(name: string): string {
  const known = Object.keys(GROUP_TYPES).join(', ')
  return `glyph: "${name}" is not a known token group (${known}); say its type: ${name}: typed('color', { … })`
}

function typedGroup(
  name: string,
  group: TypedGroup<TokenType, {}>,
): TokenGroup {
  if (!Object.hasOwn(WRITERS, group.type))
    throw new Error(
      `glyph: typed('${group.type}', …) for "${name}": the types are ${Object.keys(WRITERS).join(', ')}`,
    )
  return new TokenGroup(name, group.type, ensureTokens(name, group.tokens))
}

function checkName(name: string, where: string): void {
  if (CSS_NAME.test(name)) return
  throw new Error(
    `glyph: ${where} can't be part of a CSS custom property name; use letters, digits, - and _`,
  )
}

function reservedMessage(name: string): string {
  return `glyph: a token group can't be called "${name}": ${RESERVED[name]}`
}

/** `{ light, dark }`, each side text: a colour per scheme. */
export function isLightDark(value: unknown): value is LightDark {
  return (
    isRecord(value) &&
    typeof value.light === 'string' &&
    typeof value.dark === 'string'
  )
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** A number CSS can write: `Infinity` and `NaN` aren't. */
function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

/** A value for a message: `Infinity` as itself, which JSON would show as `null`. */
export function shownValue(value: unknown): string {
  return typeof value === 'number' ? String(value) : JSON.stringify(value)
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

function reference(value: unknown): string | undefined {
  return typeof value === 'string' && value.startsWith('var(--')
    ? value
    : undefined
}
