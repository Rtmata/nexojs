import { describe, expect, test } from 'bun:test'
import { recipe } from './recipe'
import { noteCall, onNeededSheet } from './recipe-calls'
import { LAYER_ORDER } from './sheet'

const button = recipe('button', {
  vars: { bg: 'var(--color-surface)', pad: '0.5rem' },
  base: (v) => ({
    background: v.bg,
    padding: v.pad,
    '&:hover': { filter: 'brightness(1.1)' },
  }),
  variants: {
    intent: {
      primary: { bg: 'var(--color-primary)' },
      ghost: { bg: 'transparent' },
    },
    size: { small: { pad: '0.25rem' }, medium: {} },
  },
  defaultVariants: { intent: 'primary', size: 'medium' },
  when: [{ intent: 'ghost', size: 'small', set: { pad: '0' } }],
})

describe('recipe (D)', () => {
  test('a call gives every group with its value, defaults included', () => {
    expect(button()).toBe('button button--intent-primary button--size-medium')
    expect(button({ size: 'small', intent: 'ghost' })).toBe(
      'button button--intent-ghost button--size-small',
    )
  })

  test('the sheet: vars with defaults and the base below, variants and when above', () => {
    expect(button.name).toBe('glyph.recipes(button)')
    expect(button.css).toBe(`${LAYER_ORDER}
@layer glyph.recipes {
  @layer base, parts, variants, inside;
  @layer base {
    .button {
      --button-bg: var(--color-surface);
      --button-pad: 0.5rem;
      background: var(--button-bg);
      padding: var(--button-pad);
      &:hover {
        filter: brightness(1.1);
      }
    }
  }
  @layer variants {
    .button--intent-primary {
      --button-bg: var(--color-primary);
    }
    .button--intent-ghost {
      --button-bg: transparent;
    }
    .button--size-small {
      --button-pad: 0.25rem;
    }
    .button--intent-ghost.button--size-small {
      --button-pad: 0;
    }
  }
}
`)
  })

  test('parts: a class each, reading the root vars through inheritance, in their own sublayer above the base', () => {
    const card = recipe('card', {
      vars: { gap: '1rem' },
      base: (v) => ({ display: 'grid', gap: v.gap }),
      variants: { tone: { quiet: { gap: '0.5rem' } } },
      parts: { header: (v) => ({ 'margin-bottom': v.gap }) },
    })
    expect(card({ tone: 'quiet' })).toEqual({
      root: 'card card--tone-quiet',
      header: 'card__header',
    })
    expect(card.css).toContain(
      '  @layer parts {\n    .card__header {\n      margin-bottom: var(--card-gap);\n    }\n  }',
    )
  })

  test("inside: another recipe's vars set where it sits inside this one, in the top sublayer", () => {
    const box = recipe('box', {
      vars: { fill: 'white', edge: '1px' },
      base: (v) => ({ background: v.fill, 'border-width': v.edge }),
      variants: { tone: { dark: { fill: 'black' } } },
    })
    const sheetOf = recipe('sheet', {
      base: () => ({ display: 'grid' }),
      inside: [{ recipe: box, vars: { fill: '#f4f4f4' } }],
    })
    expect(sheetOf.css).toContain(`  @layer base, parts, variants, inside;
  @layer base {
    .sheet {
      display: grid;
    }
  }
  @layer inside {
    @scope (.sheet) {
      .box {
        --box-fill: #f4f4f4;
      }
    }
  }`)
  })

  test("inside: a var the inner recipe doesn't have, or something that isn't a recipe, is an error", () => {
    const box = recipe('box', { vars: { fill: 'white' }, base: () => ({}) })
    expect(() =>
      recipe('sheet', {
        base: () => ({}),
        // @ts-expect-error — box has no var colour
        inside: [{ recipe: box, vars: { colour: 'red' } }],
      }),
    ).toThrow(
      'glyph: recipe "sheet" inside[0]: "colour" is not a var of recipe "box"; its vars are fill',
    )
    expect(() =>
      recipe('sheet', {
        base: () => ({}),
        // @ts-expect-error — a sheet of tokens is not a recipe
        inside: [{ recipe: { name: 'x', css: '' }, vars: {} }],
      }),
    ).toThrow(
      'glyph: recipe "sheet" inside[0].recipe is not a recipe; pass what recipe() returns',
    )
  })

  test("apply: swaps only the named groups' classes on an element", () => {
    const classes = new Set([
      'button',
      'button--intent-primary',
      'button--size-medium',
      'mine',
    ])
    const el = {
      classList: {
        add: (...names: string[]) => names.forEach((n) => classes.add(n)),
        remove: (...names: string[]) => names.forEach((n) => classes.delete(n)),
      },
    }
    button.apply(el, { size: 'small' })
    expect([...classes].sort()).toEqual([
      'button',
      'button--intent-primary',
      'button--size-small',
      'mine',
    ])
    // @ts-expect-error — no value huge
    expect(() => button.apply(el, { size: 'huge' })).toThrow(
      'size has no value "huge"; it has small, medium',
    )
  })

  test('apply: a group or value it does not have throws before any class changes', () => {
    const classes = new Set(['button', 'button--size-medium'])
    const el = {
      classList: {
        add: (...names: string[]) => names.forEach((n) => classes.add(n)),
        remove: (...names: string[]) => names.forEach((n) => classes.delete(n)),
      },
    }
    // @ts-expect-error — no value huge
    expect(() => button.apply(el, { size: 'small', intent: 'huge' })).toThrow(
      'intent has no value "huge"; it has primary, ghost',
    )
    expect([...classes].sort()).toEqual(['button', 'button--size-medium'])
  })

  test('apply: a group given undefined takes its default, as a call does, or loses its class without one', () => {
    const tag = recipe('tag', {
      base: () => ({}),
      variants: { tone: { calm: {}, loud: {} }, size: { s: {}, l: {} } },
      defaultVariants: { size: 's' },
    })
    const classes = new Set(['tag', 'tag--tone-loud', 'tag--size-l'])
    const el = {
      classList: {
        add: (...names: string[]) => names.forEach((n) => classes.add(n)),
        remove: (...names: string[]) => names.forEach((n) => classes.delete(n)),
      },
    }
    tag.apply(el, { tone: undefined, size: undefined })
    expect([...classes].sort()).toEqual(['tag', 'tag--size-s'])
    expect(tag({ tone: undefined, size: undefined })).toBe('tag tag--size-s')
  })

  test('variants nest conditions on the root too, inside :where(): every variant weighs one class', () => {
    const link = recipe('link', {
      vars: { fg: 'blue' },
      base: (v) => ({ color: v.fg }),
      variants: {
        tone: {
          muted: {
            fg: 'gray',
            '&:hover': { fg: 'black' },
            '@media (width > 60rem)': { fg: 'navy' },
          },
        },
      },
    })
    expect(link.css).toContain(`    .link--tone-muted {
      --link-fg: gray;
      &:where(:hover) {
        --link-fg: black;
      }
      @media (width > 60rem) {
        --link-fg: navy;
      }
    }`)
    const row = recipe('row', {
      vars: { bg: 'white' },
      base: (v) => ({ background: v.bg }),
      variants: {
        stripe: {
          on: {
            '&:nth-child(2n + 1), &:hover': { bg: 'gray' },
            '@media (width > 60rem)': { '&:focus-within': { bg: 'navy' } },
          },
        },
      },
      when: [{ stripe: 'on', set: { '&[open]': { bg: 'black' } } }],
    })
    expect(row.css).toContain(`    .row--stripe-on {
      &:where(:nth-child(2n + 1), :hover) {
        --row-bg: gray;
      }
      @media (width > 60rem) {
        &:where(:focus-within) {
          --row-bg: navy;
        }
      }
    }
    .row--stripe-on {
      &:where([open]) {
        --row-bg: black;
      }
    }`)
  })

  test('a variant nests no selector past the root: what is inside reads its vars by inheritance', () => {
    for (const key of [
      '& .icon',
      '&:hover > i',
      '&:hover, .x',
      '&',
      '&::before',
      '&:after',
    ]) {
      const dark = { [key]: { bg: 'black' } } as { '&:x': { bg: 'black' } } // TS reads a computed key as any string
      expect(() =>
        recipe('x', {
          vars: { bg: 'red' },
          base: () => ({}),
          variants: { tone: { dark } },
        }),
      ).toThrow(
        `glyph: recipe "x" variants.tone.dark: "${key}" can't nest in a variant: a variant sets vars on the root, under conditions of the root itself ("&:hover", "&:nth-child(2n)"), and what is inside reads them by inheritance`,
      )
    }
  })

  test('the types: vars, groups and values are checked, typos are errors', () => {
    expect(() =>
      recipe('t', {
        vars: { bg: 'red' },
        // @ts-expect-error — no var bgg
        base: (v) => ({ background: v.bgg }),
      }),
    ).toThrow("undefined can't be a CSS value here")
    expect(() =>
      recipe('t', {
        vars: { bg: 'red' },
        base: () => ({}),
        variants: { tone: { dark: { bg: 'black' } } },
        // @ts-expect-error — when sets vars only, and there is no var color
        when: [{ tone: 'dark', set: { color: 'black' } }],
      }),
    ).toThrow('"color" is not a var of this recipe')
    expect(() =>
      recipe('t', {
        vars: { bg: 'red' },
        base: () => ({}),
        // @ts-expect-error — a variant changes vars only, and there is no var color
        variants: { tone: { dark: { color: 'black' } } },
      }),
    ).toThrow(
      '"color" is not a var of this recipe; a variant changes vars only',
    )
    expect(() =>
      recipe('t', {
        vars: { bg: 'red' },
        base: () => ({}),
        variants: { tone: { dark: { bg: 'black' } } },
        // @ts-expect-error — no value light
        defaultVariants: { tone: 'light' },
      }),
    ).toThrow('tone has no value "light"; it has dark')
    // @ts-expect-error — no value huge
    expect(() => button({ size: 'huge' })).toThrow(
      'size has no value "huge"; it has small, medium',
    )
    const plain = recipe('plain', {
      vars: {},
      base: () => ({ display: 'block' }),
    })
    const classes: string = plain()
    expect(classes).toBe('plain')
  })

  test('a recipe without vars of its own leaves them out', () => {
    const grid = recipe('grid', {
      base: () => ({ display: 'grid', gap: '1rem' }),
      variants: { cols: { two: {}, three: {} } },
    })
    expect(grid({ cols: 'two' })).toBe('grid grid--cols-two')
    expect(grid.css).toContain(
      '.grid {\n      display: grid;\n      gap: 1rem;\n    }',
    )
  })

  test('numeric variant keys are called as written, a number or its text', () => {
    const span = recipe('span', {
      base: () => ({}),
      variants: { n: { 2: {}, 12: {} } },
      defaultVariants: { n: 2 },
    })
    expect(span({ n: 12 })).toBe('span span--n-12')
    expect(span({ n: '12' })).toBe('span span--n-12')
    expect(span()).toBe('span span--n-2')
    const classes = new Set(['span', 'span--n-2'])
    const el = {
      classList: {
        add: (...names: string[]) => names.forEach((n) => classes.add(n)),
        remove: (...names: string[]) => names.forEach((n) => classes.delete(n)),
      },
    }
    span.apply(el, { n: 12 })
    expect([...classes].sort()).toEqual(['span', 'span--n-12'])
    // @ts-expect-error — no value 5
    expect(() => span({ n: 5 })).toThrow('n has no value "5"; it has 2, 12')
  })

  test('a recipe with parts written into text gives its root classes', () => {
    const table = recipe('table', {
      base: () => ({}),
      parts: { num: () => ({ 'text-align': 'end' }) },
    })
    expect(`${table()}`).toBe('table')
    expect(String(table())).toBe('table')
    expect(Object.keys(table())).toEqual(['root', 'num'])
  })

  test("a part can't be called toString: it would hide the root's classes in text", () => {
    expect(() =>
      recipe('table', { base: () => ({}), parts: { toString: () => ({}) } }),
    ).toThrow(
      `glyph: recipe "table": a part can't be called toString, the call's result keeps it for writing the root's classes into text`,
    )
  })

  test('the types: a property name in camelCase is an error before it runs', () => {
    expect(() =>
      recipe('x', {
        // @ts-expect-error — CSS writes align-items
        base: () => ({ alignItems: 'center' }),
      }),
    ).toThrow('"alignItems" is not a CSS property')
    expect(() =>
      recipe('x', {
        // @ts-expect-error — nested too: CSS writes font-size
        base: () => ({ '&:hover': { fontSize: '1rem' } }),
      }),
    ).toThrow('"fontSize" is not a CSS property')
    expect(() =>
      recipe('x', {
        base: () => ({}),
        // @ts-expect-error — in a part too: CSS writes margin-top
        parts: { icon: () => ({ marginTop: '1rem' }) },
      }),
    ).toThrow('"marginTop" is not a CSS property')
    const shape = recipe('shape', {
      base: () => ({ '&.Open': { color: 'red' } }),
    })
    expect(shape.css).toContain('&.Open')
  })

  test('mistakes in code throw and say how to fix them', () => {
    const base = () => ({})
    expect(() => recipe('my button', { vars: {}, base })).toThrow(
      `"my button" can't be part of a class`,
    )
    expect(() =>
      // @ts-expect-error — CSS writes font-size
      recipe('x', { vars: {}, base: () => ({ fontSize: '1rem' }) }),
    ).toThrow(
      '"fontSize" is not a CSS property; write CSS\'s own name in kebab-case',
    )
    expect(() => recipe('x', { vars: { bg: 'red; } body {' }, base })).toThrow(
      "can't be a CSS value here",
    )
    expect(() =>
      recipe('x', {
        vars: {},
        base,
        variants: { 'a-b': { c: {} }, a: { 'b-c': {} } },
      }),
    ).toThrow('a-b.c and a.b-c both make the class x--a-b-c; rename one')
    expect(() =>
      recipe('x', {
        vars: {},
        base,
        variants: { tone: { dark: {} }, 'tone-dark': { soft: {} } },
      }),
    ).toThrow(
      "the group tone-dark starts with tone and a dash, so changing tone (applyVariants) would also take tone-dark's classes; rename one",
    )
    expect(() =>
      recipe('x', { vars: {}, base, parts: { root: base } }),
    ).toThrow("a part can't be called root")
  })
})

describe('recipe: names and values the browser would drop', () => {
  test('a name that starts with a digit, or - and a digit, makes no class selector: it throws', () => {
    const base = () => ({})
    for (const name of ['3d', '-1a'])
      expect(() => recipe(name, { base })).toThrow(
        `glyph: recipe "${name}": a class can't start with a digit, or with - and a digit; start the name with a letter, such as "x${name}"`,
      )
  })

  test('a form feed is a line break to CSS: a value with one throws', () => {
    expect(() =>
      recipe('x', { vars: { bg: 'red\fblue' }, base: () => ({}) }),
    ).toThrow("can't be a CSS value here")
  })

  test('the types: a variant group called set is an error, as at run time', () => {
    expect(() =>
      recipe('x', {
        vars: { bg: 'red' },
        base: () => ({}),
        // @ts-expect-error — when keeps set for the vars it sets
        variants: { set: { a: { bg: 'blue' } } },
      }),
    ).toThrow("a variant group can't be called set")
  })
})

test('two checks: ending the older one leaves the newer listening', () => {
  const heard: string[] = []
  const older = new AbortController()
  const newer = new AbortController()
  onNeededSheet(() => {}, older.signal)
  onNeededSheet((sheet) => heard.push(sheet), newer.signal)
  older.abort()
  noteCall('glyph.recipes(two-checks)')
  newer.abort()
  expect(heard).toContain('glyph.recipes(two-checks)')
})
