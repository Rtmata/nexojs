import { expect, test } from 'bun:test'
import type { BitmapFont } from './font/bitmap-font'
import { bitmapText, layoutBitmap } from './font/bitmap-text'
import { signedDistances } from './font/distance'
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

test('align: where a line starts in its block', () => {
  expect([
    alignedX('left', 30, 100),
    alignedX('center', 30, 100),
    alignedX('right', 30, 100),
  ]).toEqual([0, 35, 70])
})

test('distances: positive inside, negative outside, the edge between pixels', () => {
  const inside = Array.from({ length: 81 }, (_, i) => {
    const [x, y] = [i % 9, Math.floor(i / 9)]
    return x >= 3 && x <= 5 && y >= 3 && y <= 5
  })
  const d = signedDistances(inside, 9, 9)
  expect(d[4 * 9 + 4]).toBe(1.5) // the centre of a 3×3 square
  expect(d[4 * 9 + 3]).toBe(0.5) // just inside its left edge
  expect(d[4 * 9 + 2]).toBe(-0.5) // just outside
  expect(d[4 * 9 + 0]).toBe(-2.5)
  expect(d[0]).toBeCloseTo(0.5 - Math.sqrt(18), 10) // the far corner, diagonally
})

test("a text's style: Pixi's names and defaults, its fields beside it", () => {
  const title = text('Arcade', {
    fontSize: 32,
    fill: 'white',
    x: 20,
    pivot: [0.5, 0],
  })
  expect(title.style).toMatchObject({
    fontFamily: 'Arial',
    fontSize: 32,
    fill: 'white',
    align: 'left',
    wordWrap: false,
  })
  expect([title.x, title.pivot]).toEqual([20, [0.5, 0]])
  expect(fontOf(title.style)).toBe('normal 32px Arial')
})

/** A font of two 10-pixel glyphs in a 100×20 atlas, and a space. */
const font: BitmapFont = {
  atlas: { width: 100, height: 20 } as OffscreenCanvas,
  glyphs: {
    a: { rect: [0, 0, 10, 20], offset: [0, 0], advance: 10 },
    b: { rect: [10, 0, 10, 20], offset: [1, 2], advance: 10 },
    ' ': { rect: [0, 0, 0, 0], offset: [0, 0], advance: 5 },
  },
  fontSize: 20,
  lineHeight: 24,
  distanceRange: 3,
}

test('bitmap text: glyphs placed by advance and offset, scaled to its size; unknown characters skipped', () => {
  const layout = layoutBitmap(bitmapText(font, 'ab?a', { fontSize: 40 }))
  expect(layout.glyphs).toHaveLength(3)
  expect(layout.glyphs[1]!.rect).toEqual([22, 4, 42, 44])
  expect(layout.glyphs[1]!.uv).toEqual([0.1, 0, 0.2, 1])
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
