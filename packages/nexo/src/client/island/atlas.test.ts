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
  expect(sheet).toEqual({
    image: 'http://museo.test/img/hero.png',
    frames: { walk_0: [0, 0, 16, 16] },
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

test('a rotated frame is refused, naming it', () => {
  const json = {
    frames: { coin: { frame: { x: 0, y: 0, w: 8, h: 8 }, rotated: true } },
    meta: { image: 'a.png' },
  }
  expect(() => readAtlas(json, url)).toThrow(
    `island: ${url}'s frame "coin" is rotated; pack the atlas without rotation`,
  )
})

test('an atlas without its image or its frames says so', () => {
  expect(() => readAtlas({ frames: {} }, url)).toThrow(
    `island: ${url} names no meta.image`,
  )
  expect(() => readAtlas({ meta: { image: 'a.png' } }, url)).toThrow(
    `island: ${url} has no frames`,
  )
})

test('loadVideo outside a page (a worker) says it needs one', () => {
  expect(() =>
    loadVideo('/intro.mp4', { signal: new AbortController().signal }),
  ).toThrow(
    "island: loadVideo needs a page; /intro.mp4 can't be a video in a worker",
  )
})
