import { describe, expect, spyOn, test } from 'bun:test'
import { boat } from '../../shared/boat'
import type { Behind } from './behind'
import { keep, type KeepOptions } from './keep'

/** A server listening on a free port with these listen options; the "listening" line stays quiet. */
async function listening(
  options: KeepOptions,
  listen: Parameters<ReturnType<typeof keep>['listen']>[1],
) {
  const log = spyOn(console, 'log').mockImplementation(() => {})
  try {
    return await keep(options).listen(0, listen)
  } finally {
    log.mockRestore()
  }
}

/** Answers with its URL; reads the csrf token, as a page with a form, so the cookie is sent. */
const echoUrl = boat().get('/where', (ctx) => {
  ctx.csrf?.token
  return new Response(ctx.url.href)
})

describe('listen({ behind })', () => {
  test('with an origin, ctx.url is the public URL; https brings the __Host- cookie and HSTS', async () => {
    const server = await listening(
      { router: echoUrl },
      { behind: { origin: 'https://museo.mx' } },
    )
    const response = await server.fetch(
      new Request('http://127.0.0.1:3000/where?q=1'),
    )
    expect(await response.text()).toBe('https://museo.mx/where?q=1')
    expect(response.headers.get('set-cookie')).toStartWith('__Host-')
    expect(response.headers.get('strict-transport-security')).not.toBeNull()
    await server.stop()
  })

  test('with headers, ctx.url takes the protocol and host from them; without behind they are ignored', async () => {
    const forwarded = {
      'x-forwarded-proto': 'https',
      'x-forwarded-host': 'museo.mx',
    }
    const request = () =>
      new Request('http://127.0.0.1:3000/where', { headers: forwarded })
    const plain = keep({ router: echoUrl })
    expect(await (await plain.fetch(request())).text()).toBe(
      'http://127.0.0.1:3000/where',
    )
    const server = await listening(
      { router: echoUrl },
      {
        behind: {
          protocolHeader: 'x-forwarded-proto',
          hostHeader: 'x-forwarded-host',
        },
      },
    )
    expect(await (await server.fetch(request())).text()).toBe(
      'https://museo.mx/where',
    )
    await server.stop()
  })

  test('csrf compares the Origin with the public URL', async () => {
    const router = boat().post('/order', () => new Response('ordered'))
    const order = () =>
      new Request('http://127.0.0.1:3000/order', {
        method: 'POST',
        headers: { origin: 'https://museo.mx' },
      })
    expect((await keep({ router }).fetch(order())).status).toBe(403)
    const server = await listening(
      { router },
      { behind: { origin: 'https://museo.mx' } },
    )
    expect((await server.fetch(order())).status).toBe(200)
    await server.stop()
  })
})

describe('ctx.clientAddress', () => {
  const echoAddress = boat().get(
    '/who',
    (ctx) => new Response(String(ctx.clientAddress)),
  )

  test('with clientAddress, the header entry depth places from the right', async () => {
    const server = await listening(
      { router: echoAddress },
      { clientAddress: { header: 'x-forwarded-for', depth: 2 } },
    )
    const who = (forwardedFor: string) =>
      server
        .fetch(
          new Request('http://museo.test/who', {
            headers: { 'x-forwarded-for': forwardedFor },
          }),
        )
        .then((r) => r.text())
    expect(await who('6.6.6.6, 1.1.1.1, 10.0.0.2')).toBe('1.1.1.1')
    expect(await who('10.0.0.2')).toBe('undefined') // fewer entries than depth: unknown
    await server.stop()
  })

  test('without it, the address of the connection', async () => {
    const server = await listening({ router: echoAddress }, {})
    const address = await (await fetch(new URL('/who', server.url!))).text()
    expect(['127.0.0.1', '::1', '::ffff:127.0.0.1']).toContain(address)
    await server.stop()
  })
})

describe('behind and clientAddress written wrong', () => {
  test('say what they take', async () => {
    const server = keep({ router: boat() })
    await expect(
      server.listen(0, { behind: { origin: 'museo.mx' } }),
    ).rejects.toThrow(
      'keep: behind.origin takes the public origin (\'https://museo.mx\'), not "museo.mx"',
    )
    await expect(
      server.listen(0, {
        clientAddress: { header: 'x-forwarded-for', depth: 0 },
      }),
    ).rejects.toThrow(
      'keep: clientAddress.depth counts entries from the right, from 1; got 0',
    )
    expect(server.url).toBeNull()
  })
})

describe('behind, as the types take it', () => {
  test('an origin mixed with headers, or no header at all, does not compile', () => {
    const written: Behind[] = [
      { origin: 'https://museo.mx' },
      { protocolHeader: 'x-forwarded-proto' },
      { hostHeader: 'x-forwarded-host' },
      // @ts-expect-error: the headers would be ignored
      { origin: 'https://museo.mx', protocolHeader: 'x-forwarded-proto' },
      // @ts-expect-error: names nothing to read
      {},
    ]
    expect(written).toHaveLength(5)
  })
})
