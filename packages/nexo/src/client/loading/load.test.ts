import { afterAll, expect, test } from 'bun:test'
import { fetched, rejectOnAbort, throughCache, type Fetching } from './load'

const life = { signal: new AbortController().signal }
const cacheOf = (signal = life.signal) => ({
  signal,
  entries: new Map<string, Promise<unknown>>(),
})

/** A loading that gives `value` when `finish` is called, or fails with `fail`, and keeps what it was given. */
function later<T>(value: T) {
  let finish = () => {}
  let fail = () => {}
  const got: Fetching[] = []
  const make = (fetching: Fetching) => {
    got.push(fetching)
    return new Promise<T>((resolve, reject) => {
      finish = () => resolve(value)
      fail = () => reject(new Error('down'))
    })
  }
  return { make, got, finish: () => finish(), fail: () => fail() }
}

test('without a cache, the loading lives by the caller’s signal, with its priority', async () => {
  const one = later(1)
  const loading = throughCache('k', { ...life, priority: 'low' }, one.make)
  one.finish()
  expect(await loading).toBe(1)
  expect(one.got).toStrictEqual([{ signal: life.signal, priority: 'low' }])
})

test('with a cache, one key is one loading, living by the cache’s signal', async () => {
  const cache = cacheOf(new AbortController().signal)
  const one = later('a')
  const first = throughCache('k', { ...life, cache }, one.make)
  const second = throughCache('k', { ...life, cache }, one.make)
  one.finish()
  expect(await first).toBe('a')
  expect(await second).toBe('a')
  expect(one.got).toStrictEqual([{ signal: cache.signal, priority: undefined }])
})

test('a loading that fails is forgotten: the next one asks again', async () => {
  const cache = cacheOf()
  const one = later('a')
  const failing = throughCache('k', { ...life, cache }, one.make)
  one.fail()
  await expect(failing).rejects.toThrow('down')
  expect(cache.entries.has('k')).toBe(false)
  const again = throughCache('k', { ...life, cache }, one.make)
  one.finish()
  expect(await again).toBe('a')
  expect(one.got).toHaveLength(2)
})

test('a caller’s abort rejects its own wait; the loading goes on for the others', async () => {
  const cache = cacheOf()
  const one = later('a')
  const leaving = new AbortController()
  const gone = throughCache('k', { signal: leaving.signal, cache }, one.make)
  const staying = throughCache('k', { ...life, cache }, one.make)
  leaving.abort(new Error('left'))
  await expect(gone).rejects.toThrow('left')
  one.finish()
  expect(await staying).toBe('a')
})

test('rejectOnAbort: an aborted signal rejects at once, with its reason', async () => {
  const stop = new AbortController()
  stop.abort(new Error('already'))
  await expect(
    rejectOnAbort(new Promise(() => {}), stop.signal),
  ).rejects.toThrow('already')
})

test('rejectOnAbort: the shared result when it comes first', async () => {
  expect(await rejectOnAbort(Promise.resolve(3), life.signal)).toBe(3)
})

test('rejectOnAbort: once the shared result is in, the caller’s signal keeps no listener of it', async () => {
  const signal = new AbortController().signal
  let listeners = 0
  const add = signal.addEventListener.bind(signal)
  const remove = signal.removeEventListener.bind(signal)
  signal.addEventListener = (...args: Parameters<typeof add>) => {
    listeners++
    add(...args)
  }
  signal.removeEventListener = (...args: Parameters<typeof remove>) => {
    listeners--
    remove(...args)
  }
  await rejectOnAbort(Promise.resolve(1), signal)
  await rejectOnAbort(Promise.reject(new Error('down')), signal).catch(() => {})
  expect(listeners).toBe(0)
})

const server = Bun.serve({
  port: 0,
  fetch: (request) =>
    new URL(request.url).pathname === '/here'
      ? new Response('ok')
      : new Response('', { status: 404 }),
})
afterAll(() => server.stop(true))

test('fetched gives the response when it is ok', async () => {
  const response = await fetched('line', `${server.url}here`, life)
  expect(await response.text()).toBe('ok')
})

test('fetched: a status that isn’t ok says what answered, after the module’s name', async () => {
  const url = `${server.url}missing`
  await expect(fetched('jungle', url, life)).rejects.toThrow(
    `jungle: ${url} answered 404`,
  )
})

test('fetched: a network failure says the URL couldn’t load, after the module’s name, the failure as its cause', async () => {
  const url = 'http://127.0.0.1:1/nowhere'
  const failure = await fetched('line', url, life).catch((error) => error)
  expect(failure.message).toStartWith(`line: ${url} couldn't load: `)
  expect(failure.cause).toBeInstanceOf(Error)
})

test('fetched: an abort rejects with the signal’s reason, not a load error', async () => {
  const stop = new AbortController()
  stop.abort(new Error('gave up'))
  await expect(fetched('line', `${server.url}here`, stop)).rejects.toThrow(
    'gave up',
  )
})
