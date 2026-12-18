import { describe, expect, test } from 'bun:test'
import { resolve } from '../resolve'
import { defineTokens } from '../tokens'
import { typed } from '../typed'
import { readDtcg } from './read-dtcg'
import { writeDtcg } from './write-dtcg'
import type { Defined } from '../pieces/write-dtcg'

/** The piece names the type writeDtcg takes, so a caller can too. */
const sources: readonly Defined<unknown>[] = []
void sources

const palette = defineTokens({ blue: typed('color', { 700: '#1d4ed8' }) })
const tokens = defineTokens(
  {
    color: {
      primary: palette.blue[700],
      text: { light: '#222222', dark: '#eeeeee' },
    },
    space: { m: '1rem', zero: '0' },
    font: { body: '"Inter", sans-serif' },
    weight: { bold: 'bold' },
    shadow: { low: '0 1px 2px var(--blue-700), inset 0 0 0 1px #000000' },
    duration: { fast: 150 },
    easing: { out: 'ease-out', snap: 'cubic-bezier(0.2, 0, 0, 1)' },
    z: { top: 10 },
  },
  { refersTo: [palette] },
)

describe('writeDtcg', () => {
  test('each group with its $type, references as {group.token}', () => {
    const { tokens: json } = writeDtcg(palette, tokens)
    expect(json.blue).toEqual({
      $type: 'color',
      700: {
        $value: {
          colorSpace: 'srgb',
          components: [0.1137, 0.3059, 0.8471],
          hex: '#1d4ed8',
        },
      },
    })
    expect(json.color).toMatchObject({
      $type: 'color',
      primary: { $value: '{blue.700}' },
    })
    expect(json.space).toEqual({
      $type: 'dimension',
      m: { $value: { value: 1, unit: 'rem' } },
      zero: { $value: { value: 0, unit: 'px' } },
    })
    expect(json.font).toEqual({
      $type: 'fontFamily',
      body: { $value: ['Inter', 'sans-serif'] },
    })
    expect(json.weight).toEqual({ $type: 'fontWeight', bold: { $value: 700 } })
    expect(json.duration).toEqual({
      $type: 'duration',
      fast: { $value: { value: 150, unit: 'ms' } },
    })
    expect(json.easing).toEqual({
      $type: 'cubicBezier',
      out: { $value: [0, 0, 0.58, 1] },
      snap: { $value: [0.2, 0, 0, 1] },
    })
    expect(json.z).toEqual({ $type: 'number', top: { $value: 10 } })
    expect(json.shadow).toEqual({
      $type: 'shadow',
      low: {
        $value: [
          {
            color: '{blue.700}',
            offsetX: { value: 0, unit: 'px' },
            offsetY: { value: 1, unit: 'px' },
            blur: { value: 2, unit: 'px' },
            spread: { value: 0, unit: 'px' },
          },
          {
            color: {
              colorSpace: 'srgb',
              components: [0, 0, 0],
              hex: '#000000',
            },
            offsetX: { value: 0, unit: 'px' },
            offsetY: { value: 0, unit: 'px' },
            blur: { value: 0, unit: 'px' },
            spread: { value: 1, unit: 'px' },
            inset: true,
          },
        ],
      },
    })
  })

  test('{ light, dark } colours: the light value in the file, both in a resolver', () => {
    const { tokens: json, resolver } = writeDtcg(palette, tokens)
    expect((json.color as any).text.$value.hex).toBe('#222222')
    expect(resolver).toMatchObject({
      version: '2025.10',
      modifiers: {
        colorScheme: {
          default: 'light',
          contexts: {
            dark: [
              {
                color: { $type: 'color', text: { $value: { hex: '#eeeeee' } } },
              },
            ],
          },
        },
      },
      resolutionOrder: [
        { $ref: '#/sets/tokens' },
        { $ref: '#/modifiers/colorScheme' },
      ],
    })
    expect(writeDtcg(palette).resolver).toBeUndefined()
  })

  test('what DTCG has no form for: every mistake in one message', () => {
    const odd = defineTokens({
      space: { m: '1em' },
      easing: { step: 'steps(4)' },
      color: { mix: 'currentColor', lost: 'var(--nowhere)' },
    })
    expect(() => writeDtcg(odd)).toThrow(
      'glyph: writeDtcg: space.m: "1em" has no DTCG form; DTCG dimensions are px or rem; easing.step: "steps(4)" has no DTCG form; DTCG easings are cubic-bezier curves; color.mix: "currentColor" is a colour glyph can\'t read, so it has no DTCG form; color.lost: var(--nowhere) points to a token none of these define; pass its token object too',
    )
  })

  test('token objects that share a group are one DTCG group; the same token from two is a mistake', () => {
    const pal = defineTokens({ color: { blue: '#1d4ed8' } })
    const mean = defineTokens(
      {
        color: {
          primary: pal.color.blue,
          text: { light: '#222222', dark: '#eeeeee' },
        },
      },
      { refersTo: [pal] },
    )
    const { tokens: json, resolver } = writeDtcg(pal, mean)
    expect(json.color).toMatchObject({
      $type: 'color',
      blue: { $value: { hex: '#1d4ed8' } },
      primary: { $value: '{color.blue}' },
    })
    expect(readDtcg(resolver).css).toContain('--color-blue: #1d4ed8;')
    const again = defineTokens({ color: { blue: '#000000' } })
    expect(() => writeDtcg(pal, again)).toThrow(
      'glyph: writeDtcg: color.blue: token objects 1 and 2 given (glyph.tokens(color), glyph.tokens(color)) both define it; keep it in one',
    )
    const colours = defineTokens({ brand: typed('color', { a: '#000000' }) })
    const numbers = defineTokens({ brand: typed('number', { b: 1 }) })
    expect(() => writeDtcg(colours, numbers)).toThrow(
      'glyph: writeDtcg: brand: the objects given hold it as color and number; a DTCG group has one $type',
    )
  })

  test('a weight outside 1 to 1000 is a mistake', () => {
    const heavy = defineTokens({ weight: { a: 5000, b: '0' } })
    expect(() => writeDtcg(heavy)).toThrow(
      'glyph: writeDtcg: weight.a: 5000 has no DTCG form; write a number from 1 to 1000; weight.b: "0" has no DTCG form; write a number from 1 to 1000',
    )
  })

  test('a shadow whose brackets never close is a mistake, not an empty shadow', () => {
    const open = defineTokens({ shadow: { a: '0 0 4px rgb(0 0 0' } })
    expect(() => writeDtcg(open)).toThrow(
      'glyph: writeDtcg: shadow.a: "0 0 4px rgb(0 0 0" has no DTCG form; a shadow layer is two to four lengths and a colour',
    )
  })

  test('a colour outside sRGB is written in its own space and reads back the same', () => {
    const wide = defineTokens({ color: { vivid: 'oklch(0.7 0.3 150)' } })
    const { tokens: json } = writeDtcg(wide)
    expect((json.color as any).vivid.$value).toEqual({
      colorSpace: 'oklch',
      components: [0.7, 0.3, 150],
    })
    expect(readDtcg(json).css).toContain('--color-vivid: oklch(0.7 0.3 150);')
  })
})

describe('readDtcg', () => {
  test("glyph's own output reads back to the same values", () => {
    const { resolver } = writeDtcg(palette, tokens)
    const back = readDtcg(resolver)
    const original = resolve(tokens, { colorScheme: 'dark' }).values
    const again = resolve(back, { colorScheme: 'dark' }).values
    expect(again['color-text']).toBe('#eeeeee')
    expect(again['color-primary']).toBe('#1d4ed8')
    expect(again['space-m']).toBe(original['space-m'])
    expect(again['duration-fast']).toBe('150ms')
    expect(again['easing-out']).toBe('cubic-bezier(0, 0, 0.58, 1)')
  })

  test('a file as the spec writes it: nested groups, inherited $type, $root, $ref, s, weight words', () => {
    const back = readDtcg({
      color: {
        $type: 'color',
        blue: {
          500: { $value: { colorSpace: 'oklch', components: [0.6, 0.2, 250] } },
        },
        accent: {
          $root: { $value: '{color.blue.500}' },
          soft: {
            $value: { colorSpace: 'srgb', components: [1, 1, 1], alpha: 0.5 },
          },
        },
        link: { $value: { $ref: '#/color/blue/500' } },
      },
      motion: {
        slow: { $type: 'duration', $value: { value: 0.4, unit: 's' } },
      },
      weight: { $type: 'fontWeight', heading: { $value: 'semi-bold' } },
      font: {
        $type: 'fontFamily',
        ui: { $value: ['Inter Display', 'system-ui'] },
      },
    })
    expect(back.css).toContain('--color-blue-500: oklch(0.6 0.2 250);')
    expect(back.css).toContain('--color-accent: var(--color-blue-500);')
    expect(back.css).toContain('--color-accent-soft: rgb(255 255 255 / 0.5);')
    expect(back.css).toContain('--color-link: var(--color-blue-500);')
    expect(back.css).toContain('--motion-slow: 400ms;')
    expect(back.css).toContain('--weight-heading: 600;')
    expect(back.css).toContain('--font-ui: "Inter Display", system-ui;')
  })

  test('what glyph has no form for: every mistake in one message', () => {
    expect(() =>
      readDtcg({
        color: {
          $type: 'color',
          base: { $value: { colorSpace: 'srgb', components: [0, 0, 0] } },
          part: {
            $value: {
              colorSpace: 'srgb',
              components: [{ $ref: '#/color/base/$value/components/0' }, 0, 0],
            },
          },
          hue: { $value: { $ref: '#/color/base/$value/components/0' } },
        },
        theme: { $extends: '{color}' },
        fade: { $type: 'gradient', a: { $value: [] } },
        space: { $type: 'number', m: { $value: 4 } },
        lonely: { $type: 'number', $value: 1 },
      }),
    ).toThrow(
      "glyph: readDtcg: theme: $extends isn't read by glyph; write the group's tokens out; color.part: a colour's components are numbers or none; a $ref inside a value isn't read by glyph; color.hue: a $ref to part of a value (#/color/base/$value/components/0) isn't read by glyph; point to a whole token; fade.a: glyph has no gradient tokens; lonely: a token sits in a group in glyph; put it in one; space: in glyph the group space holds dimension tokens, the file gives number",
    )
  })
})

describe("readDtcg keeps a file's text inside its CSS, and its mistakes named", () => {
  test('a hex, a colour space or a family that would leave the CSS', () => {
    const read = readDtcg({
      color: {
        $type: 'color',
        a: {
          $value: {
            colorSpace: 'srgb',
            components: [0, 0, 0],
            hex: '#000;}</style><script>x</script>',
          },
        },
      },
      font: {
        $type: 'fontFamily',
        body: { $value: ['X</style><img onerror=alert(1)>'] },
      },
    })
    expect(read.css).not.toContain('</style')
    expect(read.css).toContain('--color-a: rgb(0 0 0);')
    expect(() =>
      readDtcg({
        color: {
          $type: 'color',
          a: { $value: { colorSpace: 'x;}</style>', components: [0, 0, 0] } },
        },
      }),
    ).toThrow(`"x;}</style>" is not one of DTCG's colour spaces`)
  })

  test("a prototype's key is no type, weight or colour space", () => {
    expect(() =>
      readDtcg({
        g: { $type: 'constructor', a: { $value: 1 } },
        weight: { $type: 'fontWeight', b: { $value: 'constructor' } },
      }),
    ).toThrow(
      'g.a: glyph has no constructor tokens; weight.b: "constructor" is not a DTCG font weight',
    )
  })

  test('a token only the dark context has is a mistake; hsl and hwb keep a bare none', () => {
    const color = (c: unknown[]) => ({
      $type: 'color',
      $value: { colorSpace: 'hsl', components: c },
    })
    expect(() =>
      readDtcg({
        resolutionOrder: [
          {
            type: 'modifier',
            name: 'scheme',
            contexts: {
              light: [{ color: { a: color([0, 0, 0]) } }],
              dark: [{ color: { a: color([0, 0, 0]), b: color([0, 0, 0]) } }],
            },
          },
        ],
      }),
    ).toThrow(
      'color.b: only the dark context has it; glyph needs a light value too',
    )
    expect(readDtcg({ color: { a: color(['none', 50, 50]) } }).css).toContain(
      '--color-a: hsl(none 50% 50%);',
    )
  })
})

describe('readDtcg follows the resolver: later items override earlier ones, in each context', () => {
  const hex = (h: string) => ({
    $type: 'color',
    $value: {
      colorSpace: 'srgb',
      components: [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255),
      hex: h,
    },
  })

  test('a set after the modifier wins in light and dark; a dark token whose light comes later is no mistake', () => {
    const read = readDtcg({
      sets: {
        brand: {
          sources: [{ color: { bg: hex('#ffffff'), fg: hex('#111111') } }],
        },
      },
      modifiers: {
        scheme: {
          contexts: {
            light: [],
            dark: [{ color: { bg: hex('#000000'), fg: hex('#eeeeee') } }],
          },
        },
      },
      resolutionOrder: [
        { $ref: '#/modifiers/scheme' },
        { $ref: '#/sets/brand' },
      ],
    })
    expect(read.css).toContain('--color-bg: #ffffff;')
    expect(read.css).toContain('--color-fg: #111111;')
  })

  test('a source that points to a set reads its sources; to a modifier, or round to itself, is a mistake', () => {
    const read = readDtcg({
      sets: { brand: { sources: [{ color: { a: hex('#123456') } }] } },
      resolutionOrder: [
        {
          type: 'modifier',
          name: 'scheme',
          contexts: { light: [{ $ref: '#/sets/brand' }], dark: [] },
        },
      ],
    })
    expect(read.css).toContain('--color-a: #123456;')
    expect(() =>
      readDtcg({
        sets: { loop: { sources: [{ $ref: '#/sets/loop' }] } },
        modifiers: { m: { contexts: { light: [], dark: [] } } },
        resolutionOrder: [
          { $ref: '#/sets/loop' },
          { type: 'set', name: 'x', sources: [{ $ref: '#/modifiers/m' }] },
        ],
      }),
    ).toThrow(
      'glyph: readDtcg: {"$ref":"#/sets/loop"}: the set points back to itself; {"$ref":"#/modifiers/m"}: a source can\'t point to a modifier; only resolutionOrder may',
    )
  })

  test('a set two other sets both read is no cycle', () => {
    const read = readDtcg({
      sets: {
        base: { sources: [{ color: { a: hex('#123456') } }] },
        brand: { sources: [{ $ref: '#/sets/base' }] },
        all: { sources: [{ $ref: '#/sets/base' }, { $ref: '#/sets/brand' }] },
      },
      resolutionOrder: [{ $ref: '#/sets/all' }],
    })
    expect(read.css).toContain('--color-a: #123456;')
  })

  test('a resolver whose sets read each other twice over and over is a mistake, not a read that never ends', () => {
    const doubled = (levels: number, last: unknown) => {
      const sets: Record<string, unknown> = { [`s${levels}`]: last }
      for (let i = 0; i < levels; i++) {
        const next = { $ref: `#/sets/s${i + 1}` }
        sets[`s${i}`] = { sources: [next, next] } // each set read twice: 2^levels reads of the last
      }
      return { sets, resolutionOrder: [{ $ref: '#/sets/s0' }] }
    }
    const message =
      'glyph: readDtcg: the resolver reads over 1000000 sets, groups and tokens; point to each set fewer times'
    // Many reads of a set that holds little
    expect(() =>
      readDtcg(doubled(20, { sources: [{ color: { a: hex('#123456') } }] })),
    ).toThrow(message)
    // Few reads of a set that holds much: the tokens read are counted, not only the sets
    const big = Object.fromEntries(
      Array.from({ length: 200 }, (_, i) => [`c${i}`, hex('#123456')]),
    )
    expect(() => readDtcg(doubled(13, { sources: [{ color: big }] }))).toThrow(
      message,
    )
  })

  test('a modifier glyph cannot hold: other contexts, or a second one, is a mistake', () => {
    const scheme = (contexts: object) => ({
      type: 'modifier',
      name: 'm',
      contexts,
    })
    expect(() =>
      readDtcg({
        resolutionOrder: [
          scheme({ light: [], dark: [], 'high-contrast': [] }),
          scheme({ light: [], dark: [] }),
        ],
      }),
    ).toThrow(
      'glyph: readDtcg: a modifier with contexts light, dark, high-contrast: glyph reads one with only light and dark; a second modifier: glyph reads one, with light and dark',
    )
  })

  test("a resolver's version is 2025.10, or the older 2025-10-01; another is a mistake", () => {
    const resolver = (version: string) => ({
      version,
      sets: { brand: { sources: [{ color: { a: hex('#123456') } }] } },
      resolutionOrder: [{ $ref: '#/sets/brand' }],
    })
    for (const version of ['2025.10', '2025-10-01'])
      expect(readDtcg(resolver(version)).css).toContain('--color-a: #123456;')
    expect(() => readDtcg(resolver('2024.1'))).toThrow(
      'glyph: readDtcg: version "2024.1": glyph reads the resolver of DTCG 2025.10 ("2025.10", or the older "2025-10-01")',
    )
  })

  test('a resolutionOrder that lists nothing is a mistake', () => {
    expect(() => readDtcg({ resolutionOrder: 'x' })).toThrow(
      'glyph: readDtcg: resolutionOrder lists the sets and modifiers to read, in order',
    )
    expect(() => readDtcg({ resolutionOrder: [] })).toThrow(
      'resolutionOrder lists the sets and modifiers to read, in order',
    )
  })
})

describe('readDtcg says what it drops', () => {
  test('a child that is no object is a mistake', () => {
    expect(() => readDtcg({ color: { red: '#ff0000', list: [] } })).toThrow(
      'glyph: readDtcg: color.red: a token is an object with $value; color.list: a token is an object with $value',
    )
  })

  test('two paths that give one name are a mistake', () => {
    const blue = { $value: { colorSpace: 'srgb', components: [0, 0, 1] } }
    expect(() =>
      readDtcg({
        color: { $type: 'color', 'blue-500': blue, blue: { 500: blue } },
      }),
    ).toThrow(
      'glyph: readDtcg: color.blue-500 and color.blue.500 are both --color-blue-500; rename one',
    )
  })

  test('an alpha that is no number from 0 to 1 is a mistake', () => {
    const color = (alpha: unknown) => ({
      $value: {
        colorSpace: 'srgb',
        components: [1, 0, 0],
        alpha,
        hex: '#ff0000',
      },
    })
    expect(() =>
      readDtcg({ color: { $type: 'color', a: color('0.5'), b: color(2) } }),
    ).toThrow(
      "glyph: readDtcg: color.a: a colour's alpha is a number from 0 to 1; color.b: a colour's alpha is a number from 0 to 1",
    )
  })

  test('a colour whose $value is null is a mistake, not a crash', () => {
    expect(() =>
      readDtcg({ color: { $type: 'color', a: { $value: null } } }),
    ).toThrow(
      'glyph: readDtcg: color.a: a colour is { colorSpace, components }',
    )
  })

  test("a colour reads from its space and components; its hex only where glyph doesn't know the space", () => {
    const color = (value: object) => ({ $value: value })
    const read = readDtcg({
      color: {
        $type: 'color',
        // Figma's: a wide oklch with its clipped hex beside it
        wide: color({
          colorSpace: 'oklch',
          components: [0.7, 0.3, 145],
          hex: '#00c000',
        }),
        // a hex that says another colour than the components
        off: color({
          colorSpace: 'srgb',
          components: [1, 0, 0],
          hex: '#0000ff',
        }),
        // the same colour: the hex is written as it is
        same: color({
          colorSpace: 'srgb',
          components: [1, 0, 0],
          hex: '#ff0000',
        }),
        unknown: color({
          colorSpace: 'cmyk-ish',
          components: [0, 0, 0],
          hex: '#123456',
        }),
      },
    })
    expect(read.css).toContain('--color-wide: oklch(0.7 0.3 145);')
    expect(read.css).toContain('--color-off: rgb(255 0 0);')
    expect(read.css).toContain('--color-same: #ff0000;')
    expect(read.css).toContain('--color-unknown: #123456;')
  })

  test('a group named as an object key (constructor) is read', () => {
    const read = readDtcg({
      constructor: { $type: 'number', a: { $value: 1 } },
    })
    expect(read.css).toContain('--constructor-a: 1;')
  })

  test('seconds become whole milliseconds', () => {
    const read = readDtcg({
      anim: { $type: 'duration', x: { $value: { value: 1.005, unit: 's' } } },
    })
    expect(read.css).toContain('--anim-x: 1005ms;')
  })
})
