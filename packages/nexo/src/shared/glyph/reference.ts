/** A token's name as it may follow `--`: the one rule every glyph name keeps. */
export const NAME = String.raw`[A-Za-z0-9_-]+`

/** `var(--name)` as a pattern's source, for readers that put it among others. */
export const REFERENCE_SOURCE = String.raw`var\(--(${NAME})\)`

/**
 * A quoted string or a comment, matched whole so a `var(--…)` inside it is
 * passed over: CSS reads none there. Then a reference, its name captured.
 */
const TEXT_OR_REFERENCE = String.raw`"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|/\*[\s\S]*?\*/|${REFERENCE_SOURCE}`

/** Every `var(--name)` in a value, none inside quotes or a comment: `0 1px var(--color-text)`. */
export function referencesIn(text: string): string[] {
  return [...text.matchAll(new RegExp(TEXT_OR_REFERENCE, 'g'))].flatMap((m) =>
    m[1] === undefined ? [] : [m[1]],
  )
}

/** A value with each `var(--name)` outside quotes and comments replaced. */
export function replaceReferences(
  text: string,
  by: (name: string) => string,
): string {
  return text.replace(
    new RegExp(TEXT_OR_REFERENCE, 'g'),
    (whole, name: string | undefined) =>
      name === undefined ? whole : by(name),
  )
}

/** The name when `text` is one whole reference, no fallback: `var(--blue-500)` → `blue-500`. */
export function referenceName(text: string): string | undefined {
  return new RegExp(`^${REFERENCE_SOURCE}$`).exec(text.trim())?.[1]
}
