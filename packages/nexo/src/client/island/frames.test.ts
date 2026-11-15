import { expect, test } from 'bun:test'
import type { TextureLike } from './backend'
import { advance, animation, grid } from './frames'
import { nineSlice, sprite, tiling } from './nodes'
import { piecesOf } from './shapes'

const sheet: TextureLike = { width: 64, height: 32 }

test('a sprite draws its frame: the frame size, its part of the texture', () => {
  const coin = sprite(sheet, { frame: [32, 0, 16, 16] })
  expect([coin.width, coin.height]).toEqual([16, 16])
  expect(piecesOf(coin)[0]!.uv).toEqual([0.5, 0, 0.75, 0.5])
})

test("a trimmed frame: the sprite is its picture's size before trimming, its rectangle drawn where it sat", () => {
  const coin = sprite(sheet, {
    frame: [32, 0, 10, 12, 3, 4, 16, 16],
    anchor: [0.5, 0.5],
  })
  expect([coin.width, coin.height]).toEqual([16, 16])
  expect(piecesOf(coin)[0]).toStrictEqual({
    rect: [-5, -4, 5, 8],
    uv: [0.5, 0, 42 / 64, 12 / 32],
  })
  Object.assign(coin, { width: 32, height: 32 }) // twice the size: the trim scales with it
  expect(piecesOf(coin)[0]!.rect).toStrictEqual([-10, -8, 10, 16])
})

test('an animation of trimmed frames keeps its picture still: each frame lands where it sat', () => {
  const frames = [
    [0, 0, 8, 8, 4, 4, 16, 16],
    [8, 0, 12, 8, 2, 6, 16, 16],
  ] as const
  const hero = sprite(sheet, { frame: frames[0] })
  const walking = animation(hero, frames, { fps: 10 })
  expect(piecesOf(hero)[0]!.rect).toStrictEqual([4, 4, 12, 12])
  advance(walking, 100)
  expect(piecesOf(hero)[0]!.rect).toStrictEqual([2, 6, 14, 14])
})

test('grid cuts left to right, then down; a partial cell is left out', () => {
  const frames = grid({ width: 50, height: 32 }, { width: 16, height: 16 })
  expect(frames).toHaveLength(6)
  expect(frames[0]).toEqual([0, 0, 16, 16])
  expect(frames[3]).toEqual([0, 16, 16, 16])
})

test('an animation shows the frame its time falls on; it loops, or stays at the end', () => {
  const frames = grid(sheet, { width: 16, height: 16 }).slice(0, 4)
  const hero = sprite(sheet)
  const walking = animation(hero, frames, { fps: 10 })
  expect(hero.frame).toEqual(frames[0])
  advance(walking, 250)
  expect(hero.frame).toEqual(frames[2])
  advance(walking, 200)
  expect(hero.frame).toEqual(frames[0])
  const once = animation(hero, frames, { fps: 10, loop: false })
  advance(once, 10_000)
  expect(hero.frame).toEqual(frames[3])
})

test('an animation without frames is refused', () => {
  expect(() => animation(sprite(sheet), [], { fps: 8 })).toThrow(
    'island: an animation needs at least one frame',
  )
})

test('a tiling repeats one texture pixel per scene pixel, moved back by its offset', () => {
  const floor = tiling(sheet, { width: 128, height: 32, offset: [16, 0] })
  expect(piecesOf(floor)[0]!.uv).toEqual([-0.25, 0, 1.75, 1])
})

test('a nine-slice keeps its borders and stretches the middle', () => {
  const box = nineSlice(
    { width: 30, height: 30 },
    { width: 100, height: 60, borders: [10, 10, 10, 10] },
  )
  const pieces = piecesOf(box)
  const rounded = (uv: readonly number[]) =>
    uv.map((n) => Math.round(n * 1000) / 1000)
  expect(pieces).toHaveLength(9)
  expect(pieces[0]!.rect).toEqual([0, 0, 10, 10])
  expect(rounded(pieces[0]!.uv)).toEqual([0, 0, 0.333, 0.333])
  expect(pieces[4]!.rect).toEqual([10, 10, 90, 50])
  expect(pieces[8]!.rect).toEqual([90, 50, 100, 60])
  expect(rounded(pieces[8]!.uv)).toEqual([0.667, 0.667, 1, 1])
})
