import { describe, expect, spyOn, test } from 'bun:test'
import { boat, redirect } from '../../../shared/boat'
import { keep, type KeepOptions } from '../keep'
import { MemoryStore, type IdempotencyStore } from './store'
import { SECURE_COOKIE } from '../csrf/vocabulary'
import { KEY_HEADER, REPLAYED_HEADER } from './vocabulary'

function server(options: Omit<KeepOptions, 'router'> = {}) {
  let orders = 0
  const router = boat()
    .post('/order', async (ctx) => {
      orders++
      return new Response(`order ${orders}: ${await ctx.request.text()}`)
    })
    .post('/go', () => redirect('/thanks', 303))
    .post('/boom', () => {
      throw new Error('boom')
    })
    .post('/huge', () => new Response('x'.repeat(1_000_001)))
    .post(
      '/login',
      () => new Response('in', { headers: { 'set-cookie': 'session=a1' } }),
    )
    .get('/order', () => new Response('list'))
    .get('/list', () => new Response('list'))
  const s = keep({ router, csrf: false, ...options })
  return { s, orders: () => orders }
}

const post = (
  s: { fetch(r: Request): Promise<Response> },
  path: string,
  key: string | null,
  body = 'n=1',
  headers: Record<string, string> = {},
) =>
  s.fetch(
    new Request(`https://museo.test${path}`, {
      method: 'POST',
      headers: key ? { [KEY_HEADER]: key, ...headers } : headers,
      body,
    }),
  )

const recorded = (owner: string, answered: boolean) => ({
  owner,
  fingerprint: 'f',
  response: answered ? { status: 200, headers: [], body: null } : null,
})

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

describe('idempotency', () => {
  test('the same key again gets the first answer, and the handler ran once', async () => {
    const { s, orders } = server()
    const first = await post(s, '/order', 'k1')
    expect(await first.text()).toBe('order 1: n=1')
    expect(first.headers.get(REPLAYED_HEADER)).toBeNull()
    const again = await post(s, '/order', 'k1')
    expect(again.status).toBe(200)
    expect(await again.text()).toBe('order 1: n=1')
    expect(again.headers.get(REPLAYED_HEADER)).toBe('true')
    expect(orders()).toBe(1)
  })

  test('false turns it off, as csrf and securityHeaders', async () => {
    const { s, orders } = server({ idempotency: false })
    await post(s, '/order', 'k1')
    const again = await post(s, '/order', 'k1')
    expect(again.headers.get(REPLAYED_HEADER)).toBeNull()
    expect(orders()).toBe(2)
  })

  test('a store that fails while recording frees the key: a retry runs again', async () => {
    const store = new MemoryStore()
    let failing = true
    const set = store.set.bind(store)
    store.set = (key, recorded, ttl) => {
      if (failing && recorded.response) throw new Error('store down')
      return set(key, recorded, ttl)
    }
    const { s, orders } = server({ idempotency: { store } })
    const quiet = spyOn(console, 'error').mockImplementation(() => {})
    expect((await post(s, '/order', 'k1')).status).toBe(500)
    quiet.mockRestore()
    failing = false
    const again = await post(s, '/order', 'k1')
    expect(again.status).toBe(200)
    expect(orders()).toBe(2)
  })

  test('another key, or no key, is another order', async () => {
    const { s, orders } = server()
    await post(s, '/order', 'k1')
    await post(s, '/order', 'k2')
    await post(s, '/order', null)
    await post(s, '/order', null)
    expect(orders()).toBe(4)
  })

  test('the same key with another request is refused', async () => {
    const { s } = server()
    await post(s, '/order', 'k1', 'n=1')
    const other = await post(s, '/order', 'k1', 'n=2')
    expect(other.status).toBe(422)
    expect(await other.text()).toBe(
      'idempotency: this Idempotency-Key was already used for another request',
    )
  })

  test('the same key while the first is still being answered is refused', async () => {
    let release!: () => void
    let entered!: () => void
    const held = new Promise<void>((r) => (release = r))
    const answering = new Promise<void>((r) => (entered = r))
    const router = boat().post('/slow', async () => {
      entered()
      await held
      return new Response('done')
    })
    const s = keep({ router, csrf: false })
    const first = post(s, '/slow', 'k1')
    await answering // the first holds its key now
    const second = await post(s, '/slow', 'k1')
    expect(second.status).toBe(409)
    release()
    expect(await (await first).text()).toBe('done')
    expect(await (await post(s, '/slow', 'k1')).text()).toBe('done')
  })

  test('a redirect is replayed as a redirect', async () => {
    const { s } = server()
    await post(s, '/go', 'k1')
    const again = await post(s, '/go', 'k1')
    expect(again.status).toBe(303)
    expect(again.headers.get('location')).toBe('/thanks')
  })

  test('a recording expires', async () => {
    let clock = 0
    const store = new MemoryStore({ now: () => clock })
    const { s, orders } = server({ idempotency: { ttl: 60_000, store } })
    await post(s, '/order', 'k1')
    clock = 59_000
    await post(s, '/order', 'k1')
    expect(orders()).toBe(1)
    clock = 60_000
    await post(s, '/order', 'k1')
    expect(orders()).toBe(2)
  })

  test('a server error is not recorded: the next try runs again', async () => {
    const errors = spyOn(console, 'error').mockImplementation(() => {})
    const { s } = server()
    expect((await post(s, '/boom', 'k1')).status).toBe(500)
    const again = await post(s, '/boom', 'k1')
    expect(again.status).toBe(500)
    expect(again.headers.get(REPLAYED_HEADER)).toBeNull()
    expect(errors).toHaveBeenCalledTimes(2)
    errors.mockRestore()
  })

  test('an answer too big to keep is sent but not recorded, and said so', async () => {
    const warns = spyOn(console, 'warn').mockImplementation(() => {})
    const { s } = server()
    const r = await post(s, '/huge', 'k1')
    expect((await r.text()).length).toBe(1_000_001)
    expect(warns).toHaveBeenCalledWith(
      'keep: idempotency: the answer to key "k1" is too big to keep; a retry would run again',
    )
    expect(
      (await post(s, '/huge', 'k1')).headers.get(REPLAYED_HEADER),
    ).toBeNull()
    warns.mockRestore()
  })

  test('safe methods are never recorded, key or not', async () => {
    const { s } = server()
    const r = await s.fetch(
      new Request('https://museo.test/order', {
        headers: { [KEY_HEADER]: 'k1' },
      }),
    )
    expect(await r.text()).toBe('list')
    const again = await s.fetch(
      new Request('https://museo.test/order', {
        headers: { [KEY_HEADER]: 'k1' },
      }),
    )
    expect(again.headers.get(REPLAYED_HEADER)).toBeNull()
  })

  test('a store of your own is used as it is', async () => {
    const seen: string[] = []
    const inner = new MemoryStore()
    const store: IdempotencyStore = {
      claim: (key, recorded, ttl) => (
        seen.push(`claim ${key} ${ttl}`),
        inner.claim(key, recorded, ttl)
      ),
      get: (key) => (seen.push(`get ${key}`), inner.get(key)),
      set: (key, recorded, ttl) => (
        seen.push(`set ${key} ${ttl}`),
        inner.set(key, recorded, ttl)
      ),
      renew: (key, owner, ttl) => (
        seen.push(`renew ${key} ${ttl}`),
        inner.renew(key, owner, ttl)
      ),
      delete: (key, owner) => (
        seen.push(`delete ${key}`),
        inner.delete(key, owner)
      ),
    }
    const { s } = server({ idempotency: { store, ttl: 5000 } })
    await post(s, '/order', 'k1')
    await post(s, '/order', 'k1')
    expect(seen).toEqual([
      'claim anonymous:k1 5000',
      'set anonymous:k1 5000',
      'claim anonymous:k1 5000',
      'get anonymous:k1',
    ])
  })

  test('two tries arriving together with a store that waits (Redis-like): the handler runs once', async () => {
    const inner = new MemoryStore()
    const tick = () => new Promise((done) => setTimeout(done, 1))
    const store: IdempotencyStore = {
      claim: async (key, recorded, ttl) => (
        await tick(),
        inner.claim(key, recorded, ttl)
      ),
      get: async (key) => (await tick(), inner.get(key)),
      set: async (key, recorded, ttl) => (
        await tick(),
        inner.set(key, recorded, ttl)
      ),
      renew: async (key, owner, ttl) => (
        await tick(),
        inner.renew(key, owner, ttl)
      ),
      delete: async (key, owner) => (await tick(), inner.delete(key, owner)),
    }
    const { s, orders } = server({ idempotency: { store } })
    const answers = await Promise.all([
      post(s, '/order', 'k1'),
      post(s, '/order', 'k1'),
    ])
    expect(orders()).toBe(1)
    // the other try waits (409) or, if the first is done by then, gets its answer (200)
    for (const a of answers) expect([200, 409]).toContain(a.status)
  })
  test('a path no route answers (404, 405) is not recorded: it has no effect to repeat', async () => {
    const { s } = server()
    for (const [path, status] of [
      ['/nowhere', 404],
      ['/list', 405],
    ] as const) {
      expect((await post(s, path, 'k1')).status).toBe(status)
      const again = await post(s, path, 'k1')
      expect(again.status).toBe(status)
      expect(again.headers.get(REPLAYED_HEADER)).toBeNull()
    }
  })

  test('a request a hook answers, with no route for it, is answered once', async () => {
    let payments = 0
    const s = keep({ router: boat(), csrf: false }).use({
      onRequest: (ctx) =>
        ctx.url.pathname === '/api/pay'
          ? new Response(`paid ${++payments}`)
          : undefined,
    })
    await post(s, '/api/pay', 'k1')
    const again = await post(s, '/api/pay', 'k1')
    expect(again.headers.get(REPLAYED_HEADER)).toBe('true')
    expect(payments).toBe(1)
  })

  test('a request a hook answers with a 404, 405 or 308 of its own, with no route for it, is answered once too', async () => {
    let moves = 0
    const s = keep({ router: boat(), csrf: false }).use({
      onRequest: (ctx) =>
        ctx.url.pathname === '/api/move'
          ? Response.redirect(`https://museo.test/moved/${++moves}`, 308)
          : undefined,
    })
    await post(s, '/api/move', 'k1')
    const again = await post(s, '/api/move', 'k1')
    expect(again.headers.get(REPLAYED_HEADER)).toBe('true')
    expect(moves).toBe(1)
  })

  test("the flow's own answer for a path no route has is not recorded even when a middleware inside copies it", async () => {
    const { s, orders } = server()
    s.use({
      onResponse: (_ctx, response) => new Response(response.body, response),
    })
    expect((await post(s, '/order/', 'k1')).status).toBe(308)
    const followed = await post(s, '/order', 'k1') // the redirect followed, with the same key
    expect(followed.status).toBe(200)
    expect(orders()).toBe(1)
  })

  test('a request a middleware sends through the flow again, past a 404 to a route, is recorded by that last pass', async () => {
    const { s, orders } = server()
    s.use((handler) => async (ctx) => {
      const answer = await handler(ctx)
      if (answer.status !== 404) return answer
      const moved = new URL(ctx.url.pathname.replace('/old', ''), ctx.url)
      return handler({ ...ctx, url: moved }) // an old path, answered at its new one
    })
    expect((await post(s, '/old/order', 'k1')).status).toBe(200)
    const again = await post(s, '/old/order', 'k1')
    expect(again.headers.get(REPLAYED_HEADER)).toBe('true')
    expect(orders()).toBe(1)
  })

  test("a key sent without a client never reaches a client's answer, however it is written", async () => {
    const { s, orders } = server({
      idempotency: { scope: (ctx) => ctx.request.headers.get('x-user') },
    })
    await post(s, '/order', 'k1', 'n=1', { 'x-user': 'ana' })
    const ana = new Bun.CryptoHasher('sha256').update('ana').digest('hex')
    const other = await post(s, '/order', `${ana}:k1`)
    expect(other.headers.get(REPLAYED_HEADER)).toBeNull()
    expect(orders()).toBe(2)
  })

  test('a ttl that is not a number of milliseconds above 0 stops keep()', () => {
    const router = boat()
    for (const ttl of [0, -1, Number.NaN, Number.POSITIVE_INFINITY])
      expect(() => keep({ router, idempotency: { ttl } })).toThrow(
        `keep: idempotency: ttl takes a number of milliseconds above 0, not ${ttl}`,
      )
  })

  test('a ttl past what a timer can wait (90 days) still renews the claim only every so often', async () => {
    const store = new MemoryStore()
    let renewals = 0
    const renew = store.renew.bind(store)
    store.renew = (key, owner, ttl) => (renewals++, renew(key, owner, ttl))
    const router = boat().post('/slow', async () => {
      await sleep(30)
      return new Response('done')
    })
    const ttl = 90 * 24 * 60 * 60 * 1000
    const s = keep({ router, csrf: false, idempotency: { ttl, store } })
    await post(s, '/slow', 'k1')
    expect(renewals).toBe(0)
  })

  test('the memory store keeps at most maxEntries: the oldest answered leaves first', () => {
    const store = new MemoryStore({ maxEntries: 2 })
    for (const key of ['a', 'b', 'c']) {
      store.claim(key, recorded(key, false), 60_000)
      store.set(key, recorded(key, true), 60_000)
    }
    expect(store.get('a')).toBeUndefined()
    expect(store.get('b')).toBeDefined()
    expect(store.get('c')).toBeDefined()
  })

  test('the memory store never evicts a claim still being answered', () => {
    const store = new MemoryStore({ maxEntries: 2 })
    store.claim('running', recorded('r', false), 60_000)
    store.claim('done', recorded('d', true), 60_000)
    store.claim('new', recorded('n', false), 60_000)
    expect(store.get('running')).toBeDefined()
    expect(store.get('done')).toBeUndefined()
    expect(store.get('new')).toBeDefined()
  })

  test("a store that can't free the key keeps the first error, and says so", async () => {
    const store = new MemoryStore()
    store.delete = () => {
      throw new Error('store down')
    }
    const router = boat().post('/order', () => new Response('ordered'))
    const s = keep({ router, csrf: false, idempotency: { store } }).use(
      () => () => {
        throw new Error('middleware broke')
      },
    )
    const errors = spyOn(console, 'error').mockImplementation(() => {})
    expect((await post(s, '/order', 'k1')).status).toBe(500)
    const logged = errors.mock.calls.flat().map(String)
    errors.mockRestore()
    expect(logged).toContain('Error: middleware broke')
    expect(logged.some((line) => line.includes('k1'))).toBe(true)
    expect(logged).toContain('Error: store down')
  })

  test("different clients don't share a key: the csrf cookie, else Authorization, says whose it is", async () => {
    const { s, orders } = server()
    await post(s, '/order', 'k1', 'n=1', { cookie: `${SECURE_COOKIE}=a` })
    await post(s, '/order', 'k1', 'n=1', { cookie: `${SECURE_COOKIE}=b` })
    await post(s, '/order', 'k2', 'n=1', { authorization: 'Bearer a' })
    await post(s, '/order', 'k2', 'n=1', { authorization: 'Bearer b' })
    expect(orders()).toBe(4)
  })

  test('the same client again gets its first answer', async () => {
    const { s, orders } = server()
    const cookie = { cookie: `${SECURE_COOKIE}=a` }
    await post(s, '/order', 'k1', 'n=1', cookie)
    const again = await post(s, '/order', 'k1', 'n=1', cookie)
    expect(again.headers.get(REPLAYED_HEADER)).toBe('true')
    expect(orders()).toBe(1)
  })

  test('scope(ctx) says whose a key is', async () => {
    const { s, orders } = server({
      idempotency: { scope: (ctx) => ctx.request.headers.get('x-user') },
    })
    await post(s, '/order', 'k1', 'n=1', { 'x-user': 'ana' })
    await post(s, '/order', 'k1', 'n=1', { 'x-user': 'luis' })
    await post(s, '/order', 'k1', 'n=1', { 'x-user': 'ana' })
    expect(orders()).toBe(2)
  })

  test('with nobody to tell clients apart, a recorded Set-Cookie is never replayed', async () => {
    const { s } = server()
    expect((await post(s, '/login', 'k1')).headers.get('set-cookie')).toBe(
      'session=a1',
    )
    const again = await post(s, '/login', 'k1')
    expect(again.headers.get(REPLAYED_HEADER)).toBe('true')
    expect(again.headers.get('set-cookie')).toBeNull()
  })

  test('an answer past the cap reaches the client as it streams, not after its end', async () => {
    let release!: () => void
    const held = new Promise<void>((r) => (release = r))
    const router = boat().post(
      '/big',
      () =>
        new Response(
          new ReadableStream({
            async start(controller) {
              controller.enqueue(new Uint8Array(1_000_001))
              await held
              controller.close()
            },
          }),
        ),
    )
    const s = keep({ router, csrf: false })
    const warns = spyOn(console, 'warn').mockImplementation(() => {})
    const first = await Promise.race([
      post(s, '/big', 'k1'),
      sleep(500).then(() => 'still waiting'),
    ])
    release()
    warns.mockRestore()
    expect(first).toBeInstanceOf(Response)
    expect((await (first as Response).arrayBuffer()).byteLength).toBe(1_000_001)
  })

  test('a stream of events is sent as it comes and never recorded', async () => {
    let release!: () => void
    const held = new Promise<void>((r) => (release = r))
    let runs = 0
    const router = boat().post('/events', () => {
      runs++
      return new Response(
        new ReadableStream({
          async start(controller) {
            controller.enqueue(new TextEncoder().encode('data: 1\n\n'))
            await held
            controller.close()
          },
        }),
        { headers: { 'content-type': 'text/event-stream' } },
      )
    })
    const s = keep({ router, csrf: false })
    const first = await Promise.race([
      post(s, '/events', 'k1'),
      sleep(500).then(() => 'still waiting'),
    ])
    release()
    expect(first).toBeInstanceOf(Response)
    await (first as Response).text()
    const again = await post(s, '/events', 'k1')
    expect(again.headers.get(REPLAYED_HEADER)).toBeNull()
    await again.text()
    expect(runs).toBe(2)
  })

  test('a claim outlives its ttl while its handler still runs', async () => {
    let release!: () => void
    const held = new Promise<void>((r) => (release = r))
    let runs = 0
    const router = boat().post('/slow', async () => {
      runs++
      if (runs === 1) await held
      return new Response(`done ${runs}`)
    })
    const s = keep({ router, csrf: false, idempotency: { ttl: 40 } })
    const warns = spyOn(console, 'warn').mockImplementation(() => {})
    const first = post(s, '/slow', 'k1')
    await sleep(120)
    const second = await post(s, '/slow', 'k1')
    release()
    await first
    warns.mockRestore()
    expect(second.status).toBe(409)
    expect(runs).toBe(1)
  })

  test("the memory store lets only a claim's owner record, renew or free it", () => {
    let clock = 0
    const store = new MemoryStore({ now: () => clock })
    store.claim('k', recorded('first', false), 1000)
    clock = 1000 // the first claim expired; a second try took the key
    store.claim('k', recorded('second', false), 1000)
    store.set('k', recorded('first', true), 1000)
    store.renew('k', 'first', 5000)
    store.delete('k', 'first')
    expect(store.get('k')).toEqual(recorded('second', false))
    clock = 2000
    expect(store.get('k')).toBeUndefined()
  })

  test('an answer that took longer than ttl is said', async () => {
    const router = boat().post('/slow', async () => {
      await sleep(80)
      return new Response('done')
    })
    const s = keep({ router, csrf: false, idempotency: { ttl: 30 } })
    const warns = spyOn(console, 'warn').mockImplementation(() => {})
    await post(s, '/slow', 'k1')
    const said = warns.mock.calls.flat().map(String)
    warns.mockRestore()
    expect(
      said.some((line) =>
        line.startsWith('keep: idempotency: the answer to key "k1" took'),
      ),
    ).toBe(true)
  })
})
