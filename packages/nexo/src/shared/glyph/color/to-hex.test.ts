import { describe, expect, test } from 'bun:test'
import { defineTokens } from '../tokens'
import { resolve } from '../resolve'
import { toHex } from './to-hex'

describe('toHex: a colour glyph reads, as hex', () => {
  test.each([
    ['red', '#ff0000'],
    ['#ABC', '#aabbcc'],
    ['rgb(59 130 246)', '#3b82f6'],
    ['hsl(120 100% 25%)', '#008000'],
    ['oklch(1 0 0)', '#ffffff'],
    ['color(srgb 1 0.5 0)', '#ff8000'],
    ['color-mix(in srgb, red 50%, blue)', '#800080'],
  ])('%s', (color, hex) => {
    expect(toHex(color)).toBe(hex)
  })

  test('what resolve gives for a mix, as hex', () => {
    const tokens = defineTokens({
      color: { soft: 'color-mix(in srgb, #3b82f6 16%, white)' },
    })
    expect(toHex(resolve(tokens).values['color-soft'])).toBe('#e0ebfe')
  })

  test('alpha below 1 adds two digits', () => {
    expect(toHex('rgb(255 0 0 / 50%)')).toBe('#ff000080')
    expect(toHex('transparent')).toBe('#00000000')
  })

  test('a colour outside sRGB throws, naming it and the option that clips it', () => {
    expect(() => toHex('oklch(0.7 0.4 30)')).toThrow(
      'glyph: toHex: "oklch(0.7 0.4 30)" is outside sRGB, which hex can\'t write; pass { clip: true } to clip each channel to sRGB, as browsers show it',
    )
  })

  test('clip: true clips each channel to sRGB', () => {
    expect(toHex('color(srgb 1.2 0.5 -0.1)', { clip: true })).toBe('#ff8000')
  })
})
