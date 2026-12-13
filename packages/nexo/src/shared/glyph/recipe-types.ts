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
 * What a variant may write: vars of the recipe, and nested rules of the
 * same. Anything else is a TS error that says so, by key (a `when`'s
 * `set` is `WhenSet`).
 */
export type VarSet<S, V> = {
  readonly [K in keyof S]: K extends keyof V
    ? CssValue
    : K extends Nested
      ? VarSet<S[K], V>
      : `glyph: "${K & string}" is not a var of this recipe; its vars are ${keyof V & string}`
}

/**
 * Every group's values, each a `VarSet` checked against the vars. A group
 * called `set` is an error: `when` keeps the name for the vars it sets.
 */
export type CheckedVariants<G, V> = {
  readonly [Group in keyof G]: Group extends 'set'
    ? "glyph: a variant group can't be called set, when keeps it for the vars it sets"
    : {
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

/**
 * What a `when`'s `set` may write: vars of the recipe, and nested rules of
 * the same. Unlike `VarSet` it is partial and has no message per key: a
 * wrong key is TS's own "does not exist" error.
 */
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

/**
 * Where a recipe keeps its own name and vars, for another recipe's
 * `inside`. A symbol, so no var or part can clash with it; still a plain
 * property, visible in a debugger.
 */
export const RECIPE = Symbol('glyph: recipe')

/** A recipe's own name and its vars with their defaults. */
export interface RecipeOwn<V> {
  readonly name: string
  readonly vars: V
}

/** What an `inside` entry's `recipe` must be: any recipe, read for its name and vars. */
interface HasVars<V> {
  readonly [RECIPE]: RecipeOwn<V>
}

/**
 * Each `inside` entry with its vars checked against its own recipe's:
 * a var it doesn't have is an error that names them.
 */
export type CheckedInside<I> = {
  readonly [K in keyof I]: I[K] extends {
    readonly recipe: HasVars<infer IV>
    readonly vars: infer S
  }
    ? {
        readonly recipe: HasVars<IV>
        readonly vars: {
          readonly [N in keyof S]: N extends keyof IV
            ? CssValue
            : `glyph: "${N & string}" is not a var of that recipe; its vars are ${keyof IV & string}`
        }
      }
    : { readonly recipe: HasVars<Vars>; readonly vars: Vars }
}

/**
 * What `apply` takes: anything with a `classList` it can write, as an
 * element has. `applyVariants` also reads it: `HasReadableClassList`.
 */
export interface HasClassList {
  readonly classList: {
    add(...tokens: string[]): void
    remove(...tokens: string[]): void
  }
}

/** `recipe`'s second argument. */
export interface RecipeConfig<
  V extends Vars,
  G,
  P,
  B = StyleObject,
  I = readonly [],
> {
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
  /** Other recipes' vars, set where they sit inside this one: `[{ recipe: box, vars: { fill: '#f4f4f4' } }]`. */
  readonly inside?: I
}

/** What a call gives: the class string, or with parts, one per part and `root`. */
export type RecipeClasses<P> = [keyof P] extends [never]
  ? string
  : { readonly root: string } & { readonly [K in keyof P]: string }

/**
 * A recipe: called with a value per group, it gives the classes; it
 * is also the sheet a `styles` list names. `apply` changes the classes of
 * an element already on the page, the named groups only.
 */
export type Recipe<G, P, V = Vars> = ((
  choice?: Choice<G>,
) => RecipeClasses<P>) &
  Sheet & {
    readonly apply: (el: HasClassList, choice: Choice<G>) => void
    readonly [RECIPE]: RecipeOwn<V>
  }
