import { replaceReferences } from './reference'
import { cssValue, isLightDark } from './token-group'
import type { ColorScheme, Found, TokenSet } from './token-set'

/**
 * Final values from the definitions, as the browser would compute
 * them for one scheme: each `var(--…)` replaced by the value it points to,
 * each `{ light, dark }` by its side. Nothing is read from a page.
 */
export class Resolver {
  readonly #set: TokenSet
  readonly #scheme: ColorScheme

  constructor(set: TokenSet, scheme: ColorScheme) {
    this.#set = set
    this.#scheme = scheme
  }

  /** The final value of `--<property>`; `seen` is the chain that led here. */
  value(property: string, seen: readonly string[] = []): string {
    if (seen.includes(property))
      throw new ReferenceCycle([
        ...seen.slice(seen.indexOf(property)),
        property,
      ])
    const found = this.#set.find(property)
    if (!found) throw new Error(missingMessage(property, seen))
    return this.#final(found, [...seen, property])
  }

  #final({ type, value }: Found, seen: readonly string[]): string {
    const picked = isLightDark(value) ? value[this.#scheme] : value
    // Checked when the tokens or the theme were made: it is a value of the type
    const css = cssValue(type, picked)!
    return replaceReferences(css, (name) => this.value(name, seen))
  }
}

/** References that come back where they started: the chain names each, the first again at the end. */
export class ReferenceCycle extends Error {
  constructor(readonly chain: readonly string[]) {
    const shown = chain.map((p) => `--${p}`).join(' → ')
    super(
      `glyph: --${chain[0]} points back to itself (${shown}); one of them needs a value`,
    )
  }
}

function missingMessage(property: string, seen: readonly string[]): string {
  const by = seen.length > 0 ? `--${seen.at(-1)} points to ` : ''
  return `glyph: ${by}--${property}, which these tokens don't define; if another token object does (a palette), name it: defineTokens({ … }, { refersTo: [palette] })`
}
