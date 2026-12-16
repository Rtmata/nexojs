import { expect, spyOn, test } from 'bun:test'
import type { BitmapFont } from './font/bitmap-font'
import { bitmapText, layoutBitmap } from './font/bitmap-text'
import { coverageDistances } from './font/distance'
import { alignedX, wrapLines } from './lines'
import { fontOf, text } from './text'

const tenEach = (s: string) => s.length * 10

test('lines: own breaks kept; words wrapped at the width; a long word keeps a line', () => {
  expect(wrapLines('a\nb', tenEach)).toEqual(['a', 'b'])
  expect(wrapLines('to be or not', tenEach, 50)).toEqual(['to be', 'or', 'not'])
  expect(wrapLines('unbreakable word', tenEach, 50)).toEqual([
    'unbreakable',
    'word',
  ])
})

test('lines with breakWords: a word wider than the line is cut where it stops fitting, on lines of its own, as Pixi cuts it; a word that fits still moves whole', () => {
  expect(wrapLines('abcdefghij', tenEach, 35, true)).toEqual([
    'abc',
    'def',
    'ghi',
    'j',
  ])
  expect(wrapLines('to abcdefgh', tenEach, 35, true)).toEqual([
    'to',
    'abc',
    'def',
    'gh',
  ])
  expect(wrapLines('to be or not', tenEach, 50, true)).toEqual([
    'to be',
    'or',
    'not',
  ])
})

test("a bitmap text and a text take breakWords, false by default, as Pixi's", () => {
  expect(text('x').style.breakWords).toBe(false)
  expect(text('x', { breakWords: true }).style.breakWords).toBe(true)
  // the test font below: 10 pixels a glyph at its own size, lines 24 high
  const node = bitmapText(font, 'aaaaaaab', {
    fontSize: 20,
    wordWrap: true,
    wordWrapWidth: 35,
    breakWords: true,
  })
  expect(layoutBitmap(node).height).toBe(72) // aaa, aaa, ab
})

test('align: where a line starts in its block', () => {
  expect([
    alignedX('left', 30, 100),
    alignedX('center', 30, 100),
    alignedX('right', 30, 100),
  ]).toEqual([0, 35, 70])
})

test('distances: positive inside, negative outside; a half-covered pixel sits on the edge', () => {
  const square = Array.from({ length: 81 }, (_, i) => {
    const [x, y] = [i % 9, Math.floor(i / 9)]
    return x >= 3 && x <= 5 && y >= 3 && y <= 5 ? 255 : 0
  })
  const d = coverageDistances(square, 9, 9)
  const onRow = (x: number) => d[4 * 9 + x]!
  const [far, outside, inside, centre] = [
    onRow(1),
    onRow(2),
    onRow(3),
    onRow(4),
  ]
  expect(far < outside && outside < 0 && 0 < inside && inside < centre).toBe(
    true,
  )
  const half = square.map((a, i) => (i === 4 * 9 + 2 ? 128 : a)) // left of the edge, half covered
  expect(Math.abs(coverageDistances(half, 9, 9)[4 * 9 + 2]!)).toBeLessThan(0.01)
})

test("a text's style: Pixi's names and defaults, its fields beside it", () => {
  const title = text('Arcade', {
    fontSize: 32,
    fill: 'white',
    x: 20,
    anchor: [0.5, 0],
  })
  expect(title.style).toMatchObject({
    fontFamily: 'Arial',
    fontSize: 32,
    fill: 'white',
    align: 'left',
    wordWrap: false,
  })
  expect([title.x, title.anchor]).toEqual([20, [0.5, 0]])
  expect(fontOf(title.style)).toBe('normal normal normal 32px Arial')
})

test("a text's fontStyle and fontVariant: Pixi's and CSS's names, normal by default, first in the font as CSS writes it", () => {
  const plain = text('Arcade')
  expect([plain.style.fontStyle, plain.style.fontVariant]).toEqual([
    'normal',
    'normal',
  ])
  const fancy = text('Arcade', {
    fontStyle: 'italic',
    fontVariant: 'small-caps',
    fontWeight: 'bold',
    fontSize: 20,
  })
  expect(fontOf(fancy.style)).toBe('italic small-caps bold 20px Arial')
})

/** A font of two 10-pixel glyphs in a 100×20 atlas, and a space. */
const font: BitmapFont = {
  fontFamily: 'Test',
  signal: new AbortController().signal,
  atlas: { width: 100, height: 20 } as OffscreenCanvas,
  glyphs: {
    a: { rect: [0, 0, 10, 20], offset: [0, 0], advance: 10 },
    b: { rect: [10, 0, 10, 20], offset: [1, 2], advance: 10 },
    ' ': { rect: [0, 0, 0, 0], offset: [0, 0], advance: 5 },
  },
  fontSize: 20,
  lineHeight: 24,
  base: 24,
  distanceRange: 3,
  kernings: {},
  origin: 'drawn',
}

test('bitmap text: glyphs placed by advance and offset, scaled to its size; an unknown character reported once and skipped', () => {
  const reported = spyOn(globalThis, 'reportError').mockImplementation(() => {})
  const layout = layoutBitmap(bitmapText(font, 'ab?a?', { fontSize: 40 }))
  expect(reported).toHaveBeenCalledTimes(1)
  reported.mockRestore()
  expect(layout.glyphs).toHaveLength(3)
  expect(layout.glyphs[1]!.rect).toEqual([22, 4, 42, 44])
  expect(layout.glyphs[1]!.uv).toEqual([0.1, 0, 0.2, 0, 0.2, 1, 0.1, 1])
  expect([layout.width, layout.height]).toEqual([60, 48])
})

test('bitmap text: wrapped at its width, each line aligned in the block', () => {
  const layout = layoutBitmap(
    bitmapText(font, 'aa b', {
      wordWrap: true,
      wordWrapWidth: 22,
      align: 'right',
    }),
  )
  expect(layout.height).toBe(48)
  expect(layout.glyphs[2]!.rect[0]).toBe(10 + 1) // 'b' on line 2, pushed right by 10, its offset 1
  expect(layout.glyphs[2]!.rect[1]).toBe(24 + 2)
})

test("bitmap text: a font's base above its line's bottom moves every line down by the difference, scaled, as Pixi; the block grows with it", () => {
  const based = { ...font, base: 18 } // 6 font pixels above the line's bottom
  const layout = layoutBitmap(bitmapText(based, 'a\nb', { fontSize: 40 }))
  expect(layout.glyphs[0]!.rect[1]).toBe(12)
  expect(layout.glyphs[1]!.rect[1]).toBe(12 + 48 + 4)
  expect(layout.height).toBe(96 + 12)
})

test('bitmap text: a line height above the font size centres the glyphs in it, as Pixi, once that is more than the base moves them', () => {
  const tall = layoutBitmap(
    bitmapText(font, 'a\nb', { fontSize: 40, lineHeight: 80 }),
  )
  // (80 / 2 - 20) / 2 = 10 font pixels, 20 at this size; the block doesn't grow
  expect(tall.glyphs[0]!.rect[1]).toBe(20)
  expect(tall.glyphs[1]!.rect[1]).toBe(20 + 80 + 4)
  expect(tall.height).toBe(160)
  // a base 12 font pixels up moves the lines more than 10 would: they stay where the base puts them
  const based = layoutBitmap(
    bitmapText({ ...font, base: 12 }, 'a', { fontSize: 40, lineHeight: 80 }),
  )
  expect(based.glyphs[0]!.rect[1]).toBe(24)
  // without a line height of its own, the font's places it
  const own = layoutBitmap(bitmapText(font, 'a', { fontSize: 40 }))
  expect(own.glyphs[0]!.rect[1]).toBe(0)
})

test("bitmap text: a font file's own line height centres its glyphs too, as Pixi; a font island draws keeps them on the line's top", () => {
  // 24 over 20 is 2 font pixels each side, 4 at this size, more than a base at the line's bottom moves them
  const file = { ...font, origin: 'file' } as const
  const filed = layoutBitmap(bitmapText(file, 'a\nb', { fontSize: 40 }))
  expect(filed.glyphs[0]!.rect[1]).toBe(4)
  expect(filed.glyphs[1]!.rect[1]).toBe(4 + 48 + 4)
  expect(filed.height).toBe(96)
  // a base 3 font pixels up moves the lines more than 2 would: they stay where the base puts them
  const based = layoutBitmap(
    bitmapText({ ...file, base: 21 }, 'a', { fontSize: 40 }),
  )
  expect(based.glyphs[0]!.rect[1]).toBe(6)
  // island draws its glyphs from the line's top in a line as tall as they reach: nothing to centre
  const drawn = layoutBitmap(bitmapText(font, 'a', { fontSize: 40 }))
  expect(drawn.glyphs[0]!.rect[1]).toBe(0)
})

test('bitmap text: a kerning pair moves the second character, scaled, and the width with it', () => {
  const kerned = { ...font, kernings: { ab: -4, ba: 2 } }
  const layout = layoutBitmap(bitmapText(kerned, 'aba', { fontSize: 40 }))
  expect(layout.glyphs.map((g) => g.rect[0])).toEqual([0, 12 + 2, 32 + 4])
  expect(layout.width).toBe(60 - 8 + 4)
})

test("bitmap text: letterSpacing adds that many CSS pixels after every character, as Pixi; its width counts the last one; a line breaks only when it's over the width without it", () => {
  const layout = layoutBitmap(
    bitmapText(font, 'aab', { fontSize: 40, letterSpacing: 3 }),
  )
  expect(layout.glyphs.map((g) => g.rect[0])).toEqual([0, 23, 46 + 2]) // b's own offset 1, scaled
  expect(layout.width).toBe(60 + 9)
  const lines = (width: number) =>
    layoutBitmap(
      bitmapText(font, 'a a', {
        letterSpacing: 3,
        wordWrap: true,
        wordWrapWidth: width,
      }),
    ).height / 24
  expect([lines(31), lines(30)]).toEqual([1, 2]) // 'a a' is 25 + 3 × 3 = 34 wide: 31 without the last spacing
})

test("a text's letterSpacing is 0 by default, as Pixi's; one that isn't a number throws", () => {
  expect(text('Arcade').style.letterSpacing).toBe(0)
  expect(() =>
    layoutBitmap(bitmapText(font, 'ab', { letterSpacing: Number.NaN })),
  ).toThrow(
    "island: a bitmap text's letterSpacing is NaN; it's a number of CSS pixels",
  )
})
