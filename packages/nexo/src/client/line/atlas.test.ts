import { expect, test } from 'bun:test'
import { readAtlas } from './atlas'

const url = 'http://museo.test/img/sheets/hero.json'

test('frames by name (the hash form), the image against the file', () => {
  const sheet = readAtlas(
    {
      frames: { walk_0: { frame: { x: 0, y: 0, w: 16, h: 16 } } },
      meta: { image: '../hero.png' },
    },
    url,
  )
  expect(sheet).toStrictEqual({
    image: 'http://museo.test/img/hero.png',
    frames: { walk_0: [0, 0, 16, 16] },
    animations: {},
    durations: {},
    resolution: 1,
  })
})

test("meta.scale (TexturePacker writes it as a string) is the atlas's resolution; its frames stay in the image's pixels", () => {
  const frames = { walk_0: { frame: { x: 0, y: 0, w: 8, h: 8 } } }
  const half = readAtlas(
    { frames, meta: { image: 'a.png', scale: '0.5' } },
    url,
  )
  expect(half.resolution).toBe(0.5)
  expect(half.frames).toStrictEqual({ walk_0: [0, 0, 8, 8] })
  const double = readAtlas({ frames, meta: { image: 'a.png', scale: 2 } }, url)
  expect(double.resolution).toBe(2)
  for (const scale of ['half', '0', -1, 'Infinity'])
    expect(() =>
      readAtlas({ frames, meta: { image: 'a.png', scale } }, url),
    ).toThrow(
      `line: ${url}'s meta.scale is ${JSON.stringify(scale)}; it's a number above 0 (TexturePacker writes "0.5" for a half-size sheet), or left out for 1`,
    )
})

test("each frame's ms (Aseprite's duration) by its name; a frame without one has none", () => {
  const sheet = readAtlas(
    {
      frames: {
        'digit 0.ase': { frame: { x: 0, y: 0, w: 8, h: 8 }, duration: 100 },
        'digit 1.ase': { frame: { x: 8, y: 0, w: 8, h: 8 }, duration: 250 },
        still: { frame: { x: 16, y: 0, w: 8, h: 8 } },
      },
      meta: { image: 'digits.png' },
    },
    url,
  )
  expect(sheet.durations).toStrictEqual({
    'digit 0.ase': 100,
    'digit 1.ase': 250,
  })
})

test("a frame's duration that isn't ms above 0 is refused, naming the file and the frame", () => {
  const meta = { image: 'a.png' }
  for (const duration of ['100', null, 0]) {
    const frames = { a: { frame: { x: 0, y: 0, w: 4, h: 4 }, duration } }
    expect(() => readAtlas({ frames, meta }, url)).toThrow(
      `line: ${url}'s frame "a" has duration ${JSON.stringify(duration)}; it's a number of ms above 0`,
    )
  }
})

test('frames as a list with filename (the array form)', () => {
  const sheet = readAtlas(
    {
      frames: [{ filename: 'jump', frame: { x: 16, y: 0, w: 16, h: 32 } }],
      meta: { image: 'hero.png' },
    },
    url,
  )
  expect(sheet.frames).toEqual({ jump: [16, 0, 16, 32] })
})

test('a trimmed frame keeps where it sat and its size before trimming; an untrimmed one is its rectangle', () => {
  const sheet = readAtlas(
    {
      frames: {
        run_0: {
          frame: { x: 0, y: 0, w: 10, h: 12 },
          trimmed: true,
          spriteSourceSize: { x: 3, y: 4, w: 10, h: 12 },
          sourceSize: { w: 16, h: 16 },
        },
        run_1: {
          frame: { x: 10, y: 0, w: 16, h: 16 },
          trimmed: false,
          spriteSourceSize: { x: 0, y: 0, w: 16, h: 16 },
          sourceSize: { w: 16, h: 16 },
        },
      },
      meta: { image: 'hero.png' },
    },
    url,
  )
  expect(sheet.frames).toStrictEqual({
    run_0: [0, 0, 10, 12, 3, 4, 16, 16],
    run_1: [10, 0, 16, 16],
  })
  const bare = {
    frames: { a: { frame: { x: 0, y: 0, w: 4, h: 4 }, trimmed: true } },
    meta: { image: 'a.png' },
  }
  expect(() => readAtlas(bare, url)).toThrow(
    `line: ${url}'s frame "a" is trimmed but has no spriteSourceSize or sourceSize; export the atlas again`,
  )
})

test('animations are lists of frames in their order; a name that is no frame is refused', () => {
  const frames = {
    walk_0: { frame: { x: 0, y: 0, w: 8, h: 8 } },
    walk_1: { frame: { x: 8, y: 0, w: 8, h: 8 } },
  }
  const sheet = readAtlas(
    {
      frames,
      animations: { walk: ['walk_1', 'walk_0', 'walk_1'] },
      meta: { image: 'hero.png' },
    },
    url,
  )
  expect(sheet.animations).toStrictEqual({
    walk: [
      [8, 0, 8, 8],
      [0, 0, 8, 8],
      [8, 0, 8, 8],
    ],
  })
  const wrong = {
    frames,
    animations: { jump: ['jump_0'] },
    meta: { image: 'a.png' },
  }
  expect(() => readAtlas(wrong, url)).toThrow(
    `line: ${url}'s animation "jump" names the frame "jump_0", which it doesn't have`,
  )
})

test("a rotated frame, its sides swapped in the image, is read as Pixi's Spritesheet reads it: turn 2", () => {
  const sheet = readAtlas(
    {
      frames: {
        coin: { frame: { x: 4, y: 0, w: 8, h: 6 }, rotated: true },
        gem: {
          frame: { x: 12, y: 0, w: 10, h: 12 },
          rotated: true,
          trimmed: true,
          spriteSourceSize: { x: 3, y: 4, w: 10, h: 12 },
          sourceSize: { w: 16, h: 16 },
        },
      },
      meta: { image: 'a.png' },
    },
    url,
  )
  expect(sheet.frames).toStrictEqual({
    coin: [4, 0, 6, 8, 0, 0, 8, 6, 2],
    gem: [12, 0, 12, 10, 3, 4, 16, 16, 2],
  })
})

test('an atlas without its image or its frames says so', () => {
  expect(() => readAtlas({ frames: {} }, url)).toThrow(
    `line: ${url} names no meta.image`,
  )
  expect(() => readAtlas({ meta: { image: 'a.png' } }, url)).toThrow(
    `line: ${url} has no frames`,
  )
})

test('a frame list without names, a name twice or a frame without its rectangle is refused, naming the file and the frame', () => {
  const meta = { image: 'a.png' }
  const rect = { frame: { x: 0, y: 0, w: 4, h: 4 } }
  expect(() => readAtlas({ frames: [rect, rect], meta }, url)).toThrow(
    `line: ${url}'s frame 0 has no filename`,
  )
  const twice = [
    { filename: 'a', ...rect },
    { filename: 'a', ...rect },
  ]
  expect(() => readAtlas({ frames: twice, meta }, url)).toThrow(
    `line: ${url} names the frame "a" twice`,
  )
  expect(() => readAtlas({ frames: { a: {} }, meta }, url)).toThrow(
    `line: ${url}'s frame "a" has no "frame" rectangle ({ x, y, w, h })`,
  )
})

test("a frame's rectangle, or a trimmed one's place and size, that isn't numbers is refused, naming the file, the frame and the field", () => {
  const meta = { image: 'a.png' }
  const text = { a: { frame: { x: '0', y: 0, w: 4, h: 4 } } }
  expect(() => readAtlas({ frames: text, meta }, url)).toThrow(
    `line: ${url}'s frame "a" has frame.x "0"; it's a number of pixels`,
  )
  const trimmed = {
    a: {
      frame: { x: 0, y: 0, w: 4, h: 4 },
      trimmed: true,
      spriteSourceSize: { x: 1, y: 1 },
      sourceSize: { w: 8 },
    },
  }
  expect(() => readAtlas({ frames: trimmed, meta }, url)).toThrow(
    `line: ${url}'s frame "a" has sourceSize.h undefined; it's a number of pixels`,
  )
})

test('an animation named __proto__ is kept as any other, from the JSON as it is parsed', () => {
  const sheet = readAtlas(
    JSON.parse(
      '{"frames":{"a":{"frame":{"x":0,"y":0,"w":4,"h":4}}},"animations":{"__proto__":["a"],"walk":["a"]},"meta":{"image":"a.png"}}',
    ),
    url,
  )
  expect(Object.getPrototypeOf(sheet.animations)).toBe(Object.prototype)
  expect(Object.entries(sheet.animations)).toStrictEqual([
    ['__proto__', [[0, 0, 4, 4]]],
    ['walk', [[0, 0, 4, 4]]],
  ])
})

test('a frame name that every object answers to (constructor) is no frame', () => {
  const frames = { a: { frame: { x: 0, y: 0, w: 4, h: 4 } } }
  const animations = { walk: ['constructor'] }
  expect(() =>
    readAtlas({ frames, animations, meta: { image: 'a.png' } }, url),
  ).toThrow(
    `line: ${url}'s animation "walk" names the frame "constructor", which it doesn't have`,
  )
})

test('an animation that is not a list of frame names is refused, naming it', () => {
  const frames = { a: { frame: { x: 0, y: 0, w: 4, h: 4 } } }
  const animations = { walk: 'a' }
  expect(() =>
    readAtlas({ frames, animations, meta: { image: 'a.png' } }, url),
  ).toThrow(`line: ${url}'s animation "walk" is not a list of frame names`)
})
