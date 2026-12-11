import { describe, expect, spyOn, test } from 'bun:test'
import { boat } from '../../shared/boat'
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

const health = () => new Request('http://museo.test/health')

describe('listen({ health })', () => {
  test('answers 200 ok before everything else, never cached', async () => {
    const router = boat().get('/health', () => new Response('route'))
    const server = await listening({ router }, { health: '/health' })
    server.use({ onRequest: () => new Response('hook', { status: 401 }) })
    const response = await server.fetch(health())
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('ok')
    expect(response.headers.get('cache-control')).toBe('no-store')
    const head = await server.fetch(
      new Request('http://museo.test/health', { method: 'HEAD' }),
    )
    expect(head.status).toBe(200)
    expect(await head.text()).toBe('')
    await server.stop()
  })

  test('answers 503 once stop() began', async () => {
    const server = await listening({ router: boat() }, { health: '/health' })
    const stopping = server.stop()
    const response = await server.fetch(health())
    expect(response.status).toBe(503)
    expect(response.headers.get('cache-control')).toBe('no-store')
    await stopping
  })

  test('answers 503 when check says false or throws', async () => {
    const errors = spyOn(console, 'error').mockImplementation(() => {})
    let check = (): boolean | Promise<boolean> => false
    const server = await listening(
      { router: boat() },
      { health: { at: '/health', check: () => check() } },
    )
    expect((await server.fetch(health())).status).toBe(503)
    check = async () => {
      throw new Error('database gone')
    }
    expect((await server.fetch(health())).status).toBe(503)
    expect(errors).toHaveBeenCalled()
    check = async () => true
    expect((await server.fetch(health())).status).toBe(200)
    errors.mockRestore()
    await server.stop()
  })

  test('written wrong, says what it takes', async () => {
    const server = keep({ router: boat() })
    await expect(server.listen(0, { health: 'health' })).rejects.toThrow(
      'keep: health takes a path (\'/health\') or { at, check }, not "health"',
    )
  })
})
