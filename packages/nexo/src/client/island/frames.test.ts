import { describe, expect, test } from 'bun:test'
import type { TextureLike } from './backend'
import { localBoundsOf } from './bounds'
import { advance, animation, grid } from './frames'
import { hitTest } from './hit-test'
import { nineSlice, sprite, tiling } from './nodes'
import { piecesOf, sizeOf, type Leaf } from './shapes'

const sheet: TextureLike = { width: 64, height: 32 }

test('a sprite draws its frame: the frame size, its part of the texture', () => {
  const coin = sprite(sheet, { frame: [32, 0, 16, 16] })
  expect(sizeOf(coin)).toEqual({ width: 16, height: 16 })
  expect(piecesOf(coin)[0]!.uv).toEqual([0.5, 0, 0.75, 0.5])
})

test("a trimmed frame: the sprite is its picture's size before trimming, its rectangle drawn where it sat", () => {
  const coin = sprite(sheet, {
    frame: [32, 0, 10, 12, 3, 4, 16, 16],
    anchor: [0.5, 0.5],
  })
  expect(sizeOf(coin)).toEqual({ width: 16, height: 16 })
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

test('before its start (a negative time), a looping animation wraps round from its end; one that stops stays on its first frame', () => {
  const frames = grid(sheet, { width: 16, height: 16 }).slice(0, 4)
  const hero = sprite(sheet)
  const looping = animation(hero, frames, { fps: 10 })
  advance(looping, -50) // half a frame before the start: the last frame
  expect(hero.frame).toEqual(frames[3])
  advance(looping, -400) // four and a half frames before: round once, the last again
  expect(hero.frame).toEqual(frames[3])
  advance(looping, -100)
  expect(hero.frame).toEqual(frames[2])
  const once = animation(hero, frames, { fps: 10, loop: false })
  advance(once, -250)
  expect(hero.frame).toEqual(frames[0])
})

test("durations give each frame its own ms, as a GIF's: it loops, or stays at the end", () => {
  const frames = grid(sheet, { width: 16, height: 16 }).slice(0, 3)
  const hero = sprite(sheet)
  const blinking = animation(hero, frames, { durations: [100, 200, 100] })
  expect(blinking).toMatchObject({ fps: null, durations: [100, 200, 100] })
  const at = (ms: number) => {
    blinking.time = 0
    advance(blinking, ms)
    return hero.frame
  }
  expect([at(0), at(99), at(100), at(299), at(300), at(399)]).toEqual([
    frames[0],
    frames[0],
    frames[1],
    frames[1],
    frames[2],
    frames[2],
  ])
  expect(at(400)).toEqual(frames[0]) // round again: the whole run is 400 ms
  const tenths = animation(hero, frames, { durations: [0.1, 0.1, 0.4] })
  advance(tenths, 0.6) // the run adds up to 0.6000000000000001: 0.6 is in it, after subtractions that round
  expect(hero.frame).toEqual(frames[2])
  expect(at(550)).toEqual(frames[1])
  const once = animation(hero, frames, {
    durations: [100, 200, 100],
    loop: false,
  })
  advance(once, 10_000)
  expect(hero.frame).toEqual(frames[2])
})

test('with durations, before its start a looping animation wraps round from its end; one that stops stays on its first frame', () => {
  const frames = grid(sheet, { width: 16, height: 16 }).slice(0, 3)
  const hero = sprite(sheet)
  const looping = animation(hero, frames, { durations: [100, 200, 100] })
  advance(looping, -50) // 350 ms into the run: the last frame
  expect(hero.frame).toEqual(frames[2])
  advance(looping, -100) // 250 ms into it: the second
  expect(hero.frame).toEqual(frames[1])
  const once = animation(hero, frames, {
    durations: [100, 200, 100],
    loop: false,
  })
  advance(once, -250)
  expect(hero.frame).toEqual(frames[0])
})

test('an animation takes fps or durations, one duration per frame, each more than 0 ms', () => {
  const frames = grid(sheet, { width: 16, height: 16 }).slice(0, 2)
  const make = (options: object) => () =>
    animation(sprite(sheet), frames, options as { fps: number })
  expect(make({ fps: 8, durations: [100, 100] })).toThrow(
    'island: an animation takes fps or durations, not both',
  )
  expect(make({})).toThrow(
    'island: an animation needs fps (frames a second) or durations (ms for each frame)',
  )
  expect(make({ durations: [100] })).toThrow(
    'island: an animation has 2 frames and 1 durations; give one duration (ms) for each frame',
  )
  const paced = animation(sprite(sheet), frames, { durations: [100, 100] })
  paced.fps = 10
  expect(() => advance(paced, 16)).toThrow(
    'island: this animation is paced by its durations; fps set on it would change nothing',
  )
  for (const wrong of [0, -10, Number.NaN, Infinity])
    expect(make({ durations: [100, wrong] })).toThrow(
      `island: a frame's duration is ms more than 0; got ${wrong}`,
    )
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

describe('a leaf follows its texture while its size is null', () => {
  const small: TextureLike = { width: 16, height: 16 }
  const big: TextureLike = { width: 40, height: 20 }
  const hit = (node: Leaf, x: number, y: number) =>
    hitTest.contains(node, hitTest.fromPointer(x, y))

  test('a new texture brings its size to the draw, the bounds and the hit', () => {
    const hero = sprite(small)
    expect(hit(hero, 30, 10)).toBe(false)
    hero.texture = big
    expect(piecesOf(hero)[0]).toStrictEqual({
      rect: [0, 0, 40, 20],
      uv: [0, 0, 1, 1],
    })
    expect(localBoundsOf(hero)).toEqual({ x: 0, y: 0, width: 40, height: 20 })
    expect(hit(hero, 30, 10)).toBe(true)
  })

  test('a width of its own stays; the null height still follows', () => {
    const hero = sprite(small, { width: 32 })
    hero.texture = big
    expect(sizeOf(hero)).toEqual({ width: 32, height: 20 })
    expect(piecesOf(hero)[0]!.rect).toEqual([0, 0, 32, 20])
  })

  test('a null frame is the whole texture, whichever it is', () => {
    const coin = sprite(sheet, { frame: [32, 0, 16, 16] })
    coin.frame = null
    expect(piecesOf(coin)[0]!.uv).toEqual([0, 0, 1, 1])
    expect(sizeOf(coin)).toEqual({ width: 64, height: 32 })
    coin.texture = big
    expect(piecesOf(coin)[0]!.rect).toEqual([0, 0, 40, 20])
  })

  test('a tiling and a nine-slice follow their texture too', () => {
    const floor = tiling(small)
    const box = nineSlice(small, { borders: [4, 4, 4, 4] })
    floor.texture = big
    box.texture = big
    expect(localBoundsOf(floor)).toEqual({ x: 0, y: 0, width: 40, height: 20 })
    expect(piecesOf(box)[8]!.rect).toEqual([36, 16, 40, 20])
  })
})
