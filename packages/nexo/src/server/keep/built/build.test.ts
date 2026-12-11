import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { brotliCompressSync, gzipSync } from 'node:zlib'
import { boat } from '../../../shared/boat'
import { keep, type KeepOptions } from '../keep'

let folder: string
let dist: string
let hostsDist: string
const script = 'console.log("museum")\n'.repeat(100)

/** Writes a file, making its folders. */
async function put(path: string, content: string | Uint8Array) {
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, content)
}

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'keep-built-'))

  // a build as windmill writes it
  dist = join(folder, 'dist')
  await put(
    join(dist, 'server', 'manifest.json'),
    JSON.stringify({
      version: 'abc',
      assets: { '/app.js': '/app-abc.js' },
      immutable: ['/app-abc.js'],
      cache: { '/media/': 'immutable', '/covers/': 60_000 },
      pages: ['/', '/en', '/about'],
      hosts: null,
    }),
  )
  const pub = join(dist, 'public')
  await put(join(pub, 'index.html'), 'home')
  await put(join(pub, 'en.html'), 'english')
  await put(join(pub, 'en', 'arcade.html'), 'arcade')
  await put(join(pub, 'about.html'), 'about page')
  await put(join(pub, 'robots.txt'), 'robots')
  await put(join(pub, 'media', 'a.png'), 'png')
  await put(join(pub, 'covers', 'b.png'), 'png')
  await put(join(pub, 'app-abc.js'), script)
  await put(join(pub, 'app-abc.js.br'), brotliCompressSync(script))
  await put(join(pub, 'app-abc.js.gz'), gzipSync(script))

  // a build with one folder per host
  hostsDist = join(folder, 'hosts-dist')
  await put(
    join(hostsDist, 'server', 'manifest.json'),
    JSON.stringify({
      version: 'def',
      assets: {},
      immutable: [],
      cache: {},
      pages: ['/'],
      hosts: ['museo.mx', 'es.museo.mx'],
    }),
  )
  await put(join(hostsDist, 'public', 'museo.mx', 'index.html'), 'home')
  await put(join(hostsDist, 'public', 'es.museo.mx', 'index.html'), 'inicio')

  await put(join(folder, 'static', 'logo.svg'), '<svg/>')
  await put(join(folder, 'broken', 'server', 'manifest.json'), '{"version":')
})

afterAll(() => rm(folder, { recursive: true }))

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

const get = (
  server: { fetch(r: Request): Promise<Response> },
  path: string,
  init?: RequestInit,
) => server.fetch(new Request(`http://museo.test${path}`, init))

describe('listen({ built })', () => {
  test('a missing or malformed manifest stops listen(), saying to run the build', async () => {
    const server = keep({ router: boat() })
    await expect(
      server.listen(0, { built: join(folder, 'nowhere') }),
    ).rejects.toThrow(
      `keep: built: no build manifest at ${join(folder, 'nowhere', 'server', 'manifest.json')}; run the build first`,
    )
    await expect(
      server.listen(0, { built: join(folder, 'broken') }),
    ).rejects.toThrow(
      `keep: built: ${join(folder, 'broken', 'server', 'manifest.json')} is not a build manifest`,
    )
    expect(server.url).toBeNull()
  })

  test('serves the public folder before the router: a path its file, /x its x.html, / its index.html', async () => {
    const router = boat().get('/about', () => new Response('route'))
    const server = await listening({ router }, { built: dist })
    expect(await (await get(server, '/about')).text()).toBe('about page')
    expect(await (await get(server, '/en')).text()).toBe('english')
    expect(await (await get(server, '/en/arcade')).text()).toBe('arcade')
    expect(await (await get(server, '/')).text()).toBe('home')
    expect(await (await get(server, '/robots.txt')).text()).toBe('robots')
    await server.stop()
  })

  test('hashed files are immutable, a cache folder keeps its rule, the rest ask again', async () => {
    const server = await listening({ router: boat() }, { built: dist })
    const cacheOf = async (path: string) =>
      (await get(server, path)).headers.get('cache-control')
    const year = 'public, max-age=31536000, immutable'
    expect(await cacheOf('/app-abc.js')).toBe(year)
    expect(await cacheOf('/media/a.png')).toBe(year)
    expect(await cacheOf('/covers/b.png')).toBe('public, max-age=60')
    const page = await get(server, '/en')
    expect(page.headers.get('cache-control')).toBe('no-cache')
    const etag = page.headers.get('etag')!
    expect(etag).toMatch(/^W\//)
    const again = await get(server, '/en', {
      headers: { 'if-none-match': etag },
    })
    expect(again.status).toBe(304)
    await server.stop()
  })

  test('with hosts, the folder is the request host’s', async () => {
    const server = await listening({ router: boat() }, { built: hostsDist })
    const at = (host: string) =>
      server.fetch(new Request(`http://${host}/`)).then((r) => r.text())
    expect(await at('museo.mx')).toBe('home')
    expect(await at('es.museo.mx')).toBe('inicio')
    expect(await at('elsewhere.test')).toBe('Not Found')
    await server.stop()
  })

  test('with hosts behind a proxy, the folder is the public host’s', async () => {
    const server = await listening(
      { router: boat() },
      { built: hostsDist, behind: { hostHeader: 'x-forwarded-host' } },
    )
    const response = await server.fetch(
      new Request('http://127.0.0.1:3000/', {
        headers: { 'x-forwarded-host': 'es.museo.mx' },
      }),
    )
    expect(await response.text()).toBe('inicio')
    await server.stop()
  })

  test('neither bundles the scripts nor serves the static folders', async () => {
    const server = await listening(
      {
        router: boat(),
        static: join(folder, 'static'),
        scripts: { entry: join(folder, 'nowhere.ts'), at: '/app.js' },
      },
      { built: dist },
    )
    expect((await get(server, '/logo.svg')).status).toBe(404)
    expect((await get(server, '/app.js')).status).toBe(404)
    await server.stop()
  })

  test('a precompressed copy answers by Accept-Encoding, br first, each with its own ETag', async () => {
    const server = await listening({ router: boat() }, { built: dist })
    const fetchWith = (encodings: string) =>
      get(server, '/app-abc.js', { headers: { 'accept-encoding': encodings } })

    const br = await fetchWith('gzip, br')
    expect(br.headers.get('content-encoding')).toBe('br')
    expect(br.headers.get('content-type')).toBe(
      'text/javascript; charset=utf-8',
    )
    expect(br.headers.get('vary')).toBe('Accept-Encoding')
    expect(new Uint8Array(await br.arrayBuffer())).toEqual(
      new Uint8Array(brotliCompressSync(script)),
    )

    const gzip = await fetchWith('gzip')
    expect(gzip.headers.get('content-encoding')).toBe('gzip')

    const plain = await fetchWith('identity')
    expect(plain.headers.get('content-encoding')).toBeNull()
    expect(plain.headers.get('vary')).toBe('Accept-Encoding')
    expect(await plain.text()).toBe(script)

    const etags = [br, gzip, plain].map((r) => r.headers.get('etag'))
    expect(new Set(etags).size).toBe(3)
    const cached = await get(server, '/app-abc.js', {
      headers: { 'accept-encoding': 'br', 'if-none-match': etags[0]! },
    })
    expect(cached.status).toBe(304)
    await server.stop()
  })

  test('ranges are served only from the file itself', async () => {
    const server = await listening({ router: boat() }, { built: dist })
    const part = await get(server, '/app-abc.js', {
      headers: { 'accept-encoding': 'br, gzip', range: 'bytes=0-6' },
    })
    expect(part.status).toBe(206)
    expect(part.headers.get('content-encoding')).toBeNull()
    expect(await part.text()).toBe('console')
    const whole = await get(server, '/app-abc.js', {
      headers: { 'accept-encoding': 'br' },
    })
    expect(whole.headers.get('accept-ranges')).toBeNull()
    await server.stop()
  })
})

describe('ctx.asset', () => {
  const router = boat().get(
    '/page',
    (ctx) => new Response(ctx.asset('/app.js')),
  )
  router.get('/missing', (ctx) => new Response(ctx.asset('/style.css')))

  test('is the path itself without a build', async () => {
    const server = keep({ router })
    expect(await (await get(server, '/page')).text()).toBe('/app.js')
  })

  test('with a build, is the hashed URL; a path the build does not know throws', async () => {
    const errors = spyOn(console, 'error').mockImplementation(() => {})
    const server = await listening({ router }, { built: dist })
    expect(await (await get(server, '/page')).text()).toBe('/app-abc.js')
    expect((await get(server, '/missing')).status).toBe(500)
    expect(String(errors.mock.calls[0]?.[1])).toContain(
      'keep: ctx.asset: /style.css is not in the build;',
    )
    errors.mockRestore()
    await server.stop()
  })
})
