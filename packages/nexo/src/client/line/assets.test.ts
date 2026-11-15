import { expect, test } from 'bun:test'
import { assets, loadBundle, type BundleLoadOptions } from './assets'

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

test('the first loading that fails rejects the bundle', async () => {
  const cache = assets(life)
  const failing = () => Promise.reject(new Error('line: /a.png answered 404'))
  await expect(
    loadBundle({ a: failing, b: later(1).load }, { ...life, cache }),
  ).rejects.toThrow('line: /a.png answered 404')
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
