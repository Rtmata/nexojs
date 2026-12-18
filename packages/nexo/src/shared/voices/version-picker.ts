import { matchTag } from '../lang/tag'

/**
 * One value per language, any of them possibly missing:
 * `{ en: 'Fighter' }`. `null`, `undefined` and `''` count as missing, as
 * they come from a database or a CMS field nobody filled in.
 */
export type Versions<T, K extends string = string> = Readonly<
  Partial<Record<K, T | null | undefined>>
>

/** The chosen version, the language it's in, and whether that's a fallback. */
export interface Picked<T> {
  value: T
  /** The key it came from, as written in the versions (`'es-MX'`, `'en'`…). */
  lang: string
  /** True when `value` is not in the language that was asked for. */
  fallback: boolean
}

/**
 * Chooses the version of a text for a language: the one asked for (or its
 * closest: `'es'` ↔ `'es-MX'`, never across scripts), else the first
 * available in `languages` order, else `null`. Tags ignore case (BCP 47).
 * Only keys of the declared languages count, so a whole database row
 * (`{ id: 5, en: …, es: … }`) never answers with its `5`, though `'id'`
 * is a language tag (Indonesian).
 *
 *   new VersionPicker(['en', 'es']).pick({ en: 'Fighter' }, 'es')
 *   // { value: 'Fighter', lang: 'en', fallback: true }
 */
export class VersionPicker {
  readonly #languages: readonly string[]

  constructor(languages: readonly string[]) {
    this.#languages = languages
  }

  /** `lang` missing: the default, the first of `languages`. */
  pick<T, K extends string>(
    versions: Versions<T, K> | null | undefined,
    lang?: string | null,
  ): Picked<T> | null {
    if (versions === null || versions === undefined) return null
    const values = versions as Record<string, T>
    // The keys of declared languages ('es-MX' counts for 'es') that hold a value.
    const keys = Object.keys(values).filter(
      (key) =>
        matchTag(this.#languages, key) !== undefined && filled(values[key]),
    )
    const own = matchTag(keys, lang ?? this.#languages[0]!)
    if (own !== undefined)
      return { value: values[own]!, lang: own, fallback: false }
    for (const language of this.#languages) {
      const key = matchTag(keys, language)
      if (key !== undefined)
        return { value: values[key]!, lang: key, fallback: true }
    }
    return null
  }
}

function filled(value: unknown): boolean {
  return value !== undefined && value !== null && value !== ''
}
