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
let hostsReportDist: string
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
      assets: { '/app.js': '/_built/app-abc.js' },
      preloads: { '/app.js': ['/_built/chunk-abc.js'] },
      cache: { '/media/': 'immutable', '/covers/': 60_000 },
      pages: ['/', '/en', '/about', '/m%C3%BAsica'],
      reportOnly: {
        '/en': { scripts: ['sha256-app'], styles: ['sha256-style'] },
      },
      hosts: null,
      serviceWorker: null,
    }),
  )
  const pub = join(dist, 'public')
  await put(join(pub, 'index.html'), 'home')
  await put(join(pub, 'en.html'), 'english')
  await put(join(pub, 'en', 'arcade.html'), 'arcade')
  await put(join(pub, 'about.html'), 'about page')
  await put(join(pub, 'música.html'), 'music')
  await put(join(pub, 'robots.txt'), 'robots')
  await put(join(pub, 'media', 'a.png'), 'png')
  await put(join(pub, 'covers', 'b.png'), 'png')
  await put(join(pub, '_built', 'app-abc.js'), script)
  await put(join(pub, '_built', 'app-abc.js.br'), brotliCompressSync(script))
  await put(join(pub, '_built', 'app-abc.js.gz'), gzipSync(script))
  await put(join(pub, '_headers'), '/*\n  x-frame-options: DENY\n')
  await put(join(pub, '_redirects'), '/old /new 301\n')
  await put(join(pub, 'vercel.json'), '{ "cleanUrls": true }\n')

  // a build with one folder per host
  hostsDist = join(folder, 'hosts-dist')
  await put(
    join(hostsDist, 'server', 'manifest.json'),
    JSON.stringify({
      version: 'def',
      assets: {},
      preloads: {},
      cache: {},
      pages: ['https://museo.mx/', 'https://es.museo.mx/'],
      reportOnly: {},
      hosts: ['museo.mx', 'es.museo.mx'],
      serviceWorker: null,
    }),
  )
  await put(join(hostsDist, 'public', 'museo.mx', 'index.html'), 'home')
  await put(join(hostsDist, 'public', 'es.museo.mx', 'index.html'), 'inicio')

  // with hosts, under a report-only policy
  hostsReportDist = join(folder, 'hosts-report-dist')
  await put(
    join(hostsReportDist, 'server', 'manifest.json'),
    JSON.stringify({
      version: 'ghi',
      assets: {},
      preloads: {},
      cache: {},
      pages: ['https://es.museo.mx/arcade'],
      reportOnly: {
        'https://es.museo.mx/arcade': {
          scripts: ['sha256-arcade'],
          styles: [],
        },
      },
      hosts: ['es.museo.mx'],
      serviceWorker: null,
    }),
  )
  await put(
    join(hostsReportDist, 'public', 'es.museo.mx', 'arcade.html'),
    'arcade',
  )

  await put(join(folder, 'static', 'logo.svg'), '<svg/>')
  await mkdir(join(folder, 'unreadable', 'server', 'manifest.json'), {
    recursive: true,
  })
  await put(
    join(folder, 'bad-rule', 'server', 'manifest.json'),
    JSON.stringify({
      version: 'x',
      assets: {},
      preloads: {},
      cache: { '/x/': 'forever' },
      pages: [],
      reportOnly: {},
      hosts: null,
      serviceWorker: null,
    }),
  )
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

  test("a manifest that can't be read says why, not to build again", async () => {
    const server = keep({ router: boat() })
    const path = join(folder, 'unreadable', 'server', 'manifest.json')
    const failed = await server
      .listen(0, { built: join(folder, 'unreadable') })
      .catch((error) => error)
    expect(failed.message).toBe(`keep: built: can't read ${path}`)
    expect(failed.cause.code).toBe('EISDIR')
  })

  test('a manifest that is not one says what is wrong with it', async () => {
    const server = keep({ router: boat() })
    const broken = await server
      .listen(0, { built: join(folder, 'broken') })
      .catch((error) => error)
    expect(broken.cause).toBeInstanceOf(SyntaxError)
    await expect(
      server.listen(0, { built: join(folder, 'bad-rule') }),
    ).rejects.toThrow(
      `keep: cache takes 'immutable', a number of milliseconds or false, not "forever"`,
    )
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
    expect(await cacheOf('/_built/app-abc.js')).toBe(year)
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
      get(server, '/_built/app-abc.js', {
        headers: { 'accept-encoding': encodings },
      })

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
    const cached = await get(server, '/_built/app-abc.js', {
      headers: { 'accept-encoding': 'br', 'if-none-match': etags[0]! },
    })
    expect(cached.status).toBe(304)
    await server.stop()
  })

  test('ranges are served only from the file itself', async () => {
    const server = await listening({ router: boat() }, { built: dist })
    const part = await get(server, '/_built/app-abc.js', {
      headers: { 'accept-encoding': 'br, gzip', range: 'bytes=0-6' },
    })
    expect(part.status).toBe(206)
    expect(part.headers.get('content-encoding')).toBeNull()
    expect(await part.text()).toBe('console')
    const whole = await get(server, '/_built/app-abc.js', {
      headers: { 'accept-encoding': 'br' },
    })
    expect(whole.headers.get('accept-ranges')).toBeNull()
    await server.stop()
  })
})

describe('built pages', () => {
  const policy = {
    'default-src': ["'self'"],
    'script-src': ["'self'", 'nonce'],
    'frame-ancestors': ["'none'"],
    'report-uri': ['/csp-reports'],
  }
  const router = () =>
    boat().get('/search', (ctx) => new Response(`results ${ctx.nonce}`))

  test("carry their policy in a <meta>: keep sends no nonce with them, only what a meta can't carry", async () => {
    const server = await listening(
      { router: router(), securityHeaders: { csp: policy } },
      { built: dist },
    )
    const page = await get(server, '/about')
    const live = await get(server, '/search')
    const nonce = (await live.text()).slice('results '.length)

    expect(page.headers.get('content-security-policy')).toBe(
      "frame-ancestors 'none'; report-uri /csp-reports",
    )
    expect(live.headers.get('content-security-policy')).toBe(
      `default-src 'self'; script-src 'self' 'nonce-${nonce}'; frame-ancestors 'none'; report-uri /csp-reports`,
    )
    await server.stop()
  })

  test("with a report-only policy, get it whole as Content-Security-Policy-Report-Only, the nonce replaced by the page's hashes from the manifest", async () => {
    const server = await listening(
      {
        router: router(),
        securityHeaders: {
          csp: { ...policy, 'style-src': ['nonce'] },
          reportOnly: true,
        },
      },
      { built: dist },
    )
    const page = await get(server, '/en')

    expect(page.headers.get('content-security-policy')).toBeNull()
    expect(page.headers.get('content-security-policy-report-only')).toBe(
      "default-src 'self'; script-src 'self' 'sha256-app'; frame-ancestors 'none'; report-uri /csp-reports; style-src 'sha256-style'",
    )
    await server.stop()
  })

  test('come without a csrf cookie, so a CDN can keep them; a live page with a form still sets one', async () => {
    const forms = router().get(
      '/form',
      (ctx) => new Response(`<input name="_csrf" value="${ctx.csrf?.token}">`),
    )
    const server = await listening({ router: forms }, { built: dist })

    expect((await get(server, '/about')).headers.get('set-cookie')).toBeNull()
    expect((await get(server, '/form')).headers.get('set-cookie')).toStartWith(
      'csrf=',
    )
    await server.stop()
  })

  test('a file, as a page that never reads the token, comes without a csrf cookie', async () => {
    const server = await listening({ router: router() }, { built: dist })

    expect(
      (await get(server, '/_built/app-abc.js')).headers.get('set-cookie'),
    ).toBeNull()
    expect((await get(server, '/search')).headers.get('set-cookie')).toBeNull()
    await server.stop()
  })

  test('asked as its .html, or / as /index, a page redirects to its own path, query kept', async () => {
    const server = await listening(
      { router: router(), securityHeaders: { csp: policy } },
      { built: dist },
    )

    const html = await get(server, '/en.html?ref=x')
    expect(html.status).toBe(308)
    expect(html.headers.get('location')).toBe('/en?ref=x')
    const index = await get(server, '/index')
    expect(index.status).toBe(308)
    expect(index.headers.get('location')).toBe('/')
    expect((await get(server, '/en/arcade.html')).status).toBe(200) // no page of the manifest: a plain file
    await server.stop()
  })

  test('a page whose path a URL encodes (/música) redirects from its .html too, to its encoded path', async () => {
    const server = await listening({ router: router() }, { built: dist })

    const html = await get(server, '/m%C3%BAsica.html')
    expect(html.status).toBe(308)
    expect(html.headers.get('location')).toBe('/m%C3%BAsica')
    expect(await (await get(server, '/m%C3%BAsica')).text()).toBe('music')
    await server.stop()
  })

  test('with hosts, a report-only page gets its hashes whatever query or protocol the URL brings', async () => {
    const server = await listening(
      {
        router: router(),
        securityHeaders: { csp: policy, reportOnly: true },
      },
      { built: hostsReportDist },
    )
    const page = await server.fetch(
      new Request('http://es.museo.mx/arcade?ref=x'),
    )

    expect(await page.text()).toBe('arcade')
    expect(page.headers.get('content-security-policy-report-only')).toContain(
      "'sha256-arcade'",
    )
    await server.stop()
  })

  test("the files a build wrote for a static host aren't served", async () => {
    const server = await listening({ router: boat() }, { built: dist })

    expect((await get(server, '/_headers')).status).toBe(404)
    expect((await get(server, '/_redirects')).status).toBe(404)
    expect((await get(server, '/vercel.json')).status).toBe(404)
    await server.stop()
  })
})

describe('ctx.preloads', () => {
  const router = boat().get(
    '/page',
    (ctx) => new Response(JSON.stringify(ctx.preloads('/app.js'))),
  )

  test('is empty without a build', async () => {
    const server = keep({ router })
    expect(await (await get(server, '/page')).json()).toEqual([])
  })

  test("with a build, is the chunks the build's script imports", async () => {
    const server = await listening({ router }, { built: dist })
    expect(await (await get(server, '/page')).json()).toEqual([
      '/_built/chunk-abc.js',
    ])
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
    expect(await (await get(server, '/page')).text()).toBe('/_built/app-abc.js')
    expect((await get(server, '/missing')).status).toBe(500)
    expect(String(errors.mock.calls[0]?.[1])).toContain(
      'keep: ctx.asset: /style.css is not in the build;',
    )
    errors.mockRestore()
    await server.stop()
  })
})

describe('ctx.images', () => {
  test("with a build, finds a file in the build's public folder, the static folders unread", async () => {
    const router = boat().get(
      '/file',
      async (ctx) =>
        new Response(
          `${await ctx.images?.fileOf('/media/a.png')} ${await ctx.images?.fileOf('/logo.svg')}`,
        ),
    )
    const server = await listening(
      { router, static: join(folder, 'static') },
      { built: dist },
    )
    expect(await (await get(server, '/file')).text()).toBe(
      `${join(dist, 'public', 'media', 'a.png')} null`,
    )
    await server.stop()
  })
})
