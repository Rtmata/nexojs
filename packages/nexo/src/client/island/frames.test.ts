import { describe, expect, test } from 'bun:test'
import type { TextureLike } from './backend'
import { localBoundsOf } from './bounds'
import { advance, animation, grid } from './frames'
import { hitTest } from './hit-test'
import { nineSlice, sprite, tiling } from './nodes'
import { framedTilingOf, piecesOf, sizeOf, type Leaf } from './shapes'

const sheet: TextureLike = { width: 64, height: 32 }

test('a sprite draws its frame: the frame size, its part of the texture', () => {
  const coin = sprite(sheet, { frame: [32, 0, 16, 16] })
  expect(sizeOf(coin)).toEqual({ width: 16, height: 16 })
  expect(piecesOf(coin)[0]!.uv).toEqual([0.5, 0, 0.75, 0, 0.75, 0.5, 0.5, 0.5])
})

test("a turned frame's corners read its rectangle as Pixi's Texture.updateUvs reads it, for each of groupD8's 16 turns", () => {
  // Pixi's uvs for the frame (16, 8, 16, 8) of a 64 × 32 texture with
  // `rotate` 0 to 15, in texture pixels: top-left, top-right,
  // bottom-right, bottom-left
  const pixi = [
    [16, 8, 32, 8, 32, 16, 16, 16],
    [24, 8, 32, 12, 24, 16, 16, 12],
    [32, 8, 32, 16, 16, 16, 16, 8],
    [32, 12, 24, 16, 16, 12, 24, 8],
    [32, 16, 16, 16, 16, 8, 32, 8],
    [24, 16, 16, 12, 24, 8, 32, 12],
    [16, 16, 16, 8, 32, 8, 32, 16],
    [16, 12, 24, 8, 32, 12, 24, 16],
    [16, 16, 32, 16, 32, 8, 16, 8],
    [16, 12, 24, 16, 32, 12, 24, 8],
    [16, 8, 16, 16, 32, 16, 32, 8],
    [24, 8, 16, 12, 24, 16, 32, 12],
    [32, 8, 16, 8, 16, 16, 32, 16],
    [32, 12, 24, 8, 16, 12, 24, 16],
    [32, 16, 32, 8, 16, 8, 16, 16],
    [24, 16, 32, 12, 24, 8, 16, 12],
  ]
  pixi.forEach((expected, turn) => {
    const coin = sprite(sheet, { frame: [16, 8, 16, 8, 0, 0, 16, 8, turn] })
    const inPixels = piecesOf(coin)[0]!.uv.map((n, i) => n * (i % 2 ? 32 : 64))
    expect(inPixels).toEqual(expected)
  })
})

test("a turn that isn't one of groupD8's 16 throws, instead of drawing nothing", () => {
  for (const turn of [16, -1, 2.5]) {
    const coin = sprite(sheet, { frame: [0, 0, 8, 8, 0, 0, 8, 8, turn] })
    expect(() => piecesOf(coin)).toThrow(
      `island: a frame's turn is one of groupD8's, a whole number from 0 to 15; got ${turn}`,
    )
  }
})

test("a quarter turn's rectangle lies on its side in the texture: drawn upright, its sides swap, as Pixi's updateQuadBounds", () => {
  const coin = sprite(sheet, { frame: [16, 8, 16, 8, 0, 0, 8, 16, 2] })
  expect(sizeOf(coin)).toEqual({ width: 8, height: 16 })
  expect(piecesOf(coin)[0]!.rect).toStrictEqual([0, 0, 8, 16])
  // trimmed too: the rectangle sat 2, 1 into a 12 × 20 picture, upright
  coin.frame = [16, 8, 16, 8, 2, 1, 12, 20, 6]
  expect(sizeOf(coin)).toEqual({ width: 12, height: 20 })
  expect(piecesOf(coin)[0]!.rect).toStrictEqual([2, 1, 10, 17])
  // a half turn and a 45° one keep their sides
  coin.frame = [16, 8, 16, 8, 0, 0, 16, 8, 4]
  expect(piecesOf(coin)[0]!.rect).toStrictEqual([0, 0, 16, 8])
  coin.frame = [16, 8, 16, 8, 0, 0, 16, 8, 1]
  expect(piecesOf(coin)[0]!.rect).toStrictEqual([0, 0, 16, 8])
})

test("a trimmed frame: the sprite is its picture's size before trimming, its rectangle drawn where it sat", () => {
  const coin = sprite(sheet, {
    frame: [32, 0, 10, 12, 3, 4, 16, 16],
    anchor: [0.5, 0.5],
  })
  expect(sizeOf(coin)).toEqual({ width: 16, height: 16 })
  expect(piecesOf(coin)[0]).toStrictEqual({
    rect: [-5, -4, 5, 8],
    uv: [0.5, 0, 42 / 64, 0, 42 / 64, 12 / 32, 0.5, 12 / 32],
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
  expect(hero.frame).toEqual(frames[0]!)
  advance(walking, 250)
  expect(hero.frame).toEqual(frames[2]!)
  advance(walking, 200)
  expect(hero.frame).toEqual(frames[0]!)
  const once = animation(hero, frames, { fps: 10, loop: false })
  advance(once, 10_000)
  expect(hero.frame).toEqual(frames[3]!)
})

test("a time on a frame's start shows that frame, though 1000 / fps isn't exact", () => {
  const frames = grid(sheet, { width: 1, height: 1 }).slice(0, 200)
  const hero = sprite(sheet)
  const playing = animation(hero, frames, { fps: 60 })
  for (const k of [31, 62, 65, 124]) {
    playing.time = 0
    advance(playing, (k * 1000) / 60)
    expect(hero.frame).toEqual(frames[k]!)
  }
  for (let k = 0; k < 100; k++) {
    playing.time = 0
    advance(playing, (k * 1000) / 60)
    advance(playing, 1000)
    expect(hero.frame).toEqual(frames[k + 60]!)
  }
})

test('before its start (a negative time), a looping animation wraps round from its end; one that stops stays on its first frame', () => {
  const frames = grid(sheet, { width: 16, height: 16 }).slice(0, 4)
  const hero = sprite(sheet)
  const looping = animation(hero, frames, { fps: 10 })
  advance(looping, -50) // half a frame before the start: the last frame
  expect(hero.frame).toEqual(frames[3]!)
  advance(looping, -400) // four and a half frames before: round once, the last again
  expect(hero.frame).toEqual(frames[3]!)
  advance(looping, -100)
  expect(hero.frame).toEqual(frames[2]!)
  const once = animation(hero, frames, { fps: 10, loop: false })
  advance(once, -250)
  expect(hero.frame).toEqual(frames[0]!)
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
    frames[0]!,
    frames[0]!,
    frames[1]!,
    frames[1]!,
    frames[2]!,
    frames[2]!,
  ])
  expect(at(400)).toEqual(frames[0]!) // round again: the whole run is 400 ms
  const tenths = animation(hero, frames, { durations: [0.1, 0.1, 0.4] })
  advance(tenths, 0.6) // the run adds up to 0.6000000000000001: 0.6 is in it, after subtractions that round
  expect(hero.frame).toEqual(frames[2]!)
  expect(at(550)).toEqual(frames[1]!)
  const once = animation(hero, frames, {
    durations: [100, 200, 100],
    loop: false,
  })
  advance(once, 10_000)
  expect(hero.frame).toEqual(frames[2]!)
})

test('with durations, before its start a looping animation wraps round from its end; one that stops stays on its first frame', () => {
  const frames = grid(sheet, { width: 16, height: 16 }).slice(0, 3)
  const hero = sprite(sheet)
  const looping = animation(hero, frames, { durations: [100, 200, 100] })
  advance(looping, -50) // 350 ms into the run: the last frame
  expect(hero.frame).toEqual(frames[2]!)
  advance(looping, -100) // 250 ms into it: the second
  expect(hero.frame).toEqual(frames[1]!)
  const once = animation(hero, frames, {
    durations: [100, 200, 100],
    loop: false,
  })
  advance(once, -250)
  expect(hero.frame).toEqual(frames[0]!)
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

test('fps is frames a second, more than 0: a wrong one throws instead of showing no frame', () => {
  const frames = grid(sheet, { width: 16, height: 16 }).slice(0, 2)
  for (const fps of [0, -10, Number.NaN, Infinity])
    expect(() => animation(sprite(sheet), frames, { fps })).toThrow(
      `island: an animation's fps is frames a second, more than 0; got ${fps}`,
    )
})

test('an animation without frames is refused', () => {
  expect(() => animation(sprite(sheet), [], { fps: 8 })).toThrow(
    'island: an animation needs at least one frame',
  )
})

test('a tiling repeats one texture pixel per scene pixel, moved back by its offset', () => {
  const floor = tiling(sheet, { width: 128, height: 32, offset: [16, 0] })
  expect(piecesOf(floor)[0]!.uv).toEqual([-0.25, 0, 1.75, 0, 1.75, 1, -0.25, 1])
})

test('a tiling scales its tiles by tileScale; the offset stays in scene pixels', () => {
  const floor = tiling(sheet, {
    width: 128,
    height: 32,
    offset: [16, 0],
    tileScale: [2, 0.5],
  })
  expect(piecesOf(floor)[0]!.uv).toEqual([
    -0.125, 0, 0.875, 0, 0.875, 2, -0.125, 2,
  ])
})

test('a nine-slice smaller than its borders shrinks them, as Pixi: nothing crosses', () => {
  const box = nineSlice(
    { width: 30, height: 30 },
    { width: 10, height: 40, borders: [10, 10, 10, 10] },
  )
  const pieces = piecesOf(box)
  expect(pieces[0]!.rect).toEqual([0, 0, 5, 5])
  expect(pieces[4]!.rect).toEqual([5, 5, 5, 35])
  expect(pieces[8]!.rect).toEqual([5, 35, 10, 40])
  // the corners still read the texture's own borders
  const rounded = pieces[0]!.uv.map((n) => Math.round(n * 1000) / 1000)
  expect(rounded).toEqual([0, 0, 0.333, 0, 0.333, 0.333, 0, 0.333])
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
  expect(rounded(pieces[0]!.uv)).toEqual([
    0, 0, 0.333, 0, 0.333, 0.333, 0, 0.333,
  ])
  expect(pieces[4]!.rect).toEqual([10, 10, 90, 50])
  expect(pieces[8]!.rect).toEqual([90, 50, 100, 60])
  expect(rounded(pieces[8]!.uv)).toEqual([
    0.667, 0.667, 1, 0.667, 1, 1, 0.667, 1,
  ])
})

describe('a tiling and a nine-slice of a frame', () => {
  /** A uv list in texture pixels, for the 64 × 32 sheet. */
  const inPixels = (uv: readonly number[]) =>
    uv.map((n, i) => Math.round(n * (i % 2 ? 32 : 64) * 1e9) / 1e9)
  const trimmed = [32, 0, 10, 12, 3, 4, 16, 16] as const // 10 × 12, at 3, 4 of a 16 × 16 picture

  test('are the size of the picture before trimming, upright, in the bounds and the hit too', () => {
    expect(sizeOf(tiling(sheet, { frame: trimmed }))).toEqual({
      width: 16,
      height: 16,
    })
    expect(sizeOf(nineSlice(sheet, { frame: trimmed }))).toEqual({
      width: 16,
      height: 16,
    })
    const lying = [16, 8, 16, 8, 0, 0, 8, 16, 2] as const
    expect(sizeOf(nineSlice(sheet, { frame: lying }))).toEqual({
      width: 8,
      height: 16,
    })
    const floor = tiling(sheet, { frame: lying })
    expect(localBoundsOf(floor)).toEqual({ x: 0, y: 0, width: 8, height: 16 })
    expect(hitTest.contains(floor, hitTest.fromPointer(7, 15))).toBe(true)
    expect(hitTest.contains(floor, hitTest.fromPointer(9, 15))).toBe(false)
  })

  test("a nine-slice's cells read inside its frame", () => {
    const box = nineSlice(sheet, {
      frame: [32, 0, 16, 16],
      width: 40,
      height: 40,
      borders: [4, 4, 4, 4],
    })
    const pieces = piecesOf(box)
    expect(inPixels(pieces[0]!.uv)).toEqual([32, 0, 36, 0, 36, 4, 32, 4])
    expect(inPixels(pieces[4]!.uv)).toEqual([36, 4, 44, 4, 44, 12, 36, 12])
    expect(inPixels(pieces[8]!.uv)).toEqual([44, 12, 48, 12, 48, 16, 44, 16])
  })

  test("a nine-slice of a trimmed frame reads as Pixi's NineSliceGeometry: its uvs from the trim, what it holds filling the box", () => {
    const box = nineSlice(sheet, {
      frame: trimmed,
      width: 40,
      height: 40,
      borders: [4, 4, 4, 4],
    })
    // Pixi's uvs over the picture before trimming (trimX / originalWidth…,
    // the borders over it), then through the texture's mapCoord, which
    // takes the trim out: texture pixels from the trimmed rectangle's edges
    const [x, y, w, h, trimX, trimY, sourceW, sourceH] = trimmed
    const pixiU = [trimX, trimX + 4, trimX + w - 4, trimX + w].map(
      (u) => x + (((u / sourceW) * sourceW - trimX) / w) * w,
    )
    const pixiV = [trimY, trimY + 4, trimY + h - 4, trimY + h].map(
      (v) => y + (((v / sourceH) * sourceH - trimY) / h) * h,
    )
    const pieces = piecesOf(box)
    expect(inPixels(pieces[0]!.uv)).toEqual([
      pixiU[0]!,
      pixiV[0]!,
      pixiU[1]!,
      pixiV[0]!,
      pixiU[1]!,
      pixiV[1]!,
      pixiU[0]!,
      pixiV[1]!,
    ])
    expect(inPixels(pieces[8]!.uv)).toEqual([
      pixiU[2]!,
      pixiV[2]!,
      pixiU[3]!,
      pixiV[2]!,
      pixiU[3]!,
      pixiV[3]!,
      pixiU[2]!,
      pixiV[3]!,
    ])
    // the whole box, from 0: no see-through border left around it
    expect(pieces[0]!.rect).toEqual([0, 0, 4, 4])
    expect(pieces[8]!.rect).toEqual([36, 36, 40, 40])
  })

  test("a nine-slice of a turned frame is read upright: its outer corners read where a sprite's corners do, for each of groupD8's 16 turns", () => {
    for (let turn = 0; turn < 16; turn++) {
      const upright = (turn & 3) === 2 ? [8, 16] : [16, 8] // a quarter turn's picture stands on the rectangle's side
      const frame = [
        16,
        8,
        16,
        8,
        0,
        0,
        upright[0]!,
        upright[1]!,
        turn,
      ] as const
      const coin = piecesOf(sprite(sheet, { frame }))[0]!.uv
      const cells = piecesOf(nineSlice(sheet, { frame, borders: [2, 2, 2, 2] }))
      expect([
        ...cells[0]!.uv.slice(0, 2),
        ...cells[2]!.uv.slice(2, 4),
        ...cells[8]!.uv.slice(4, 6),
        ...cells[6]!.uv.slice(6, 8),
      ]).toEqual([...coin])
    }
  })

  test("a tiling of a frame counts its pattern in tiles of the frame's picture, moved back by its offset", () => {
    const floor = tiling(sheet, {
      frame: [32, 0, 16, 16],
      width: 64,
      height: 32,
      offset: [8, 0],
    })
    expect(piecesOf(floor)[0]!.uv).toEqual([-0.5, 0, 3.5, 0, 3.5, 2, -0.5, 2])
  })

  test('a tiling of a frame maps a point of its tile into the frame: upright, turned as a sprite reads it, trimmed', () => {
    const through = (map: readonly number[], px: number, py: number) => [
      map[0]! * px + map[2]! * py + map[4]!,
      map[1]! * px + map[3]! * py + map[5]!,
    ]
    const upright = framedTilingOf(tiling(sheet, { frame: [32, 0, 16, 16] }))
    expect(upright).toEqual({
      map: [0.25, 0, 0, 0.5, 0.5, 0],
      trim: [0, 0, 1, 1],
      frame: [0.5, 0, 0.75, 0.5],
    })
    for (let turn = 0; turn < 16; turn++) {
      const upright = (turn & 3) === 2 ? [8, 16] : [16, 8] // a quarter turn's picture stands on the rectangle's side
      const frame = [
        16,
        8,
        16,
        8,
        0,
        0,
        upright[0]!,
        upright[1]!,
        turn,
      ] as const
      const coin = piecesOf(sprite(sheet, { frame }))[0]!.uv
      const { map } = framedTilingOf(tiling(sheet, { frame }))
      const corners = [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ].flatMap(([px, py]) => through(map, px!, py!))
      expect(inPixels(corners)).toEqual(inPixels(coin))
    }
    const cut = framedTilingOf(tiling(sheet, { frame: trimmed }))
    expect(cut.trim).toEqual([3 / 16, 4 / 16, 13 / 16, 1])
    expect(
      inPixels([
        ...through(cut.map, 3 / 16, 4 / 16),
        ...through(cut.map, 13 / 16, 1),
      ]),
    ).toEqual([32, 0, 42, 12])
  })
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
      uv: [0, 0, 1, 0, 1, 1, 0, 1],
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
    expect(piecesOf(coin)[0]!.uv).toEqual([0, 0, 1, 0, 1, 1, 0, 1])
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

describe("a texture's resolution: a half-size sheet draws as its full-size twin", () => {
  // the same picture packed at full size and at half (AssetPack's @0.5x): frames in each one's own pixels
  const full: TextureLike = { width: 64, height: 32 }
  const half: TextureLike = { width: 32, height: 16, resolution: 0.5 }

  test('the whole texture, and a frame: the same size, the same rectangle, the same part of the picture', () => {
    expect(sizeOf(sprite(half))).toEqual({ width: 64, height: 32 })
    expect(piecesOf(sprite(half))).toStrictEqual(piecesOf(sprite(full)))
    const coin = sprite(full, { frame: [32, 0, 16, 16], anchor: [0.5, 1] })
    const twin = sprite(half, { frame: [16, 0, 8, 8], anchor: [0.5, 1] })
    expect(sizeOf(twin)).toEqual({ width: 16, height: 16 })
    expect(piecesOf(twin)).toStrictEqual(piecesOf(coin))
  })

  test('a trimmed frame lands where it sat, and a turned one stands upright, as in the full-size sheet', () => {
    const trimmed = sprite(full, {
      frame: [32, 0, 10, 12, 3, 4, 16, 16],
      anchor: [0.5, 0.5],
    })
    const twin = sprite(half, {
      frame: [16, 0, 5, 6, 1.5, 2, 8, 8],
      anchor: [0.5, 0.5],
    })
    expect(sizeOf(twin)).toEqual(sizeOf(trimmed))
    expect(piecesOf(twin)).toStrictEqual(piecesOf(trimmed))
    trimmed.frame = [16, 8, 16, 8, 2, 1, 12, 20, 6]
    twin.frame = [8, 4, 8, 4, 1, 0.5, 6, 10, 6]
    expect(sizeOf(twin)).toEqual({ width: 12, height: 20 })
    expect(piecesOf(twin)).toStrictEqual(piecesOf(trimmed))
  })

  test('a width of its own stays whatever the resolution', () => {
    expect(sizeOf(sprite(half, { width: 10 }))).toEqual({
      width: 10,
      height: 32,
    })
  })

  test("a tiling's tiles, and a nine-slice's borders in scene pixels, are the full-size twin's", () => {
    expect(sizeOf(tiling(half))).toEqual({ width: 64, height: 32 })
    const floor = (texture: TextureLike) =>
      tiling(texture, { width: 128, height: 32, offset: [16, 0] })
    expect(piecesOf(floor(half))).toStrictEqual(piecesOf(floor(full)))
    expect(sizeOf(nineSlice(half))).toEqual({ width: 64, height: 32 })
    const box = { width: 100, height: 60 }
    // the same borders for both, as Pixi's leftWidth…: they read each texture over its own resolution
    const framed = nineSlice(full, { ...box, borders: [10, 6, 10, 6] })
    const twin = nineSlice(half, { ...box, borders: [10, 6, 10, 6] })
    expect(piecesOf(twin)).toStrictEqual(piecesOf(framed))
  })
})
