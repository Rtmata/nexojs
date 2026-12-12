import type { Sheet } from './sheet'
import type { CssValue, StyleObject } from './style-block'

/** A recipe's vars and their default values: `{ bg: tokens.color.surface }`. */
export type Vars = Readonly<Record<string, CssValue>>

/** Each var as the `var()` that reads it, for `base` and `parts`: `v.bg` is `'var(--button-bg)'`. */
export type VarReads<V> = {
  readonly [K in keyof V & string]: `var(--${string})`
}

type Nested = `&${string}` | `@${string}`

/**
 * What a variant (or a `when`'s `set`) may write: vars of the recipe, and
 * nested rules of the same. Anything else is a TS error that says so.
 */
export type VarSet<S, V> = {
  readonly [K in keyof S]: K extends keyof V
    ? CssValue
    : K extends Nested
      ? VarSet<S[K], V>
      : `glyph: "${K & string}" is not a var of this recipe; its vars are ${keyof V & string}`
}

/** Every group's values, each a `VarSet` checked against the vars. */
export type CheckedVariants<G, V> = {
  readonly [Group in keyof G]: {
    readonly [Value in keyof G[Group]]: VarSet<G[Group][Value], V>
  }
}

/**
 * A group's values as a call may name them: as written, and a numeric
 * key (`2: {…}`) also as its text (`'2'`), since an object's keys are text.
 */
type ValueOf<Values> =
  (keyof Values & (string | number)) | `${keyof Values & number}`

/** A value per group, any of them left out: what `defaultVariants`, `when` and a call take. */
export type Choice<G> = {
  readonly [Group in keyof G]?: ValueOf<G[Group]>
}

/** What a `when`'s `set` may write: vars of the recipe, and nested rules of the same. */
export type WhenSet<V> = { readonly [K in keyof V]?: CssValue } & {
  readonly [K in Nested]?: WhenSet<V>
}

/** A compound variant: the groups' values it applies to, and the vars it sets. */
export type When<G, V> = Choice<G> & { readonly set: WhenSet<V> }

/**
 * A style as written, with each property name checked: CSS's own name in
 * kebab-case. `alignItems` is a TS error that says to write `align-items`;
 * nested rules (`&…`, `@…`) are checked inside, their selectors as written.
 */
export type CheckedStyle<S> = {
  readonly [K in keyof S]: K extends Nested
    ? CheckedStyle<S[K]>
    : string extends K
      ? StyleObject[string]
      : K extends Lowercase<K & string>
        ? CssValue
        : `glyph: "${K & string}" is not a CSS property; write CSS's own name in kebab-case, such as "font-size"`
}

/** Each part's style, checked as the base's. */
export type CheckedParts<P> = {
  readonly [K in keyof P]: CheckedStyle<P[K]>
}

/** `recipe`'s second argument. */
export interface RecipeConfig<V extends Vars, G, P, B = StyleObject> {
  /** The recipe's own custom properties and their defaults: `--<recipe>-<var>`; none when left out. */
  readonly vars?: V
  /** The root's style; `v.bg` reads the var `bg`. */
  readonly base: (vars: VarReads<V>) => B
  /** Groups of values; each value changes vars only. */
  readonly variants?: G
  readonly defaultVariants?: NoInfer<Choice<G>>
  /** "When ghost and small, set pad". */
  readonly when?: NoInfer<readonly When<G, V>[]>
  /** Inner parts, reading the root's vars through inheritance. */
  readonly parts?: {
    readonly [K in keyof P]: (vars: VarReads<V>) => P[K]
  }
}

/** What a call gives: the class string, or with parts, one per part and `root`. */
export type RecipeClasses<P> = [keyof P] extends [never]
  ? string
  : { readonly root: string } & { readonly [K in keyof P]: string }

/**
 * A recipe: called with a value per group, it gives the classes; it
 * is also the sheet a `styles` list names.
 */
export type Recipe<G, P> = ((choice?: Choice<G>) => RecipeClasses<P>) & Sheet
