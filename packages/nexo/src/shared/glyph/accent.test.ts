import { describe, expect, test } from 'bun:test'
import { defineAccent } from './accent'
import { resolve } from './resolve'
import { LAYER_ORDER } from './sheet'
import { defineTokens } from './tokens'
import { defineTheme } from './theme'
import { typed } from './typed'

const palette = defineTokens({
  blue: typed('color', { 700: '#1d4ed8' }),
})

const tokens = defineTokens(
  {
    color: {
      text: '#222',
      surface: '#fff',
      primary: palette.blue[700],
      'on-primary': '#fff',
      ring: 'var(--color-primary)',
      'ring-soft': 'color-mix(in srgb, var(--color-ring) 40%, transparent)',
    },
    space: { m: '1rem' },
  },
  {
    refersTo: [palette],
    contrastChecks: [['on-primary', 'primary', 'text']],
  },
)

describe('defineAccent', () => {
  test('writes only what it changes and every token that points to it, at any depth, with its reference', () => {
    const red = defineAccent(tokens, 'red', { color: { primary: '#b91c1c' } })
    expect(red.name).toBe('glyph.themes(red)')
    expect(red.css).toBe(`${LAYER_ORDER}
@layer glyph.themes {
  [data-theme="red"] {
    --color-primary: #b91c1c;
    --color-ring: var(--color-primary);
    --color-ring-soft: color-mix(in srgb, var(--color-ring) 40%, transparent);
  }
}
`)
    expect(resolve(red).values['color-ring']).toBe('#b91c1c')
  })

  test("its pairs are checked against the tokens' own values", () => {
    expect(() =>
      defineAccent(tokens, 'pale', { color: { primary: '#ddd' } }),
    ).toThrow(
      'glyph: accent "pale": on-primary on primary: 1.35:1, needs 4.5:1',
    )
    expect(() =>
      // @ts-expect-error — no token primry
      defineAccent(tokens, 'typo', { color: { primry: '#b91c1c' } }),
    ).toThrow(
      'glyph: accent "typo": color.primry: no such token; did you mean color.primary?',
    )
  })

  test('within: one rule per theme it may sit in, its dependents worked out from that theme', () => {
    // night sets ring to its own colour: it no longer reads primary there
    const night = defineTheme(tokens, 'night', { color: { ring: '#ff0' } })
    const dusk = defineTheme(tokens, 'dusk', {
      from: night,
      color: { ring: 'var(--color-primary)' },
    })
    const red = defineAccent(tokens, 'red', {
      within: [night, dusk],
      color: { primary: '#b91c1c' },
    })
    expect(red.css).toBe(`${LAYER_ORDER}
@layer glyph.themes {
  [data-theme="red"] {
    --color-primary: #b91c1c;
    --color-ring: var(--color-primary);
    --color-ring-soft: color-mix(in srgb, var(--color-ring) 40%, transparent);
  }
  @scope ([data-theme="night"]) {
    [data-theme="red"] {
      --color-primary: #b91c1c;
      --color-ring: #ff0;
      --color-ring-soft: color-mix(in srgb, var(--color-ring) 40%, transparent);
    }
  }
  @scope ([data-theme="dusk"]) {
    [data-theme="red"] {
      --color-primary: #b91c1c;
      --color-ring: var(--color-primary);
      --color-ring-soft: color-mix(in srgb, var(--color-ring) 40%, transparent);
    }
  }
}
`)
  })

  test("within: its pairs are checked against each theme's values too", () => {
    const pale = defineTheme(tokens, 'pale', {
      color: { primary: '#ffd', 'on-primary': '#300' },
    })
    expect(() =>
      defineAccent(tokens, 'red', {
        within: [pale],
        color: { primary: '#b91c1c' },
      }),
    ).toThrow('glyph: accent "red": within "pale": on-primary on primary: ')
  })

  test('within takes only themes of the same tokens', () => {
    const other = defineTokens({ color: { primary: '#000' } })
    const theirs = defineTheme(other, 'theirs', {})
    expect(() =>
      defineAccent(tokens, 'red', {
        // @ts-expect-error — a theme of other tokens
        within: [theirs],
        color: { primary: '#b91c1c' },
      }),
    ).toThrow(
      'glyph: accent "red": within[0] is a theme of other tokens; list themes made from the same tokens object',
    )
    expect(() =>
      // @ts-expect-error — the tokens themselves are not a theme
      defineAccent(tokens, 'red', { within: [tokens], color: {} }),
    ).toThrow(
      'glyph: accent "red": within[0] is not a theme; list what defineTheme or defineAccent returns',
    )
  })
})
