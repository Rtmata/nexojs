import { expect, test } from 'bun:test'
import { readAtlas } from './atlas'
import { loadVideo } from './assets'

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
  })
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

test('a rotated frame is refused, naming it', () => {
  const json = {
    frames: { coin: { frame: { x: 0, y: 0, w: 8, h: 8 }, rotated: true } },
    meta: { image: 'a.png' },
  }
  expect(() => readAtlas(json, url)).toThrow(
    `line: ${url}'s frame "coin" is rotated; pack the atlas without rotation`,
  )
})

test('an atlas without its image or its frames says so', () => {
  expect(() => readAtlas({ frames: {} }, url)).toThrow(
    `line: ${url} names no meta.image`,
  )
  expect(() => readAtlas({ meta: { image: 'a.png' } }, url)).toThrow(
    `line: ${url} has no frames`,
  )
})

test('loadVideo outside a page (a worker) says it needs one', () => {
  expect(() =>
    loadVideo('/intro.mp4', { signal: new AbortController().signal }),
  ).toThrow(
    "line: loadVideo needs a page; /intro.mp4 can't be a video in a worker",
  )
})
