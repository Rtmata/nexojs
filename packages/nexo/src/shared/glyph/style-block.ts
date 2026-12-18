/** A value a declaration may hold: CSS text, or a number written as it is. */
export type CssValue = string | number

/**
 * Declarations with CSS's own property names (kebab-case), and rules
 * nested by CSS's own selectors as keys (`'&:hover'`, `'@media (…)'`),
 * written as native CSS nesting.
 */
export interface StyleObject {
  readonly [key: string]: CssValue | StyleObject
}

/** `&…` and `@…` keys open a nested rule; any other key is a property. */
export function isNested(key: string): boolean {
  return key.startsWith('&') || key.startsWith('@')
}

/** A property name CSS reads: `color`, `-webkit-line-clamp`, `--x`. */
const PROPERTY = /^-{0,2}[a-z][a-z0-9-]*$/

/**
 * What would end a declaration, the rule, or the `<style>` around it, in
 * a value written in code; a form feed is a line break to CSS. Values a
 * person typed are held to more: `UNSAFE_IN_PERSON_VALUE` in theme-values.
 */
export const BREAKS_OUT_OF_CSS = /[;{}\n\r\f]|<\/style/i

/**
 * A block as lines, nested rules indented inside their own braces. `propertyOf`
 * turns a key into the property written — as written for a style, `--<recipe>-<var>`
 * for a variant's vars — or says why it can't be one; `selectorOf` turns
 * a nested key into the selector written (a variant's weighs no more than
 * its class), as written by default.
 */
export function blockLines(
  block: StyleObject,
  propertyOf: (key: string) => string,
  where: string,
  selectorOf: (key: string) => string = (key) => key,
): string[] {
  return Object.entries(block).flatMap(([key, value]) =>
    isNested(key)
      ? nestedLines(key, value, propertyOf, where, selectorOf)
      : [`${propertyOf(key)}: ${valueText(value, `${where} ${key}`)};`],
  )
}

function nestedLines(
  key: string,
  value: CssValue | StyleObject,
  propertyOf: (key: string) => string,
  where: string,
  selectorOf: (key: string) => string,
): string[] {
  if (BREAKS_OUT_OF_CSS.test(key))
    throw new Error(`glyph: ${where}: "${key}" can't be a selector here`)
  if (typeof value !== 'object')
    throw new Error(
      `glyph: ${where} ${key}: a nested rule holds an object of declarations`,
    )
  const lines = blockLines(value, propertyOf, `${where} ${key}`, selectorOf)
  return ruleLines(selectorOf(key), lines)
}

/** `selector {`, the lines indented, `}`. */
export function ruleLines(
  selector: string,
  lines: readonly string[],
): string[] {
  return [`${selector} {`, ...lines.map((line) => `  ${line}`), '}']
}

/** A style's property as written, once it is one CSS reads. */
export function propertyName(where: string): (key: string) => string {
  return (key) => {
    if (PROPERTY.test(key)) return key
    throw new Error(
      `glyph: ${where}: "${key}" is not a CSS property; write CSS's own name in kebab-case, such as "font-size", or nest with "&…" / "@…"`,
    )
  }
}

/** A value, once it stays inside its declaration. */
export function valueText(value: unknown, where: string): string {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value === 'string' && !BREAKS_OUT_OF_CSS.test(value)) return value
  throw new Error(
    `glyph: ${where}: ${JSON.stringify(value)} can't be a CSS value here; write text without ; { } or line breaks, or a number`,
  )
}

/**
 * `text` cut at each of `separators` that stands outside parentheses,
 * brackets and quotes: `:is(a, b), c` at commas is `:is(a, b)` and ` c`.
 */
export function topLevelParts(text: string, separators: string): string[] {
  const parts = ['']
  let depth = 0
  let quote: string | null = null
  for (const char of text) {
    if (quote) quote = char === quote ? null : quote
    else if (char === '"' || char === "'") quote = char
    else if (char === '(' || char === '[') depth++
    else if (char === ')' || char === ']') depth--
    else if (depth === 0 && separators.includes(char)) {
      parts.push('')
      continue
    }
    parts[parts.length - 1] += char
  }
  return parts
}
