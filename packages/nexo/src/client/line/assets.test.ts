import { expect, test } from 'bun:test'
import {
  assets,
  loadAtlas,
  loadBundle,
  loadImage,
  sizeFor,
  type BundleLoadOptions,
} from './assets'

const life = { signal: new AbortController().signal }

/** A loading that gives `value` when `finish` is called, and keeps the options it got. */
function later<T>(value: T) {
  let finish = () => {}
  const got: BundleLoadOptions[] = []
  const load = (options: BundleLoadOptions) => {
    got.push(options)
    return new Promise<T>((resolve) => (finish = () => resolve(value)))
  }
  return { load, got, finish: () => finish() }
}

test('a bundle gives each name its value, typed per name; progress counts each one as it finishes', async () => {
  const cache = assets(life)
  const [tiles, hero] = [later(42), later('hero')]
  const progress: number[] = []
  const bundle = loadBundle(
    { tiles: tiles.load, hero: hero.load },
    { ...life, cache, onProgress: (done) => progress.push(done) },
  )
  hero.finish()
  await Promise.resolve()
  tiles.finish()
  const loaded = await bundle
  expect(loaded).toStrictEqual({ tiles: 42, hero: 'hero' })
  expect(progress).toEqual([0.5, 1])
  expect(tiles.got).toStrictEqual([{ signal: life.signal, cache }])
  const count: number = loaded.tiles
  // @ts-expect-error: hero is a string, typed as its loading gives it
  const wrong: number = loaded.hero
  expect([count, wrong as unknown]).toEqual([42, 'hero'])
})

test("a bundle's priority reaches every loading, for one loaded in the background", async () => {
  const cache = assets(life)
  const tiles = later(1)
  const bundle = loadBundle(
    { tiles: tiles.load },
    { ...life, cache, priority: 'low' },
  )
  tiles.finish()
  await bundle
  expect(tiles.got).toStrictEqual([
    { signal: life.signal, cache, priority: 'low' },
  ])
})

test('the first loading that fails rejects the bundle', async () => {
  const cache = assets(life)
  const failing = () => Promise.reject(new Error('line: /a.png answered 404'))
  await expect(
    loadBundle({ a: failing, b: later(1).load }, { ...life, cache }),
  ).rejects.toThrow('line: /a.png answered 404')
})

test('a loading that failed is forgotten: the next one through the same cache fetches again, as Pixi', async () => {
  const cache = assets(life)
  const asked: string[] = []
  const real = globalThis.fetch
  globalThis.fetch = (async (url: string) => {
    asked.push(url)
    return new Response('', { status: 404 })
  }) as unknown as typeof fetch
  try {
    for (const _ of [1, 2])
      await expect(loadImage('/a.png', { ...life, cache })).rejects.toThrow(
        'line: /a.png answered 404',
      )
  } finally {
    globalThis.fetch = real
  }
  expect(asked).toEqual(['/a.png', '/a.png'])
})

test("a loading's priority goes to fetch, for the image an atlas names too; left out, fetch gets none", async () => {
  const asked: [string, RequestInit | undefined][] = []
  const real = globalThis.fetch
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    asked.push([url, init])
    if (!url.endsWith('.json')) return new Response('', { status: 404 })
    const sheet = Response.json({ frames: {}, meta: { image: 'hero.png' } })
    return Object.defineProperty(sheet, 'url', { value: url }) // a made Response has no url: the image resolves against it
  }) as unknown as typeof fetch
  try {
    const low = { ...life, priority: 'low' } as const
    await expect(loadImage('/a.png', low)).rejects.toThrow()
    await expect(loadAtlas('http://x.test/hero.json', low)).rejects.toThrow()
    await expect(loadImage('/b.png', life)).rejects.toThrow()
  } finally {
    globalThis.fetch = real
  }
  expect(asked.map(([url, init]) => [url, init?.priority])).toEqual([
    ['/a.png', 'low'],
    ['http://x.test/hero.json', 'low'],
    ['http://x.test/hero.png', 'low'],
    ['/b.png', undefined],
  ])
})

test('an empty manifest is an empty bundle, with no progress', async () => {
  const progress: number[] = []
  const bundle = await loadBundle(
    {},
    { ...life, cache: assets(life), onProgress: (d) => progress.push(d) },
  )
  expect(bundle).toStrictEqual({})
  expect(progress).toEqual([])
})

test("an image's size: its own when none is asked; one side asked keeps its shape; both asked are as asked", () => {
  const own = { width: 40, height: 20 }
  expect(sizeFor(own, {})).toEqual({
    width: 40,
    height: 20,
    resolution: undefined,
  })
  expect(sizeFor(own, { width: 10 })).toEqual({
    width: 10,
    height: 5,
    resolution: undefined,
  })
  expect(sizeFor(own, { height: 10, resolution: 2 })).toEqual({
    width: 20,
    height: 10,
    resolution: 2,
  })
  expect(sizeFor(own, { width: 1, height: 1 })).toEqual({
    width: 1,
    height: 1,
    resolution: undefined,
  })
})
