import { describe, expect, test } from 'bun:test'
import { readColor } from './read'
import { oklabToOklch, rgbToOklab } from './spaces'

/** Channels as 0–255, rounded, for comparing with what CSS writes. */
function bytes(text: string): number[] {
  const { red, green, blue, alpha } = readColor(text)
  // + 0 turns -0 (a channel a hair below 0) into 0
  return [red, green, blue].map((c) => Math.round(c * 255) + 0).concat(alpha)
}

describe('readColor reads every way CSS writes an sRGB colour', () => {
  test.each([
    ['#f00', [255, 0, 0, 1]],
    ['#F00', [255, 0, 0, 1]],
    ['#3b82f6', [59, 130, 246, 1]],
    ['#ff000080', [255, 0, 0, 128 / 255]],
    ['#f008', [255, 0, 0, 136 / 255]],
    ['rgb(59, 130, 246)', [59, 130, 246, 1]],
    ['rgb(59 130 246)', [59, 130, 246, 1]],
    ['rgba(255, 0, 0, 0.5)', [255, 0, 0, 0.5]],
    ['rgb(255 0 0 / 50%)', [255, 0, 0, 0.5]],
    ['rgb(100% 50% 0%)', [255, 128, 0, 1]],
    ['rgb(300 -5 0)', [255, 0, 0, 1]], // clamped, as CSS does
    ['hsl(120 100% 25%)', [0, 128, 0, 1]],
    ['hsl(120, 100%, 25%)', [0, 128, 0, 1]],
    ['hsl(120 100 25)', [0, 128, 0, 1]],
    ['hsla(0.5turn, 50%, 50%, .5)', [64, 191, 191, 0.5]],
    ['hsl(-120deg 100% 50%)', [0, 0, 255, 1]],
    ['rebeccapurple', [102, 51, 153, 1]],
    ['White', [255, 255, 255, 1]],
    ['transparent', [0, 0, 0, 0]],
  ])('%s', (text, expected) => {
    expect(bytes(text)).toEqual(expected as number[])
  })
})

describe('color-mix() and color(srgb), read as CSS Color 5 computes them', () => {
  test.each([
    ['color(srgb 1 0.5 0)', [255, 128, 0, 1]],
    ['color(srgb 1 0 0 / 0.5)', [255, 0, 0, 0.5]],
    ['color-mix(in srgb, red, blue)', [128, 0, 128, 1]],
    // the percent is the first colour's; the second gets the rest
    ['color-mix(in srgb, red 25%, blue)', [64, 0, 191, 1]],
    ['color-mix(in srgb, red, blue 75%)', [64, 0, 191, 1]],
    ['color-mix(in srgb, 25% red, blue)', [64, 0, 191, 1]],
    // two that don't add up to 100% are scaled to it; under 100%, what is missing is transparency
    ['color-mix(in srgb, red 20%, blue 20%)', [128, 0, 128, 0.4]],
    ['color-mix(in srgb, red 60%, blue 60%)', [128, 0, 128, 1]],
    ['color-mix(in oklch, red 100%, blue)', [255, 0, 0, 1]],
    [
      'color-mix(in srgb, color-mix(in srgb, red, blue), white)',
      [191, 128, 191, 1],
    ],
  ])('%s', (text, expected) => {
    expect(bytes(text)).toEqual(expected as number[])
  })

  test('a space glyph does not compute, or a mix it cannot read, says so', () => {
    expect(() => readColor('color-mix(in hsl, red, blue)')).toThrow(
      'glyph: "color-mix(in hsl, red, blue)" mixes in hsl; glyph computes color-mix() in srgb, oklab and oklch',
    )
    expect(() => readColor('color-mix(in srgb, red 0%, blue 0%)')).toThrow(
      'glyph: "color-mix(in srgb, red 0%, blue 0%)" is not a color-mix() glyph can read',
    )
    expect(() => readColor('color-mix(in srgb longer hue, red, blue)')).toThrow(
      'glyph: "color-mix(in srgb longer hue, red, blue)" is not a color-mix() glyph can read',
    )
    expect(() => readColor('color-mix(in srgb, var(--x), blue)')).toThrow(
      'is a token, not a colour',
    )
  })
})

describe('OKLCH and OKLab', () => {
  // CSS Color 4 §9.3 writes sRGB red as oklch(62.8% 0.2577 29.23).
  test('red is oklch(0.628 0.2577 29.23), both ways', () => {
    const red = oklabToOklch(rgbToOklab(readColor('red')))
    expect(red.lightness).toBeCloseTo(0.628, 3)
    expect(red.chroma).toBeCloseTo(0.2577, 4)
    expect(red.hue).toBeCloseTo(29.23, 2)
    expect(bytes('oklch(62.8% 0.2577 29.23deg)')).toEqual([255, 0, 0, 1])
    expect(bytes('oklch(0.628 0.2577 29.23)')).toEqual([255, 0, 0, 1])
  })

  test('a grey has no hue: white is L 1, no chroma, hue null', () => {
    const white = oklabToOklch(rgbToOklab(readColor('white')))
    expect(white.lightness).toBeCloseTo(1, 6)
    expect(white.chroma).toBeCloseTo(0, 6)
    expect(white.hue).toBeNull()
  })

  test('oklab() and percentages in oklch()', () => {
    expect(bytes('oklab(0.628 0.2249 0.1258)')).toEqual([255, 0, 0, 1])
    expect(bytes('oklch(100% 0% 0)')).toEqual([255, 255, 255, 1])
    expect(bytes('oklch(0 0 none / 25%)')).toEqual([0, 0, 0, 0.25])
  })

  test('a colour outside sRGB keeps its channels beyond 0–1', () => {
    const { red, blue } = readColor('oklch(0.7 0.4 145)')
    expect(Math.min(red, blue)).toBeLessThan(0)
  })

  test('sRGB → OKLab → sRGB returns the same colour', () => {
    const color = readColor('#3b82f6')
    const lab = rgbToOklab(color)
    expect(bytes(`oklab(${lab.lightness} ${lab.a} ${lab.b})`)).toEqual(
      bytes('#3b82f6'),
    )
  })
})

describe('readColor: what it cannot read throws', () => {
  test.each([
    '#12',
    'rgb(1 2)',
    'rgb(1deg 2 3)',
    'hsl(10% 5% 5%)',
    'notacolor',
    'currentColor',
    'color(display-p3 1 0 0)',
    'rgb(1x 2 3)',
    // the alpha follows a slash in the space syntax; commas go between every component or none
    'rgb(255 255 255 1)',
    'rgb(255, 255 255)',
    'rgb(255 255 255, 1)',
    'oklch(0.5, 0.1, 120)',
    // a number's dot needs digits after it
    'rgb(255. 0 0)',
  ])('%s', (text) => {
    expect(() => readColor(text)).toThrow(
      `glyph: "${text}" is not a colour glyph can read; write hex, rgb(), hsl(), oklch(), oklab(), color(srgb), color-mix() or a CSS colour name`,
    )
  })

  test('color-mix() nested past 32 levels throws instead of spending the stack', () => {
    const nested = (levels: number): string =>
      levels === 0 ? 'red' : `color-mix(in srgb, ${nested(levels - 1)}, blue)`
    expect(() => readColor(nested(33))).toThrow(
      'nests color-mix() more than 32 deep',
    )
  })

  test('a token reference says it needs the colour itself', () => {
    expect(() => readColor('var(--blue-500)')).toThrow(
      'glyph: "var(--blue-500)" is a token, not a colour; colour maths needs the colour itself',
    )
  })
})
