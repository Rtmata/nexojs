import { noteCall } from './recipe-calls'
import {
  RECIPE,
  type CheckedInside,
  type CheckedParts,
  type CheckedStyle,
  type CheckedVariants,
  type HasClassList,
  type Recipe,
  type RecipeConfig,
  type RecipeOwn,
  type Vars,
  type VarReads,
} from './recipe-types'
import { sheet } from './sheet'
import {
  blockLines,
  propertyName,
  ruleLines,
  topLevelParts,
  valueText,
  type StyleObject,
} from './style-block'
import { CSS_NAME } from './token-group'

/**
 * A component's look: vars with defaults, a base that reads them,
 * variants that only change vars, compound variants and parts. Calling it
 * gives readable classes, every variant as group + value; it is also
 * the sheet a `styles` list names, in `glyph.recipes`, in sublayers
 * `base, parts, variants, inside`, each above the one before whatever
 * the selectors weigh: a part wins over the base, a variant over both,
 * and `inside` (another recipe's vars, set where it sits in this one)
 * over that recipe's variants.
 *
 *   const button = recipe('button', {
 *     vars: { bg: tokens.color.surface, pad: tokens.space.s },
 *     base: (v) => ({ background: v.bg, padding: v.pad, '&:hover': { filter: 'brightness(1.1)' } }),
 *     variants: { intent: { primary: { bg: tokens.color.primary }, ghost: { bg: 'transparent' } } },
 *     defaultVariants: { intent: 'primary' },
 *   })
 *   button()                     // 'button button--intent-primary'
 *   static styles = [tokens, button]
 */
/* @__NO_SIDE_EFFECTS__ */
export function recipe<
  const V extends Vars = {},
  const G extends CheckedVariants<G, V> = {},
  const P extends CheckedParts<P> = {},
  const B extends CheckedStyle<B> = {},
  const I extends CheckedInside<I> = readonly [],
>(name: string, config: RecipeConfig<V, G, P, B, I>): Recipe<G, P, V> {
  const definition = new RecipeDefinition(
    name,
    config as unknown as UncheckedConfig,
  )
  return callable(definition) as unknown as Recipe<G, P, V>
}

/**
 * The function a recipe is: called, it gives classes; it also carries its
 * sheet's `name` and `css`, `apply`, and its own name and vars for
 * another recipe's `inside`.
 */
function callable(definition: RecipeDefinition): object {
  const own = definition.sheet()
  const call = (choice: AskedValues = {}) => {
    noteCall(own.name)
    return definition.classes(choice)
  }
  const apply = (el: HasClassList, choice: AskedValues) => {
    noteCall(own.name)
    definition.apply(el, choice)
  }
  Object.defineProperties(call, {
    name: { value: own.name, enumerable: true },
    css: { value: own.css, enumerable: true },
    apply: { value: apply, enumerable: true },
    [RECIPE]: { value: definition.own(), enumerable: true },
  })
  return Object.freeze(call)
}

/** A call's or `apply`'s values by group, past the types that check them; a group left `undefined` takes its default. */
type AskedValues = Readonly<Record<string, string | undefined>>

/** The config as glyph reads it, past the types that check it. */
interface UncheckedConfig {
  readonly vars?: Vars
  readonly base: (vars: VarReads<Vars>) => StyleObject
  readonly variants?: Readonly<
    Record<string, Readonly<Record<string, StyleObject>>>
  >
  readonly defaultVariants?: Readonly<Record<string, string>>
  readonly when?: readonly (Readonly<Record<string, string>> & {
    readonly set: StyleObject
  })[]
  readonly parts?: Readonly<
    Record<string, (vars: VarReads<Vars>) => StyleObject>
  >
  readonly inside?: readonly {
    readonly recipe: unknown
    readonly vars: Readonly<Record<string, unknown>>
  }[]
}

/** One recipe, checked once: its CSS and the classes for each call. */
class RecipeDefinition {
  readonly #name: string
  readonly #config: UncheckedConfig
  readonly #variants: Readonly<
    Record<string, Readonly<Record<string, StyleObject>>>
  >
  readonly #defaults: Readonly<Record<string, string>>
  readonly #vars: Vars

  constructor(name: string, config: UncheckedConfig) {
    this.#name = name
    this.#config = config
    this.#vars = config.vars ?? {}
    this.#variants = config.variants ?? {}
    this.#defaults = config.defaultVariants ?? {}
    this.#checkNames()
  }

  /**
   * Every recipe writes the same order line, so the first one the page
   * meets fixes it for all: they share the sublayers, as they share
   * `glyph.recipes`. A sublayer with nothing in it is left out.
   */
  sheet() {
    const layered = (sublayer: string, lines: string[]) =>
      lines.length > 0 ? ruleLines(`@layer ${sublayer}`, lines) : []
    const layers = [
      '@layer base, parts, variants, inside;',
      ...ruleLines('@layer base', this.#rootLines()),
      ...layered('parts', this.#partLines()),
      ...layered('variants', this.#variantLines()),
      ...layered('inside', this.#insideLines()),
    ]
    const name = `glyph.recipes(${this.#name})`
    return sheet(name, 'glyph.recipes', layers.join('\n'))
  }

  /** Its own name and vars: what another recipe's `inside` reads. */
  own(): RecipeOwn<Vars> {
    return Object.freeze({ name: this.#name, vars: this.#vars })
  }

  /**
   * On `el`, each named group's class swapped for its value, chosen as a
   * call chooses it; every other class stays. All is checked before a class
   * changes, so a mistake leaves the element as it was.
   */
  apply(el: HasClassList, choice: AskedValues): void {
    const chosen = Object.keys(choice).map(
      (group) =>
        [group, this.#chosenValue(this.#ensureGroup(group), choice)] as const,
    )
    for (const [group, value] of chosen) {
      const values = Object.keys(this.#variants[group]!)
      el.classList.remove(...values.map((v) => this.#variantClass(group, v)))
      if (value !== undefined)
        el.classList.add(this.#variantClass(group, value))
    }
  }

  /** The root's classes, every group with its value; with parts, one class each too. */
  classes(choice: AskedValues): string | Record<string, string> {
    for (const group of Object.keys(choice)) this.#ensureGroup(group)
    const root = [this.#name, ...this.#chosenClasses(choice)].join(' ')
    const parts = Object.keys(this.#config.parts ?? {})
    if (parts.length === 0) return root
    const partClasses = parts.map((p) => [p, `${this.#name}__${p}`])
    // written into text (`${table()}`), it is the root's classes, not [object Object]
    const toString = { value: () => root }
    const classes = { root, ...Object.fromEntries(partClasses) }
    return Object.freeze(Object.defineProperty(classes, 'toString', toString))
  }

  /** Each group's class, for the value `chosenValue` gives. */
  #chosenClasses(choice: AskedValues): string[] {
    return Object.keys(this.#variants).flatMap((group) => {
      const value = this.#chosenValue(group, choice)
      return value === undefined ? [] : [this.#variantClass(group, value)]
    })
  }

  /** A group's value: the one asked for, else its default, else none. */
  #chosenValue(group: string, choice: AskedValues): string | undefined {
    const value = choice[group] ?? this.#defaults[group]
    return value === undefined ? undefined : this.#ensureValue(group, value)
  }

  /** The root's rule: the vars with their defaults, then the base. */
  #rootLines(): string[] {
    const defaults = this.#defaultLines()
    const base = this.#styleLines(this.#config.base(this.#reads()), 'base')
    return ruleLines(`.${this.#name}`, [...defaults, ...base])
  }

  /** Each part's rule, reading the root's vars by inheritance. */
  #partLines(): string[] {
    const reads = this.#reads()
    return Object.entries(this.#config.parts ?? {}).flatMap(([part, style]) =>
      ruleLines(
        `.${this.#name}__${part}`,
        this.#styleLines(style(reads), `parts.${part}`),
      ),
    )
  }

  /**
   * Each `inside` entry: the inner recipe's vars, set on it where it sits
   * inside this one. In an `@scope` of this recipe, so where two outer
   * recipes set the same var, the nearer one wins, whatever their order.
   */
  #insideLines(): string[] {
    return (this.#config.inside ?? []).flatMap(({ recipe, vars }, i) => {
      const where = `recipe "${this.#name}" inside[${i}]`
      const inner = (recipe as { [RECIPE]?: RecipeOwn<Vars> } | null)?.[RECIPE]
      if (!inner)
        throw new Error(
          `glyph: ${where}.recipe is not a recipe; pass what recipe() returns`,
        )
      const names = Object.keys(inner.vars)
      const lines = Object.entries(vars).map(([v, value]) => {
        if (!names.includes(v))
          throw new Error(
            `glyph: ${where}: "${v}" is not a var of recipe "${inner.name}"; its vars are ${names.join(', ') || 'none'}`,
          )
        const text = valueText(value, `${where}.vars.${v}`)
        return `--${inner.name}-${v}: ${text};`
      })
      return ruleLines(
        `@scope (.${this.#name})`,
        ruleLines(`.${inner.name}`, lines),
      )
    })
  }

  /** Each var as the `var()` that reads it: what `base` and parts get. */
  #reads(): VarReads<Vars> {
    const vars = Object.keys(this.#vars)
    const reads = vars.map((v) => [v, `var(${this.#varProperty(v)})`])
    return Object.fromEntries(reads) as VarReads<Vars>
  }

  /** Each var's custom property with its default. */
  #defaultLines(): string[] {
    const where = `recipe "${this.#name}" vars`
    return Object.entries(this.#vars).map(
      ([v, value]) =>
        `${this.#varProperty(v)}: ${valueText(value, `${where}.${v}`)};`,
    )
  }

  /** A style's lines, its properties as CSS writes them; `at` names it in errors. */
  #styleLines(style: StyleObject, at: string): string[] {
    const where = `recipe "${this.#name}" ${at}`
    return blockLines(style, propertyName(where), where)
  }

  /** Each variant, then each `when` after them: a compound is more specific and comes later. */
  #variantLines(): string[] {
    const single = Object.entries(this.#variants).flatMap(([group, values]) =>
      Object.entries(values).flatMap(([value, set]) =>
        this.#valueLines(group, value, set),
      ),
    )
    const compound = (this.#config.when ?? []).flatMap(
      ({ set, ...choice }, i) =>
        ruleLines(
          this.#whenSelector(choice, i),
          this.#varLines(set, `when[${i}]`),
        ),
    )
    return [...single, ...compound]
  }

  /** One variant value's rule; a value that keeps every default writes none: its class still says it applies. */
  #valueLines(group: string, value: string, set: StyleObject): string[] {
    const lines = this.#varLines(set, `variants.${group}.${value}`)
    if (lines.length === 0) return []
    return ruleLines(`.${this.#variantClass(group, value)}`, lines)
  }

  #whenSelector(choice: Record<string, string>, i: number): string {
    const classes = Object.entries(choice).map(
      ([group, value]) =>
        `.${this.#variantClass(group, this.#ensureValue(this.#ensureGroup(group), value))}`,
    )
    if (classes.length === 0)
      throw new Error(
        `glyph: recipe "${this.#name}" when[${i}]: name the groups' values it applies to`,
      )
    return classes.join('')
  }

  /** A variant writes vars only, by their custom property. */
  #varLines(set: StyleObject, at: string): string[] {
    const where = `recipe "${this.#name}" ${at}`
    const propertyOf = (key: string) => {
      if (Object.hasOwn(this.#vars, key)) return this.#varProperty(key)
      throw new Error(
        `glyph: ${where}: "${key}" is not a var of this recipe; a variant changes vars only`,
      )
    }
    return blockLines(set, propertyOf, where, (key) =>
      variantSelector(key, where),
    )
  }

  #varProperty(v: string): string {
    return `--${this.#name}-${v}`
  }

  #variantClass(group: string, value: string): string {
    return `${this.#name}--${group}-${value}`
  }

  #ensureGroup(group: string): string {
    if (Object.hasOwn(this.#variants, group)) return group
    throw new Error(
      `glyph: recipe "${this.#name}": no variant group "${group}"; its groups are ${Object.keys(this.#variants).join(', ') || 'none'}`,
    )
  }

  #ensureValue(group: string, value: string): string {
    if (Object.hasOwn(this.#variants[group]!, value)) return value
    throw new Error(
      `glyph: recipe "${this.#name}": ${group} has no value "${value}"; it has ${Object.keys(this.#variants[group]!).join(', ')}`,
    )
  }

  /**
   * Every name goes into a class or a custom property; `root` and `set` are
   * taken by the call's result and by `when`; two group-value pairs that
   * spell one class (`a-b` + `c`, `a` + `b-c`) would be one rule.
   */
  #checkNames(): void {
    this.#checkCharacters()
    this.#checkReserved()
    for (const [group, value] of Object.entries(this.#defaults))
      this.#ensureValue(this.#ensureGroup(group), value)
    this.#checkCollisions()
  }

  #checkCharacters(): void {
    const bad = this.#allNames().find((n) => !CSS_NAME.test(n))
    if (bad !== undefined)
      throw this.#mistake(
        `"${bad}" can't be part of a class or custom property name; use letters, digits, - and _`,
      )
    // every class starts with the name: `.3d` is no selector CSS reads, and the browser drops the rule
    if (!STARTS_IDENTIFIER.test(this.#name))
      throw this.#mistake(
        `a class can't start with a digit, or with - and a digit; start the name with a letter, such as "x${this.#name}"`,
      )
  }

  /** Every name that goes into a class or a custom property. */
  #allNames(): string[] {
    const vars = this.#vars
    const { parts = {} } = this.#config
    const groups = Object.entries(this.#variants).flatMap(([g, values]) => [
      g,
      ...Object.keys(values),
    ])
    return [this.#name, ...Object.keys(vars), ...Object.keys(parts), ...groups]
  }

  #checkReserved(): void {
    if (Object.hasOwn(this.#config.parts ?? {}, 'root'))
      throw this.#mistake(
        "a part can't be called root, the call's result keeps it for the root's classes",
      )
    if (Object.hasOwn(this.#config.parts ?? {}, 'toString'))
      throw this.#mistake(
        "a part can't be called toString, the call's result keeps it for writing the root's classes into text",
      )
    if (Object.hasOwn(this.#variants, 'set'))
      throw this.#mistake(
        "a variant group can't be called set, when keeps it for the vars it sets",
      )
  }

  #checkCollisions(): void {
    const seen = new Map<string, string>()
    for (const [cls, label] of this.#variantClasses()) {
      const before = seen.get(cls)
      if (before)
        throw this.#mistake(
          `${before} and ${label} both make the class ${cls}; rename one`,
        )
      seen.set(cls, label)
    }
    // applyVariants removes `<name>--<group>-*`, which would also match a group named `<group>-…`
    const groups = Object.keys(this.#variants)
    for (const group of groups) {
      const longer = groups.find((other) => other.startsWith(`${group}-`))
      if (longer)
        throw this.#mistake(
          `the group ${longer} starts with ${group} and a dash, so changing ${group} (applyVariants) would also take ${longer}'s classes; rename one`,
        )
    }
  }

  /** Each group-value pair's class, with the pair as written: `size.small`. */
  #variantClasses(): [string, string][] {
    return Object.entries(this.#variants).flatMap(([group, values]) =>
      Object.keys(values).map((value): [string, string] => [
        this.#variantClass(group, value),
        `${group}.${value}`,
      ]),
    )
  }

  #mistake(text: string): Error {
    return new Error(`glyph: recipe "${this.#name}": ${text}`)
  }
}

/**
 * A variant's nested key as the selector written, weighing nothing past
 * the variant's own class: `&:hover` is written `&:where(:hover)`, so
 * every variant weighs one class (a `when`, its classes) and the group
 * declared later wins. At-rules stay as they are. Only conditions on the
 * root itself nest: a variant sets vars, and what is inside (a child, a
 * pseudo-element, which `:where()` can't hold) reads them by inheritance.
 */
function variantSelector(key: string, where: string): string {
  if (key.startsWith('@')) return key
  const conditions = topLevelParts(key, ',').map((part) => part.trim())
  const isOnRoot = (condition: string) => {
    const rest = condition.slice(1)
    const hasCombinator = topLevelParts(rest, COMBINATORS).length > 1
    // '::x' leaves an empty part between its colons; CSS 2's pseudo-elements take one
    const pseudos = topLevelParts(rest, ':').slice(1)
    const hasPseudoElement = pseudos.some(
      (part) => part === '' || CSS2_PSEUDO_ELEMENTS.has(part.toLowerCase()),
    )
    return (
      condition.startsWith('&') &&
      rest.length > 0 &&
      !hasCombinator &&
      !hasPseudoElement
    )
  }
  if (!conditions.every(isOnRoot))
    throw new Error(
      `glyph: ${where}: "${key}" can't nest in a variant: a variant sets vars on the root, under conditions of the root itself ("&:hover", "&:nth-child(2n)"), and what is inside reads them by inheritance`,
    )
  return `&:where(${conditions.map((c) => c.slice(1)).join(', ')})`
}

/** How a CSS identifier starts (CSS Syntax 3): `--`, or a letter or `_`, maybe after one `-`. */
const STARTS_IDENTIFIER = /^(?:--|-?[A-Za-z_])/

/** What joins a selector to another inside or beside it; the space is the descendant combinator. */
const COMBINATORS = ' >+~'

/** Pseudo-elements CSS 2 wrote with one colon, still read so. */
const CSS2_PSEUDO_ELEMENTS = new Set([
  'before',
  'after',
  'first-line',
  'first-letter',
])
