import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { boat } from '../../../shared/boat'
import { keep, type KeepOptions } from '../keep'

let folder: string
let entry: string
let other: string

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'keep-scripts-'))
  entry = join(folder, 'client.ts')
  other = join(folder, 'admin.ts')
  await writeFile(
    join(folder, 'greet.ts'),
    'export const greet = (name: string) => `hi ${name}`\n',
  )
  await writeFile(
    entry,
    "import { greet } from './greet'\nconsole.log(greet('museum'))\n",
  )
  await writeFile(other, "console.log('admin')\n")
  await writeFile(join(folder, 'app.js'), 'on disk')
})

afterAll(() => rm(folder, { recursive: true }))

const get = (
  server: { fetch(r: Request): Promise<Response> },
  path: string,
  init?: RequestInit,
) => server.fetch(new Request(`http://museo.test${path}`, init))

/** Starts and stops a server, so its start checks run; the "listening" line stays quiet. */
async function started(options: KeepOptions): Promise<void> {
  const log = spyOn(console, 'log').mockImplementation(() => {})
  try {
    const server = await keep(options).listen(0)
    await server.stop()
  } finally {
    log.mockRestore()
  }
}

describe('keep({ scripts })', () => {
  test('serves the bundled entry at exactly its path, with an ETag', async () => {
    const server = keep({ router: boat(), scripts: { entry, at: '/app.js' } })
    const response = await get(server, '/app.js')
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe(
      'text/javascript; charset=utf-8',
    )
    expect(response.headers.get('cache-control')).toBe('no-cache')
    expect(response.headers.get('etag')).toMatch(/^"[0-9a-f]{32}"$/)
    const text = await response.text()
    expect(text).toContain('museum') // its own code
    expect(text).toContain('hi ') // and what it imports
    expect(text).not.toContain(': string') // types are gone
    expect((await get(server, '/app.js/more')).status).toBe(404)
  })

  test('answers 304 to the ETag it gave', async () => {
    const server = keep({ router: boat(), scripts: { entry, at: '/app.js' } })
    const etag = (await get(server, '/app.js')).headers.get('etag')!
    const again = await get(server, '/app.js', {
      headers: { 'if-none-match': etag },
    })
    expect(again.status).toBe(304)
    expect(again.headers.get('etag')).toBe(etag)
  })

  test('answers HEAD without a body; other methods go on to the router', async () => {
    const router = boat().post('/app.js', () => new Response('posted'))
    const server = keep({ router, scripts: { entry, at: '/app.js' } })
    const head = await get(server, '/app.js', { method: 'HEAD' })
    expect(head.status).toBe(200)
    expect(head.headers.get('etag')).toMatch(/^"[0-9a-f]{32}"$/)
    expect(await head.text()).toBe('')
    const post = await get(server, '/app.js', { method: 'POST' })
    expect(await post.text()).toBe('posted')
  })

  test('takes a list, each script at its own path', async () => {
    const server = keep({
      router: boat(),
      scripts: [
        { entry, at: '/app.js' },
        { entry: other, at: '/admin.js' },
      ],
    })
    expect(await (await get(server, '/app.js')).text()).toContain('museum')
    expect(await (await get(server, '/admin.js')).text()).toContain('admin')
  })

  test('a script that cannot be bundled stops the server from starting', async () => {
    const server = keep({
      router: boat(),
      scripts: { entry: join(folder, 'nowhere.ts'), at: '/app.js' },
    })
    await expect(server.listen(0)).rejects.toThrow()
    expect(server.url).toBeNull()
  })

  test('two scripts at one path stop the start', async () => {
    const scripts = [
      { entry, at: '/app.js' },
      { entry: other, at: '/app.js' },
    ]
    await expect(started({ router: boat(), scripts })).rejects.toThrow(
      `keep: scripts at "/app.js" (${other}) and scripts at "/app.js" (${entry}) share a path; give one another path`,
    )
  })

  test("a script under /_nexo/ stops the start: it is Nexo's own", async () => {
    const scripts = { entry, at: '/_nexo/app.js' }
    await expect(started({ router: boat(), scripts })).rejects.toThrow(
      `keep: scripts at "/_nexo/app.js" (${entry}) is under "/_nexo/", which is Nexo's own; give it another path`,
    )
  })

  test('a route written for the same path stops the start', async () => {
    const router = boat().get('/app.js', () => new Response('route'))
    const scripts = { entry, at: '/app.js' }
    await expect(started({ router, scripts })).rejects.toThrow(
      `keep: scripts at "/app.js" (${entry}) and the route GET /app.js share a path; give one another path`,
    )
  })

  test('a route written for the decoded path stops the start: the router reads URLs decoded', async () => {
    const router = boat().get('/café.js', () => new Response('route'))
    const scripts = { entry, at: '/caf%C3%A9.js' }
    await expect(started({ router, scripts })).rejects.toThrow(
      `keep: scripts at "/caf%C3%A9.js" (${entry}) and the route GET /café.js share a path; give one another path`,
    )
  })

  test('a route that only matches the path does not: the script answers first', async () => {
    const router = boat()
      .get('/:slug', () => new Response('slug'))
      .get('/*', () => new Response('rest'))
    const scripts = { entry, at: '/app.js' }
    await started({ router, scripts })
    const server = keep({ router, scripts })
    expect(await (await get(server, '/app.js')).text()).toContain('museum')
    expect(await (await get(server, '/other')).text()).toBe('slug')
  })

  test('a static file at the same path stops the start', async () => {
    const scripts = { entry, at: '/app.js' }
    await expect(
      started({ router: boat(), static: folder, scripts }),
    ).rejects.toThrow(
      `keep: scripts at "/app.js" (${entry}) and the static file ${join(folder, 'app.js')} share a path; give one another path`,
    )
  })

  test('a static file at the decoded path stops the start: files are found decoded', async () => {
    await writeFile(join(folder, 'café.js'), 'on disk')
    const scripts = { entry, at: '/caf%C3%A9.js' }
    await expect(
      started({ router: boat(), static: folder, scripts }),
    ).rejects.toThrow(
      `keep: scripts at "/caf%C3%A9.js" (${entry}) and the static file ${join(folder, 'café.js')} share a path; give one another path`,
    )
  })

  test('with env, every bundle carries its public values as __nexoPublicEnv', async () => {
    const reader = join(folder, 'env-reader.ts')
    await writeFile(
      reader,
      'declare const __nexoPublicEnv: Record<string, string>\nconsole.log(__nexoPublicEnv.SITE_NAME)\n',
    )
    const env = { public: { SITE_NAME: 'Gaming "Reservoir"' } }
    const server = keep({
      router: boat(),
      env,
      scripts: [
        { entry: reader, at: '/app.js' },
        { entry: reader, at: '/other.js' },
      ],
    })
    for (const at of ['/app.js', '/other.js'])
      expect(await (await get(server, at)).text()).toContain(
        'Gaming "Reservoir"',
      )
  })

  test("a hook's scripts are the server's too: in setup.scripts when read, served, and under /_nexo/ as Nexo's own", async () => {
    const server = keep({ router: boat(), scripts: { entry, at: '/app.js' } })
    const setup = server.setup
    server.use({ scripts: [{ entry: other, at: '/_nexo/admin.js' }] })
    expect(setup.scripts).toEqual([
      { entry, at: '/app.js' },
      { entry: other, at: '/_nexo/admin.js' },
    ])
    expect(await (await get(server, '/_nexo/admin.js')).text()).toContain(
      'admin',
    )
    const log = spyOn(console, 'log').mockImplementation(() => {})
    try {
      await server.listen(0)
      await server.stop()
    } finally {
      log.mockRestore()
    }
  })

  test("a hook's scripts take one entry as keep's do, without a list", async () => {
    const server = keep({ router: boat() })
    server.use({ scripts: { entry: other, at: '/_nexo/admin.js' } })
    expect(await (await get(server, '/_nexo/admin.js')).text()).toContain(
      'admin',
    )
  })

  test('an entry without a path says what it takes', () => {
    const scripts = { entry } as never
    expect(() => keep({ router: boat(), scripts })).toThrow(
      "keep: scripts takes { entry, at } ({ entry: './src/client.ts', at: '/app.js' })",
    )
  })

  test('a path the browser never sends as written says the one it sends', () => {
    const sent = {
      '/app.js?v=1': '/app.js',
      '/app.js#top': '/app.js',
      '/café.js': '/caf%C3%A9.js',
      '/mi app.js': '/mi%20app.js',
      '/a/../app.js': '/app.js',
    }
    for (const [at, pathname] of Object.entries(sent)) {
      const scripts = { entry, at }
      expect(() => keep({ router: boat(), scripts })).toThrow(
        `keep: scripts at "${at}" is not a path as the browser sends it; it sends "${pathname}", so write at: '${pathname}'`,
      )
    }
  })

  test('a path ending in a slash says the one to write', () => {
    const scripts = { entry, at: '/app.js/' }
    expect(() => keep({ router: boat(), scripts })).toThrow(
      `keep: scripts at "/app.js/" ends in a slash, which no other path keep answers does (routes and static files redirect it away); write at: '/app.js'`,
    )
  })

  test('a path the browser sends otherwise, ending in a slash, says the one to write', () => {
    const scripts = { entry, at: '/app.js/?v=2' }
    expect(() => keep({ router: boat(), scripts })).toThrow(
      `keep: scripts at "/app.js/?v=2" is not a path as the browser sends it; it sends "/app.js/", so write at: '/app.js'`,
    )
  })

  test("a path naming another host ('//', '/\\') says what it takes", () => {
    for (const at of ['//cdn.example/app.js', '/\\cdn.example/app.js']) {
      const scripts = { entry, at }
      expect(() => keep({ router: boat(), scripts })).toThrow(
        `keep: scripts takes { entry, at } ({ entry: './src/client.ts', at: '/app.js' }), not ${JSON.stringify(scripts)}`,
      )
    }
  })

  test('a null in the list says what it takes', () => {
    const scripts = [null] as never
    expect(() => keep({ router: boat(), scripts })).toThrow(
      "keep: scripts takes { entry, at } ({ entry: './src/client.ts', at: '/app.js' }), not null",
    )
  })
})
