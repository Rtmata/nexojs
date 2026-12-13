import { sheet } from './sheet'
import { ruleLines } from './style-block'
import { checkCodeValue } from './theme-values'
import {
  THEME_NAME,
  ThemeDraft,
  themeSelector,
  type Theme,
  type ThemeChanges,
} from './theme'
import { DEFINITION, type Defined, type TokenSet } from './token-set'

/** `defineAccent`'s options, beside the groups it changes. */
export type AccentOptions<D> = {
  /** Themes of the same tokens it may sit in; its tokens are worked out again inside each. */
  readonly within?: readonly Theme<D>[]
} & ThemeChanges<D>

/**
 * A partial theme, on any element with `data-theme="<name>"`: it writes
 * only the tokens it changes, and every token that points to one of them,
 * at any depth, again with its reference — a custom property is computed
 * where it is declared, so a token that reads `var(--color-primary)` on
 * `:root` would keep the old colour unless declared again here. Which
 * tokens point to a changed one is read from the tokens' own values, and,
 * for each theme in `within`, from that theme's values in an `@scope` of
 * it: inside it, a token the theme set to its own colour keeps it, and
 * when themes nest the nearest one listed decides. A theme not listed
 * counts as the tokens' own values. It sets no `color-scheme`, `color` or
 * `background-color`, so it nests anywhere and keeps the room around it:
 * inside a dark theme, the dark surface and text. Its pairs are measured
 * against the tokens' own values and each theme in `within`. A wrong
 * value or a pair that falls short throws, naming each.
 *
 *   const red = defineAccent(tokens, 'red', { within: [night], color: { primary: '#b91c1c' } })
 *   static styles = [tokens, night, red]
 *   <section data-theme="night"><div data-theme="red">…</div></section>
 */
/* @__NO_SIDE_EFFECTS__ */
export function defineAccent<D>(
  tokens: Defined<D>,
  name: string,
  options: AccentOptions<NoInfer<D>>,
): Theme<D> {
  const { within = [], ...changes } = options
  const set = tokens[DEFINITION]
  const parts = { name, colorScheme: undefined, checks: [], changes }
  const draftOver = (base: TokenSet<D>) =>
    new ThemeDraft<D>({ tokens: set, base }, parts, checkCodeValue)

  // Each theme in within checked as one, then the changes over its values
  const themes = within.map((theme, i) => {
    if (typeof theme?.[THEME_NAME] !== 'string')
      throw new Error(
        `glyph: accent ${JSON.stringify(name)}: within[${i}] is not a theme; list what defineTheme or defineAccent returns`,
      )
    if (theme[DEFINITION].origin !== set.origin)
      throw new Error(
        `glyph: accent ${JSON.stringify(name)}: within[${i}] is a theme of other tokens; list themes made from the same tokens object`,
      )
    return { name: theme[THEME_NAME], draft: draftOver(theme[DEFINITION]) }
  })
  // A wrong value is the same in every theme: said once, before the themes' pairs
  const draft = draftOver(set)
  const problems = draft.messages()
  if (problems.length === 0)
    for (const theme of themes)
      for (const line of theme.draft.messages())
        problems.push(`within ${JSON.stringify(theme.name)}: ${line}`)
  if (problems.length > 0)
    throw new Error(
      `glyph: accent ${JSON.stringify(name)}: ${problems.join('; ')}`,
    )

  // The plain rule over the tokens' own values, then one scoped to each
  // theme: the same tokens and that theme's dependents, with its values, so
  // inside it the scoped rule wins on every token the plain one writes
  const changed = Object.entries(changes).flatMap(([group, values]) =>
    Object.keys(values ?? {}).map((token) => `${group}-${token}`),
  )
  const merged = draft.merged()
  const plain = withDependents(merged, changed)
  const rules = [
    ...ruleLines(themeSelector(name), merged.declarations(plain)),
    ...themes.flatMap((theme) => {
      const there = theme.draft.merged()
      const written = new Set([...plain, ...withDependents(there, changed)])
      return ruleLines(
        `@scope (${themeSelector(theme.name)})`,
        ruleLines(themeSelector(name), there.declarations(written)),
      )
    }),
  ]
  const own = sheet(`glyph.themes(${name})`, 'glyph.themes', rules.join('\n'))
  return Object.freeze({ ...own, [DEFINITION]: merged, [THEME_NAME]: name })
}

/** `changed` and every property that points to one of them, in either scheme, at any depth. */
function withDependents(
  set: TokenSet,
  changed: readonly string[],
): Set<string> {
  const written = new Set(changed)
  const pointsToWritten = (property: string) =>
    [
      ...set.referencesOf(property, 'light'),
      ...set.referencesOf(property, 'dark'),
    ].some((name) => written.has(name))
  let grew = true
  while (grew) {
    const more = set
      .properties()
      .filter((p) => !written.has(p) && pointsToWritten(p))
    for (const property of more) written.add(property)
    grew = more.length > 0
  }
  return written
}
