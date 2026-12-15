/** Grammatical gender, for languages whose ordinals agree with the noun. */
export type Gender = 'masculine' | 'feminine'

/**
 * What `Intl` has no words for, in one language. Numbers arrive already
 * written (`'1,000,000'`, `'XX'`), so each language only adds its words.
 */
export interface Words {
  /**
   * The digits its words go with (`'latn'` for English: '20th', never
   * '٢٠th'); without it, the page's own.
   */
  readonly numbering?: string
  ordinal(written: string, value: number, gender: Gender): string
  decade(start: number, short: boolean): string
  /** `write` gives the number as roman or ordinal, only when the language asks. */
  century(century: number, write: CenturyNumbers): string
}

export interface CenturyNumbers {
  roman(): string
  ordinal(): string
}

/** English suffixes follow English rules, whatever the page's language. */
const ENGLISH_ORDINALS = new Intl.PluralRules('en', { type: 'ordinal' })
const SUFFIXES: Record<string, string> = { one: 'st', two: 'nd', few: 'rd' }

const ENGLISH: Words = {
  numbering: 'latn',
  ordinal: (written, value) =>
    written + (SUFFIXES[ENGLISH_ORDINALS.select(value)] ?? 'th'),
  decade: (y, short) => (short ? `the ${shortDecade(y, "'")}s` : `${y}s`),
  century: (_century, write) => `${write.ordinal()} century`,
}

const WORDS: Record<string, Words> = {
  en: ENGLISH,
  es: {
    ordinal: (written, _value, gender) =>
      `${written}.${gender === 'feminine' ? 'ª' : 'º'}`,
    decade: (y, short) =>
      short ? `los ${shortDecade(y, '')}` : `década de ${y}`,
    century: (_century, write) => `siglo ${write.roman()}`,
  },
  fr: {
    ordinal: (written, value, gender) =>
      value === 1 ? (gender === 'feminine' ? '1re' : '1er') : `${written}e`,
    decade: (y, short) => `années ${short ? shortDecade(y, '') : y}`,
    century: (century, write) =>
      `${write.roman()}${century === 1 ? 'er' : 'e'} siècle`,
  },
  it: {
    ordinal: (written, _value, gender) =>
      `${written}${gender === 'feminine' ? 'ª' : 'º'}`,
    decade: (y, short) => `anni ${short ? shortDecade(y, '') : y}`,
    century: (_century, write) => `${write.roman()} secolo`,
  },
  pt: {
    ordinal: (written, _value, gender) =>
      `${written}${gender === 'feminine' ? 'ª' : 'º'}`,
    decade: (y, short) => `anos ${short ? shortDecade(y, '') : y}`,
    century: (_century, write) => `século ${write.roman()}`,
  },
  de: {
    ordinal: (written) => `${written}.`,
    decade: (y, short) => `${short ? shortDecade(y, '') : y}er`,
    century: (century) => `${century}. Jahrhundert`,
  },
}

/** The words of a language (its base: 'es-MX' → 'es'); English when there are none. */
export function wordsFor(base: string): Words {
  return Object.hasOwn(WORDS, base) ? WORDS[base]! : ENGLISH
}

/** `1980` → `80`; 1910–1999 only: "'00" would read as the 2000s. */
function shortDecade(start: number, mark: string): string {
  return start >= 1910 && start < 2000
    ? mark + String(start).slice(2)
    : String(start)
}
