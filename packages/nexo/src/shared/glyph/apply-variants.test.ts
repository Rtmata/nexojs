import { describe, expect, test } from 'bun:test'
import { applyVariants } from './apply-variants'
import { recipe } from './recipe'

const card = recipe('card', {
  base: () => ({}),
  variants: {
    state: { idle: {}, leaving: {} },
    size: { s: {}, l: {} },
    span: { 2: {}, 12: {} },
  },
  defaultVariants: { size: 's' },
})

/** An element's classes as a Set, behind the classList shape. */
function element(...names: string[]) {
  const classes = new Set(names)
  const classList = {
    add: (...added: string[]) => added.forEach((n) => classes.add(n)),
    remove: (...gone: string[]) => gone.forEach((n) => classes.delete(n)),
    [Symbol.iterator]: () => classes.values(),
  }
  return { el: { classList }, classes: () => [...classes].sort() }
}

describe('applyVariants: a variant group swapped without the recipe', () => {
  test("removes each given group's classes and adds the value's; every other class stays", () => {
    const { el, classes } = element(
      'card',
      'card--state-idle',
      'card--size-l',
      'mine',
    )
    applyVariants<typeof card>(el, 'card', { state: 'leaving', span: 12 })
    expect(classes()).toEqual([
      'card',
      'card--size-l',
      'card--span-12',
      'card--state-leaving',
      'mine',
    ])
  })

  test('a group given undefined only loses its classes: no default is known', () => {
    const { el, classes } = element('card', 'card--size-l')
    applyVariants<typeof card>(el, 'card', { size: undefined })
    expect(classes()).toEqual(['card'])
  })

  test('a value that is not text or a number throws before any class changes', () => {
    const { el, classes } = element('card', 'card--state-idle', 'card--size-l')
    const choice = { size: 's', state: { leaving: true } }
    expect(() =>
      applyVariants(el, 'card', choice as unknown as { size: 's' }),
    ).toThrow(
      'glyph: applyVariants: the value of "state" is not a variant value; give its name as text (or a number), or undefined to remove the group\'s class',
    )
    expect(classes()).toEqual(['card', 'card--size-l', 'card--state-idle'])
  })

  test('a group that is no class part throws before any class changes', () => {
    const { el, classes } = element('card', 'card--state-idle')
    const choice = { state: 'leaving', 'bad group': 'x' }
    expect(() =>
      applyVariants(el, 'card', choice as unknown as { state: 'leaving' }),
    ).toThrow(
      'glyph: applyVariants: "bad group" is not a variant group; give a group of the recipe, as its recipe() names it',
    )
    expect(classes()).toEqual(['card', 'card--state-idle'])
  })

  test('gives the classes recipe.apply gives for the same choice, when a value is chosen', () => {
    const choice = { state: 'leaving', size: 'l', span: 2 } as const
    const mine = element('card', 'card--state-idle', 'card--size-s', 'x')
    const recipes = element('card', 'card--state-idle', 'card--size-s', 'x')
    applyVariants<typeof card>(mine.el, 'card', choice)
    card.apply(recipes.el, choice)
    expect(mine.classes()).toEqual(recipes.classes())
  })

  test('the types: groups and values come from the recipe', () => {
    const { el } = element('card')
    // @ts-expect-error — card has no value huge in size
    applyVariants<typeof card>(el, 'card', { size: 'huge' })
    // @ts-expect-error — card has no group tone
    applyVariants<typeof card>(el, 'card', { tone: 'calm' })
  })
})
