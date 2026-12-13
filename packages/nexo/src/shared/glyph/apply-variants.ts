import type { Recipe } from './recipe-types'

/**
 * What `applyVariants` changes: a `classList` it can read and write, as an
 * element's. `recipe.apply` needs no reading: `HasClassList`.
 */
export interface HasReadableClassList {
  readonly classList: Iterable<string> & {
    add(...tokens: string[]): void
    remove(...tokens: string[]): void
  }
}

/**
 * The values recipe `R`'s `apply` takes, by group: what `applyVariants`
 * checks against. Anything but a recipe's type gives `never`.
 */
export type VariantChoice<R> = R extends {
  readonly apply: (el: never, choice: infer C) => void
}
  ? C
  : never

/** Text that can stand in a class name: something, and no spaces. */
const CLASS_PART = /^\S+$/

/**
 * A recipe's variant classes swapped on an element, without the recipe:
 * for each group given, every `<name>--<group>-…` class goes and the
 * value's class comes; a group given `undefined` only loses its classes.
 * The recipe's type (`import type`) checks the groups and values, so a
 * panel's script carries none of glyph. It knows no defaults and no
 * values at run time: `recipe.apply` does, where the recipe is at hand.
 * Every value is checked before a class changes.
 *
 *   import type { card } from './card.recipe'
 *   applyVariants<typeof card>(el, 'card', { state: 'leaving' })
 */
export function applyVariants<
  R = Recipe<Record<string, Record<string, unknown>>, {}>,
>(el: HasReadableClassList, name: string, choice: VariantChoice<R>): void {
  // every name and value checked first: a mistake leaves the element as it was
  if (!CLASS_PART.test(name))
    throw new Error(
      `glyph: applyVariants: ${JSON.stringify(name)} is not a recipe's name; give the name its recipe() was given`,
    )
  const chosen = Object.entries(choice as Record<string, unknown>)
  for (const [group, value] of chosen) {
    if (!CLASS_PART.test(group))
      throw new Error(
        `glyph: applyVariants: ${JSON.stringify(group)} is not a variant group; give a group of the recipe, as its recipe() names it`,
      )
    const text = typeof value === 'number' ? String(value) : value
    if (
      text === undefined ||
      (typeof text === 'string' && CLASS_PART.test(text))
    )
      continue
    throw new Error(
      `glyph: applyVariants: the value of "${group}" is not a variant value; give its name as text (or a number), or undefined to remove the group's class`,
    )
  }
  // each group's classes out, the value's class in
  for (const [group, value] of chosen) {
    const prefix = `${name}--${group}-`
    const old = [...el.classList].filter((c) => c.startsWith(prefix))
    el.classList.remove(...old)
    if (value !== undefined) el.classList.add(`${prefix}${value}`)
  }
}
