import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { createHash, randomBytes } from 'node:crypto'
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { brotliCompressSync, brotliDecompressSync } from 'node:zlib'
import { boat, notFound, route } from '../../shared/boat'
import { bridge } from '../bridge'
import { keep } from '../keep/keep'
import { build, type BuildOptions, type BuildSummary } from './build'
import { image } from './image'

let folder: string
let dist: string

/** Writes a file, making its folders. */
async function put(path: string, content: string | Uint8Array) {
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, content)
}

/** Every file under a folder, as sorted `a/b.html` paths. */
async function tree(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true })
  return entries
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name).slice(dir.length + 1))
    .sort()
}

const html = (body: string, status = 200) =>
  new Response(`<!doctype html>${body}`, {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8' },
  })

// what the pages show: changed by the tests to see what a build writes again
let homeTitle = 'Home'
const games = ['pong', 'tetris']

const gameRoute = route('game', { en: '/en/games/:id', es: '/es/juegos/:id' })

/** The museum in small: a prerendered home and game pages in two languages, a server-only search. */
function museum() {
  const router = boat({ languages: ['en', 'es'], langFrom: 'prefix' })
    .get('/', {
      load: () => homeTitle,
      page: (title, ctx) =>
        html(
          `<link rel="stylesheet" href="${ctx.asset('/style.css')}">` +
            `<link rel="preload" href="${ctx.asset('/fonts/body.woff2')}" as="font">` +
            `<script type="module" src="${ctx.asset('/app.js')}"></script>` +
            `<h1>${title}</h1><img src="/logo.svg" srcset="/logo.svg 1x, /media/a.png 2x">` +
            `<a href="${ctx.link(gameRoute, { id: 'pong' }, 'en')}">Pong</a>` +
            `<form action="/search"><input name="q"></form>` +
            `<a href="/search?q=pac#top">search</a><a href="https://example.com/x">out</a>`,
        ),
      prerender: true,
    })
    .get(gameRoute, {
      load: ({ params }) =>
        games.includes(params.id) ? params.id : notFound(),
      page: (id, ctx) =>
        html(
          `<h1>${id}</h1><a href="${ctx.link(gameRoute, { id }, ctx.lang === 'en' ? 'es' : 'en')}">other</a>`,
        ),
      prerender: { params: async () => games.map((id) => ({ id })) },
    })
    .get('/search', () => html('results'))
    .notFound((ctx) => html(`<p>not found ${ctx.lang ?? 'none'}</p>`, 404))
  return keep({
    router,
    static: [
      join(folder, 'public'),
      { dir: join(folder, 'media'), at: '/media', cache: 'immutable' },
    ],
    scripts: { entry: join(folder, 'src', 'client.ts'), at: '/app.js' },
    env: { public: { SITE_NAME: 'Museo' } },
  })
}

/** A build of the museum into `dist`, its summary line kept quiet. */
async function built(
  options: Pick<BuildOptions, 'out' | 'serviceWorker'> = {},
): Promise<BuildSummary> {
  const log = spyOn(console, 'log').mockImplementation(() => {})
  try {
    return await build({
      server: museum(),
      out: dist,
      entry: join(folder, 'src', 'main.ts'),
      assets: ['/style.css', '/fonts/body.woff2'],
      ...options,
    })
  } finally {
    log.mockRestore()
  }
}

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'windmill-build-'))
  dist = join(folder, 'dist')
  await put(
    join(folder, 'src', 'client.ts'),
    `declare const __nexoPublicEnv: Record<string, string>\nconsole.log('the museum of', __nexoPublicEnv.SITE_NAME)\n`,
  )
  await put(join(folder, 'src', 'main.ts'), `console.log('museum server')\n`)
  await put(
    join(folder, 'public', 'style.css'),
    `body { background: url(./bg.png); }\n.logo { background: url(/logo.svg); }\n`,
  )
  await put(join(folder, 'public', 'bg.png'), randomBytes(200_000)) // big enough for Bun to give it a file of its own
  await put(join(folder, 'public', 'logo.svg'), '<svg/>')
  await put(join(folder, 'public', 'fonts', 'body.woff2'), 'woff2')
  await put(join(folder, 'public', 'robots.txt'), 'User-agent: *\n')
  await put(
    join(folder, 'public', 'notes.txt'),
    'a note on the museum\n'.repeat(100),
  )
  await put(join(folder, 'media', 'a.png'), 'png')
  await built()
})

afterAll(() => rm(folder, { recursive: true }))

describe('build', () => {
  test('writes each prerendered page as <path>.html, and the not-found page in no language and in each one', async () => {
    const pub = join(dist, 'public')
    const read = (name: string) => readFile(join(pub, name), 'utf8')

    expect(await read('index.html')).toContain('<h1>Home</h1>')
    expect(await read('en/games/pong.html')).toContain('<h1>pong</h1>')
    expect(await read('es/juegos/tetris.html')).toContain('<h1>tetris</h1>')
    expect(await read('404.html')).toContain('not found none')
    expect(await read('en/404.html')).toContain('not found en')
    expect(await read('es/404.html')).toContain('not found es')
  })

  test('writes the manifest keep reads, every hashed file under /_built/', async () => {
    const manifest = JSON.parse(
      await readFile(join(dist, 'server', 'manifest.json'), 'utf8'),
    )
    const files = await tree(join(dist, 'public'))

    expect(files).toContainEqual(
      expect.stringMatching(/^_built\/bg-[0-9a-z]{8}\.png$/),
    )
    expect(manifest).toEqual({
      version: expect.stringMatching(/^[0-9a-f]{16}$/),
      assets: {
        '/app.js': expect.stringMatching(/^\/_built\/client-[0-9a-z]{8}\.js$/),
        '/style.css': expect.stringMatching(
          /^\/_built\/style-[0-9a-z]{8}\.css$/,
        ),
        '/fonts/body.woff2': expect.stringMatching(
          /^\/_built\/fonts\/body-[0-9a-f]{8}\.woff2$/,
        ),
      },
      preloads: { '/app.js': [] },
      cache: { '/media/': 'immutable' },
      pages: [
        '/',
        '/en/games/pong',
        '/en/games/tetris',
        '/es/juegos/pong',
        '/es/juegos/tetris',
      ],
      reportOnly: {},
      hosts: null,
      serviceWorker: null,
    })
  })

  test("keeps each script's chunks, at any depth, and gives them to the pages as ctx.preloads", async () => {
    const src = join(folder, 'chunks')
    await put(join(src, 'deep.ts'), `export const deep = 'deep'.repeat(3)\n`)
    await put(
      join(src, 'shared.ts'),
      `import { deep } from './deep'\nexport const shared = deep + 'shared'\n`,
    )
    await put(
      join(src, 'a.ts'),
      `import { shared } from './shared'\nconsole.log(shared, import('./later'))\n`,
    )
    await put(
      join(src, 'b.ts'),
      `import { shared } from './shared'\nconsole.log(shared + 1)\n`,
    )
    await put(join(src, 'later.ts'), `export const later = 2\n`)
    const router = boat().get('/', {
      page: (ctx) => html(ctx.preloads('/a.js').join(' ')),
      prerender: true,
    })
    const out = join(folder, 'chunks-dist')
    const log = spyOn(console, 'log').mockImplementation(() => {})
    try {
      await build({
        server: keep({
          router,
          scripts: [
            { entry: join(src, 'a.ts'), at: '/a.js' },
            { entry: join(src, 'b.ts'), at: '/b.js' },
          ],
        }),
        out,
        entry: join(folder, 'src', 'main.ts'),
      })
    } finally {
      log.mockRestore()
    }
    const { preloads } = JSON.parse(
      await readFile(join(out, 'server', 'manifest.json'), 'utf8'),
    )
    const page = await readFile(join(out, 'public', 'index.html'), 'utf8')

    expect(preloads['/a.js']).toEqual([
      expect.stringMatching(/^\/_built\/chunk-[0-9a-z]{8}\.js$/),
    ])
    expect(preloads['/b.js']).toEqual(preloads['/a.js'])
    expect(page).toContain(preloads['/a.js'][0])
  })

  test("a script reads Nexo from its source, as Bun's runtime does, not from a dist/ that may lag behind it", async () => {
    const app = join(folder, 'nexo-source')
    const nexo = join(app, 'node_modules', '@nexoamigos', 'nexo')
    await put(
      join(nexo, 'package.json'),
      JSON.stringify({
        name: '@nexoamigos/nexo',
        type: 'module',
        exports: {
          './probe': {
            'nexo-source': './src/probe.ts',
            bun: './src/probe.ts',
            types: './dist/probe.d.ts',
            default: './dist/probe.js',
          },
        },
      }),
    )
    await put(join(nexo, 'src', 'probe.ts'), `export const read = 'source'\n`)
    await put(join(nexo, 'dist', 'probe.js'), `export const read = 'stale'\n`)
    await put(
      join(app, 'src', 'app.ts'),
      `import { read } from '@nexoamigos/nexo/probe'\nconsole.log(read)\n`,
    )
    const out = join(app, 'dist')
    const log = spyOn(console, 'log').mockImplementation(() => {})
    try {
      await build({
        server: keep({
          router: boat().get('/', {
            page: () => html('home'),
            prerender: true,
          }),
          scripts: { entry: join(app, 'src', 'app.ts'), at: '/app.js' },
        }),
        out,
        entry: join(folder, 'src', 'main.ts'),
      })
    } finally {
      log.mockRestore()
    }
    const { assets } = JSON.parse(
      await readFile(join(out, 'server', 'manifest.json'), 'utf8'),
    )
    const script = await readFile(
      join(out, 'public', assets['/app.js']),
      'utf8',
    )

    expect(script).toContain('"source"')
    expect(script).not.toContain('"stale"')
  })

  test('bundles the scripts minified with the public env, maps apart, and the stylesheets with their url()s hashed', async () => {
    const { assets } = JSON.parse(
      await readFile(join(dist, 'server', 'manifest.json'), 'utf8'),
    )
    const pub = join(dist, 'public')
    const script = await readFile(join(pub, assets['/app.js']), 'utf8')
    const style = await readFile(join(pub, assets['/style.css']), 'utf8')
    const background = (await tree(pub)).find((f) =>
      f.startsWith('_built/bg-'),
    )!

    expect(script).toContain('"Museo"')
    expect(script).not.toContain('sourceMappingURL')
    expect(await stat(join(pub, `${assets['/app.js']}.map`))).toBeTruthy()
    expect(style).toContain(`${background.slice('_built/'.length)})`) // Bun writes url(././bg-….png)
    expect(style).toContain('url(/logo.svg)')
    expect(style).not.toContain('\n.logo')
  })

  test('puts every static folder into public at the same paths, as hard links', async () => {
    const files = await tree(join(dist, 'public'))
    const same = async (a: string, b: string) =>
      (await stat(a)).ino === (await stat(b)).ino

    expect(files).toContain('robots.txt')
    expect(files).toContain('fonts/body.woff2')
    expect(files).toContain('media/a.png')
    expect(
      await same(
        join(dist, 'public', 'robots.txt'),
        join(folder, 'public', 'robots.txt'),
      ),
    ).toBe(true)
    expect(
      await same(
        join(dist, 'public', 'media', 'a.png'),
        join(folder, 'media', 'a.png'),
      ),
    ).toBe(true)
  })

  test('compresses text files over 1 KB as .br and .gz next to them', async () => {
    const files = await tree(join(dist, 'public'))

    expect(files).toContain('notes.txt.br')
    expect(files).toContain('notes.txt.gz')
    expect(files).not.toContain('robots.txt.br')
    expect(files).not.toContain('index.html.gz')
  })

  test('bundles the server entry for Bun into server/index.js', async () => {
    const server = await readFile(join(dist, 'server', 'index.js'), 'utf8')

    expect(server).toContain('museum server')
  })

  test('keep serves it with listen(port, { built })', async () => {
    const log = spyOn(console, 'log').mockImplementation(() => {})
    const server = await museum().listen(0, { built: dist })
    log.mockRestore()
    try {
      const { assets } = JSON.parse(
        await readFile(join(dist, 'server', 'manifest.json'), 'utf8'),
      )
      const page = await fetch(new URL('/es/juegos/pong', server.url!))
      const script = await fetch(new URL(assets['/app.js'], server.url!))
      const search = await fetch(new URL('/search', server.url!))

      expect(await page.text()).toContain('<h1>pong</h1>')
      expect(script.headers.get('cache-control')).toContain('immutable')
      expect(await search.text()).toContain('results')
    } finally {
      await server.stop()
    }
  })

  test('a build with nothing new writes nothing; a changed page is written again, with the version', async () => {
    const unchanged = await built()
    homeTitle = 'Welcome'
    const changed = await built()

    expect(unchanged.written).toBe(0)
    expect(unchanged.removed).toBe(0)
    expect(changed.written).toBe(2) // index.html and the manifest's version
    expect(
      await readFile(join(dist, 'public', 'index.html'), 'utf8'),
    ).toContain('Welcome')
  })

  test('a prerendered route that answers other than HTML is written at its own path, and a rebuild keeps it', async () => {
    const router = boat()
      .get('/', {
        page: () => html('<link rel="stylesheet" href="/subroutine.css">'),
        prerender: true,
      })
      .get('/subroutine.css', {
        page: () =>
          new Response('body { margin: 0; }', {
            headers: { 'content-type': 'text/css; charset=utf-8' },
          }),
        prerender: true,
      })
      .get('/subroutine.js', {
        page: () =>
          new Response('console.log(1)', {
            headers: { 'content-type': 'text/javascript; charset=utf-8' },
          }),
        prerender: true,
      })
    const out = join(folder, 'files-dist')
    const once = () =>
      build({
        server: keep({ router }),
        out,
        entry: join(folder, 'src', 'main.ts'),
      })
    const log = spyOn(console, 'log').mockImplementation(() => {})
    try {
      await once()
      const again = await once()
      expect(again.removed).toBe(0)
    } finally {
      log.mockRestore()
    }
    const read = (name: string) => readFile(join(out, 'public', name), 'utf8')

    expect(await read('subroutine.css')).toBe('body { margin: 0; }')
    expect(await read('subroutine.js')).toBe('console.log(1)')
  })

  test('a text file of exactly 1 KB gets compressed copies, as keep compresses it', async () => {
    const router = boat().get('/exactly.css', {
      page: () =>
        new Response('a'.repeat(1024), {
          headers: { 'content-type': 'text/css; charset=utf-8' },
        }),
      prerender: true,
    })
    const out = join(folder, 'kilobyte-dist')
    const log = spyOn(console, 'log').mockImplementation(() => {})
    try {
      await build({
        server: keep({ router }),
        out,
        entry: join(folder, 'src', 'main.ts'),
      })
    } finally {
      log.mockRestore()
    }

    expect(await tree(join(out, 'public'))).toContain('exactly.css.br')
  })

  test('two pages that would be written as the same file fail the build', async () => {
    const router = boat()
      .get('/report', { page: () => html('<p>report</p>'), prerender: true })
      .get('/report.html', {
        page: () =>
          new Response('not the page', {
            headers: { 'content-type': 'text/plain; charset=utf-8' },
          }),
        prerender: true,
      })

    await expect(
      build({
        server: keep({ router }),
        out: join(folder, 'same-file-dist'),
        entry: join(folder, 'src', 'main.ts'),
      }),
    ).rejects.toThrow(
      '  - page http://localhost/report.html would be written as report.html, as page http://localhost/report is; change one of their paths',
    )
  })

  test('removes the files no page produces any more', async () => {
    games.pop()
    const summary = await built()
    const files = await tree(join(dist, 'public'))

    expect(summary.removed).toBe(2)
    expect(files).not.toContain('en/games/tetris.html')
    expect(files).not.toContain('es/juegos/tetris.html')
  })

  test("reuses the compressed copies already in out once it has checked they hold the file's bytes; a copy that doesn't is made again", async () => {
    const copy = join(dist, 'public', 'notes.txt.br')
    const log = spyOn(console, 'log').mockImplementation(() => {})
    const again = () =>
      build({
        server: museum(),
        out: dist,
        entry: join(folder, 'src', 'main.ts'),
        assets: ['/style.css', '/fonts/body.woff2'],
      })
    try {
      const unchanged = await again()
      const said = String(log.mock.calls.at(-1)?.[0])
      await writeFile(copy, brotliCompressSync('another note\n'))
      const mended = await again()

      expect(unchanged.reused).toBe(2) // notes.txt.br and .gz, the one text file over 1 KB
      expect(said).toContain('2 compressed copies reused (verified)')
      expect(mended.written).toBe(1)
      expect(mended.reused).toBe(0)
      expect(brotliDecompressSync(await readFile(copy)).toString()).toBe(
        'a note on the museum\n'.repeat(100),
      )
    } finally {
      log.mockRestore()
    }
  })

  test("writes each language's not-found page from the router's not-found handler, even with a route for every path", async () => {
    const router = boat({ languages: ['en', 'es'], langFrom: 'prefix' })
      .get('/', { page: () => html('home'), prerender: true })
      .get('/*', () => html('every path'))
      .notFound((ctx) => html(`lost ${ctx.lang ?? 'none'}`, 404))
    const out = join(folder, 'wildcard-dist')
    const log = spyOn(console, 'log').mockImplementation(() => {})
    try {
      await build({
        server: keep({ router }),
        out,
        entry: join(folder, 'src', 'main.ts'),
      })
    } finally {
      log.mockRestore()
    }
    const read = (name: string) => readFile(join(out, 'public', name), 'utf8')

    expect(await read('404.html')).toContain('lost none')
    expect(await read('es/404.html')).toContain('lost es')
  })

  test('a page that writes the csrf token fails the build: every visitor would get the same one', async () => {
    const router = boat().get('/', {
      page: (ctx) =>
        html(
          `<form method="post"><input name="_csrf" value="${ctx.csrf?.token}"></form>`,
        ),
      prerender: true,
    })

    await expect(
      build({
        server: keep({ router }),
        out: join(folder, 'csrf-dist'),
        entry: join(folder, 'src', 'main.ts'),
      }),
    ).rejects.toThrow(
      '  - page http://localhost/ (route /) writes the csrf token, which every visitor of a page built ahead of time would share; render that route live, or rely on the Origin check',
    )
  })

  test('refuses a static folder at /_built, where the hashed files go, and a cache rule on a folder at /, where the pages go', async () => {
    const router = boat().get('/', {
      page: () => html('home'),
      prerender: true,
    })
    const entry = join(folder, 'src', 'main.ts')

    await expect(
      build({
        server: keep({
          router,
          static: { dir: join(folder, 'media'), at: '/_built' },
        }),
        out: join(folder, 'built-mount-dist'),
        entry,
      }),
    ).rejects.toThrow(
      `windmill: build: the static folder ${join(folder, 'media')} is at /_built, where the build writes the files it names by hash; mount it at another path`,
    )
    await expect(
      build({
        server: keep({
          router,
          static: { dir: join(folder, 'public'), at: '/', cache: 60_000 },
        }),
        out: join(folder, 'root-cache-dist'),
        entry,
      }),
    ).rejects.toThrow(
      `windmill: build: the static folder ${join(folder, 'public')} is at /, with the pages, and its cache rule would cover them too; mount it under a path, or leave its cache unset`,
    )
  })

  test('a broken link or a page that answers other than 200 fails the build, listing all, writing nothing', async () => {
    const router = boat()
      .get('/', {
        load: () => null,
        page: () => html('<a href="/nowhere">x</a><img src="/missing.png">'),
        prerender: true,
      })
      .get(route('item', '/items/:id'), {
        load: () => notFound(),
        page: () => html('item'),
        prerender: { params: () => [{ id: 'gone' }] },
      })
    const out = join(folder, 'broken-dist')

    const failed = build({
      server: keep({ router }),
      out,
      entry: join(folder, 'src', 'main.ts'),
    })

    await expect(failed).rejects.toThrow(
      'windmill: build: 3 problems; nothing was written:\n' +
        '  - page http://localhost/items/gone (route item) answered 404\n' +
        '  - http://localhost/ links /nowhere, which nothing answers (404)\n' +
        '  - http://localhost/ links /missing.png, which nothing answers (404)',
    )
    expect(await stat(out).catch(() => null)).toBeNull()
  })

  test('pages whose language lives in the host get one folder per host', async () => {
    const arcade = route('arcade', { en: '/arcade', es: '/arcade' })
    const router = boat({ languages: ['en', 'es'], langFrom: 'subdomain' })
      .get(arcade, {
        page: (ctx) => html(`arcade ${ctx.lang}`),
        prerender: true,
      })
      .notFound((ctx) => html(`not found ${ctx.lang ?? 'none'}`, 404))
    const out = join(folder, 'hosts-dist')
    const log = spyOn(console, 'log').mockImplementation(() => {})

    await build({
      server: keep({ router, static: join(folder, 'media') }),
      out,
      entry: join(folder, 'src', 'main.ts'),
      origin: 'https://museo.mx',
    })
    log.mockRestore()
    const manifest = JSON.parse(
      await readFile(join(out, 'server', 'manifest.json'), 'utf8'),
    )
    const read = (name: string) => readFile(join(out, 'public', name), 'utf8')

    expect(manifest.hosts).toEqual(['en.museo.mx', 'es.museo.mx', 'museo.mx'])
    expect(await read('en.museo.mx/arcade.html')).toContain('arcade en')
    expect(await read('es.museo.mx/arcade.html')).toContain('arcade es')
    expect(await read('es.museo.mx/404.html')).toContain('not found es')
    expect(await read('museo.mx/404.html')).toContain('not found none')
    expect(await read('es.museo.mx/a.png')).toBe('png')
  })

  test("image() on a page writes its variants into public/_built/images, and the page's srcset passes the link check", async () => {
    const pixel = Uint8Array.fromBase64(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
    )
    await put(
      join(folder, 'photos', 'hero.png'),
      await new Bun.Image(pixel).resize(100, 50).png().bytes(),
    )
    const router = boat().get('/', {
      load: (ctx) => image('/photos/hero.png', { widths: [40, 80], ctx }),
      page: (hero) =>
        html(
          `<img src="${hero.src}" srcset="${hero.srcset.map((v) => `${v.url} ${v.width}w`).join(', ')}">`,
        ),
      prerender: true,
    })
    const out = join(folder, 'images-dist')
    const log = spyOn(console, 'log').mockImplementation(() => {})

    await build({
      server: keep({
        router,
        static: { dir: join(folder, 'photos'), at: '/photos' },
      }),
      out,
      target: 'static',
    })
    log.mockRestore()
    const page = await readFile(join(out, 'public', 'index.html'), 'utf8')
    const variants = (await tree(join(out, 'public'))).filter((f) =>
      f.startsWith('_built/images/'),
    )

    expect(variants).toHaveLength(2)
    for (const variant of variants) expect(page).toContain(`/${variant} `)
  })

  test('refuses an out folder that holds files but no build', async () => {
    const out = join(folder, 'src')

    await expect(
      build({ server: museum(), out, entry: join(folder, 'src', 'main.ts') }),
    ).rejects.toThrow(
      `windmill: build: ${out} holds files but no build; give build an empty or new folder as out`,
    )
  })
})

describe('targets', () => {
  const about = route('about', { en: '/en/about', es: '/es/acerca' })

  /** A small site in two languages: one prerendered page per language, a script, a font, a media file, two redirects, a policy with a nonce for an inline script and style. */
  function site(link = '') {
    const router = boat({ languages: ['en', 'es'], langFrom: 'prefix' })
      .get(about, {
        page: (ctx) =>
          html(
            `<script type="module" src="${ctx.asset('/app.js')}"></script>` +
              `<script nonce="${ctx.nonce}">window.lang = '${ctx.lang}'</script>` +
              `<style nonce="${ctx.nonce}">p { color: navy }</style>` +
              `<link rel="preload" href="${ctx.asset('/fonts/body.woff2')}" as="font">` +
              `<img src="${ctx.asset('/media/a.png')}">` +
              `<a href="${ctx.link(about, {}, ctx.lang === 'en' ? 'es' : 'en')}">other</a>${link}`,
          ),
        prerender: true,
      })
      .get('/search', () => html('results'))
      .redirect(
        route('old-about', { en: '/en/about-us', es: '/es/nosotros' }),
        about,
      )
      .redirect('/old/*', '/en/*', 302)
      .notFound((ctx) => html(`not found ${ctx.lang ?? 'none'}`, 404))
    return keep({
      router,
      static: [
        join(folder, 'public'),
        { dir: join(folder, 'media'), at: '/media', cache: 'immutable' },
      ],
      scripts: { entry: join(folder, 'src', 'client.ts'), at: '/app.js' },
      securityHeaders: {
        csp: {
          'default-src': ["'self'"],
          'script-src': ["'self'", 'nonce'],
          'style-src': ["'self'", 'nonce'],
          'frame-ancestors': ["'none'"],
        },
      },
    })
  }

  /** A static build of the site into a folder of its own. */
  async function builtStatic(
    out: string,
    options: Pick<BuildOptions, 'host'> = {},
  ): Promise<void> {
    const log = spyOn(console, 'log').mockImplementation(() => {})
    try {
      await build({
        server: site(),
        out: join(folder, out),
        assets: ['/fonts/body.woff2', '/media/a.png'],
        origin: 'https://museo.mx',
        target: 'static',
        ...options,
      })
    } finally {
      log.mockRestore()
    }
  }

  /** The security headers a static host sends with every file: keep's, and of the policy only what a page's <meta> can't carry. */
  const security: [string, string][] = [
    ['content-security-policy', "frame-ancestors 'none'"],
    ['cross-origin-opener-policy', 'same-origin'],
    ['cross-origin-resource-policy', 'same-origin'],
    ['referrer-policy', 'strict-origin-when-cross-origin'],
    ['strict-transport-security', 'max-age=15552000; includeSubDomains'],
    ['x-content-type-options', 'nosniff'],
    ['x-dns-prefetch-control', 'off'],
    ['x-frame-options', 'SAMEORIGIN'],
    ['x-permitted-cross-domain-policies', 'none'],
    ['x-xss-protection', '0'],
  ]

  const A_YEAR = 'public, max-age=31536000, immutable'

  test("an entry goes with 'server' and 'binary', which run it, and a host only with 'static'", () => {
    const entry = join(folder, 'src', 'main.ts')
    // Types only: never called; tsc checks each call and each @ts-expect-error
    const typed = () => {
      void build({ server: site(), entry })
      void build({ server: site(), entry, target: 'binary' })
      void build({ server: site(), target: 'static' })
      // @ts-expect-error a static site runs no server: nothing would read it
      void build({ server: site(), entry, target: 'static' })
      // @ts-expect-error the server starts from it
      void build({ server: site() })
      void build({ server: site(), target: 'static', host: 'netlify' })
      // @ts-expect-error a server sends its own headers and redirects: no host's files
      void build({ server: site(), entry, host: 'netlify' })
    }
    void typed
  })

  test("from JavaScript, 'server' or 'binary' without an entry fails before building anything, saying to pass one", async () => {
    const out = join(folder, 'no-entry-dist')
    for (const target of [undefined, 'binary'] as const)
      await expect(
        // @ts-expect-error the types refuse it; this is a build from JavaScript
        build({ server: site(), target, out }),
      ).rejects.toThrow(
        "windmill: build: target 'server' and 'binary' run an entry; pass entry: './src/main.ts'",
      )
    expect(await stat(out).catch(() => null)).toBeNull()
  })

  test("'static' writes public/ and the manifest, and no server", async () => {
    await builtStatic('static-dist')
    const files = await tree(join(folder, 'static-dist'))

    expect(files.filter((f) => f.startsWith('server/'))).toEqual([
      'server/manifest.json',
    ])
    expect(files).toContain('public/en/about.html')
    expect(files).toContain('public/es/404.html')
  })

  test('each page carries its policy in a <meta>, naming its inline scripts and styles by hash, and each built script by the hash its integrity checks, with no nonce left', async () => {
    await builtStatic('meta-dist')
    const page = await readFile(
      join(folder, 'meta-dist', 'public', 'es', 'acerca.html'),
      'utf8',
    )
    const hash = (text: string | Uint8Array) =>
      `sha256-${createHash('sha256').update(text).digest('base64')}`
    const manifest = JSON.parse(
      await readFile(
        join(folder, 'meta-dist', 'server', 'manifest.json'),
        'utf8',
      ),
    )
    const script = manifest.assets['/app.js']
    const file = hash(
      await readFile(join(folder, 'meta-dist', 'public', script.slice(1))),
    )

    expect(page).toContain(
      `<script type="module" src="${script}" integrity="${file}"></script>`,
    )
    expect(page).toContain(
      `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' '${file}' '${hash("window.lang = 'es'")}'; style-src 'self' '${hash('p { color: navy }')}'">`,
    )
    expect(page.indexOf('<meta http-equiv')).toBeLessThan(
      page.indexOf('<script'),
    )
    expect(page).not.toContain('nonce')
  })

  test('under hashes, a page gets an import map before its scripts giving the integrity of every chunk they import, statically or with import(), and the policy names the chunks and the map by hash', async () => {
    const src = join(folder, 'import-map')
    await put(
      join(src, 'shared.ts'),
      `export const shared = 'shared'.repeat(3)\n`,
    )
    await put(
      join(src, 'a.ts'),
      `import { shared } from './shared'\nconsole.log(shared, import('./later'))\n`,
    )
    await put(
      join(src, 'b.ts'),
      `import { shared } from './shared'\nconsole.log(shared + 1)\n`,
    )
    await put(join(src, 'later.ts'), `export const later = 2\n`)
    const router = boat().get('/', {
      page: (ctx) =>
        html(
          `<head><meta charset="utf-8"><script type="module" src="${ctx.asset('/a.js')}" nonce="${ctx.nonce}"></script></head>`,
        ),
      prerender: true,
    })
    const out = join(folder, 'import-map-dist')
    const log = spyOn(console, 'log').mockImplementation(() => {})
    try {
      await build({
        server: keep({
          router,
          scripts: [
            { entry: join(src, 'a.ts'), at: '/a.js' },
            { entry: join(src, 'b.ts'), at: '/b.js' },
          ],
          securityHeaders: {
            csp: { 'script-src': ["'self'", 'nonce', "'strict-dynamic'"] },
          },
        }),
        out,
        entry: join(folder, 'src', 'main.ts'),
      })
    } finally {
      log.mockRestore()
    }
    const manifest = JSON.parse(
      await readFile(join(out, 'server', 'manifest.json'), 'utf8'),
    )
    const page = await readFile(join(out, 'public', 'index.html'), 'utf8')
    const hash = (text: string | Uint8Array) =>
      `sha256-${createHash('sha256').update(text).digest('base64')}`
    const fileHash = async (url: string) =>
      hash(await readFile(join(out, 'public', url.slice(1))))
    const shared = manifest.preloads['/a.js'][0]
    const later = (await readdir(join(out, 'public', '_built')))
      .map((name) => `/_built/${name}`)
      .find((url) => /chunk-.*\.js$/.test(url) && url !== shared)!
    const chunks = [shared, later].sort()
    const map = JSON.stringify({
      integrity: Object.fromEntries(
        await Promise.all(
          chunks.map(async (url) => [url, await fileHash(url)]),
        ),
      ),
    })
    const scriptSrc = /script-src ([^;"]*)/.exec(page)![1]!.split(' ')

    expect(page).toContain(`<script type="importmap">${map}</script>`)
    expect(page.indexOf('<script type="importmap">')).toBeLessThan(
      page.indexOf('<script type="module"'),
    )
    expect(scriptSrc).toEqual(
      expect.arrayContaining([
        `'${await fileHash(manifest.assets['/a.js'])}'`,
        `'${await fileHash(shared)}'`,
        `'${await fileHash(later)}'`,
        `'${hash(map)}'`,
      ]),
    )
  })

  /** A site whose one page loads a built script that imports a chunk with import(), its head written by `head` (given the script's tag), built into `<name>-dist`. */
  async function builtWithChunk(
    name: string,
    head: (script: string, nonce: string | undefined) => string,
    securityHeaders: Parameters<typeof keep>[0]['securityHeaders'],
  ) {
    const src = join(folder, name)
    await put(join(src, 'app.ts'), `console.log(import('./later'))\n`)
    await put(join(src, 'later.ts'), `export const later = 2\n`)
    const site = () =>
      keep({
        router: boat().get('/', {
          page: (ctx) =>
            html(
              `<head><meta charset="utf-8">${head(`<script type="module" src="${ctx.asset('/app.js')}" nonce="${ctx.nonce}"></script>`, ctx.nonce)}</head>`,
            ),
          prerender: true,
        }),
        scripts: { entry: join(src, 'app.ts'), at: '/app.js' },
        securityHeaders,
      })
    const out = join(folder, `${name}-dist`)
    const log = spyOn(console, 'log').mockImplementation(() => {})
    try {
      await build({
        server: site(),
        out,
        entry: join(folder, 'src', 'main.ts'),
      })
    } finally {
      log.mockRestore()
    }
    const page = await readFile(join(out, 'public', 'index.html'), 'utf8')
    const chunk = (await readdir(join(out, 'public', '_built')))
      .map((file) => `/_built/${file}`)
      .find((url) => /chunk-.*\.js$/.test(url))!
    const chunkHash = `sha256-${createHash('sha256')
      .update(await readFile(join(out, 'public', chunk.slice(1))))
      .digest('base64')}`
    return { site, out, page, chunk, chunkHash }
  }

  const hashOf = (text: string) =>
    `sha256-${createHash('sha256').update(text).digest('base64')}`

  test("a report-only policy gets the import map too: the chunks' and the map's hashes go in the report-only header keep sends", async () => {
    const { site, out, page, chunk, chunkHash } = await builtWithChunk(
      'report-only-map',
      (script) => script,
      {
        csp: { 'script-src': ["'self'", 'nonce', "'strict-dynamic'"] },
        reportOnly: true,
      },
    )
    const map = JSON.stringify({ integrity: { [chunk]: chunkHash } })
    const server = await site().listen(0, { built: out })
    const response = await fetch(server.url!)
    await response.body?.cancel()
    await server.stop()
    const header = response.headers.get('content-security-policy-report-only')

    expect(page).toContain(`<script type="importmap">${map}</script>`)
    expect(header).toContain(`'${chunkHash}'`)
    expect(header).toContain(`'${hashOf(map)}'`)
  })

  test("under hashes, the app's own import map is merged into the build's: its imports and scopes kept, the chunks' integrity added, an integrity it wrote kept, its own map gone and the merged one named by hash", async () => {
    const own = {
      imports: { greet: '/greet.js' },
      scopes: { '/old/': { greet: '/old-greet.js' } },
      integrity: { '/greet.js': 'sha256-written-by-the-app' },
    }
    const { page, chunk, chunkHash } = await builtWithChunk(
      'app-import-map',
      (script, nonce) =>
        `<script type="importmap" nonce="${nonce}">${JSON.stringify(own)}</script>${script}`,
      { csp: { 'script-src': ["'self'", 'nonce', "'strict-dynamic'"] } },
    )
    const merged = JSON.stringify({
      ...own,
      integrity: { ...own.integrity, [chunk]: chunkHash },
    })
    const scriptSrc = /script-src ([^;"]*)/.exec(page)![1]!.split(' ')

    expect(page.match(/<script type="importmap">/g)).toHaveLength(1)
    expect(page).toContain(`<script type="importmap">${merged}</script>`)
    expect(scriptSrc).toEqual(
      expect.arrayContaining([`'${chunkHash}'`, `'${hashOf(merged)}'`]),
    )
    expect(scriptSrc).not.toContain(`'${hashOf(JSON.stringify(own))}'`)
  })

  test("under hashes, an app's import map that isn't a JSON object fails the build, naming the page", async () => {
    await expect(
      builtWithChunk(
        'broken-import-map',
        (script) => `<script type="importmap">{ imports: }</script>${script}`,
        { csp: { 'script-src': ["'self'", 'nonce'] } },
      ),
    ).rejects.toThrow(
      '  - page http://localhost/ (route /) has an import map that',
    )
  })

  test("a report-only policy stays out of the page (a <meta> can't report only): the manifest keeps each page's hashes, for keep's header", async () => {
    const router = boat().get('/', {
      page: (ctx) =>
        html(
          `<script type="module" src="${ctx.asset('/app.js')}"></script><style nonce="${ctx.nonce}">p { color: navy }</style>`,
        ),
      prerender: true,
    })
    const out = join(folder, 'report-only-dist')
    const log = spyOn(console, 'log').mockImplementation(() => {})
    try {
      await build({
        server: keep({
          router,
          scripts: { entry: join(folder, 'src', 'client.ts'), at: '/app.js' },
          securityHeaders: {
            csp: { 'script-src': ["'self'", 'nonce'], 'style-src': ['nonce'] },
            reportOnly: true,
          },
        }),
        out,
        entry: join(folder, 'src', 'main.ts'),
      })
    } finally {
      log.mockRestore()
    }
    const manifest = JSON.parse(
      await readFile(join(out, 'server', 'manifest.json'), 'utf8'),
    )
    const page = await readFile(join(out, 'public', 'index.html'), 'utf8')
    const hash = (text: string | Uint8Array) =>
      `sha256-${createHash('sha256').update(text).digest('base64')}`
    const script = manifest.assets['/app.js']
    const file = hash(await readFile(join(out, 'public', script.slice(1))))

    expect(page).not.toContain('<meta http-equiv')
    expect(page).not.toContain('nonce')
    expect(page).toContain(`integrity="${file}"`)
    expect(manifest.reportOnly).toEqual({
      '/': { scripts: [file], styles: [hash('p { color: navy }')] },
    })
  })

  test("a report-only policy with a static host's files fails the build: one header rule per page would pass the host's limits", async () => {
    const router = boat().get('/', {
      page: () => html('home'),
      prerender: true,
    })

    await expect(
      build({
        server: keep({
          router,
          securityHeaders: {
            csp: { 'script-src': ["'self'"] },
            reportOnly: true,
          },
        }),
        out: join(folder, 'report-only-host-dist'),
        target: 'static',
        host: 'netlify',
      }),
    ).rejects.toThrow(
      "  - the pages have a report-only policy, which travels as a header with each page's own hashes: a static host's files would need a rule per page, past what hosts read; build with target 'server', or drop reportOnly",
    )
  })

  test("with 'static', a link only the server answers is broken", async () => {
    const failed = build({
      server: site('<a href="/search">search</a>'),
      out: join(folder, 'static-broken'),
      assets: ['/fonts/body.woff2', '/media/a.png'],
      target: 'static',
    })

    await expect(failed).rejects.toThrow(
      'windmill: build: 2 problems; nothing was written:\n' +
        '  - http://localhost/en/about links /search, which no page or file of the build holds: a static site has no server to answer it\n' +
        '  - http://localhost/es/acerca links /search, which no page or file of the build holds: a static site has no server to answer it',
    )
  })

  test("host 'cloudflare' writes _headers, detaching Cache-Control before each rule sets it, one rule for every hashed file, and _redirects with their codes", async () => {
    await builtStatic('cloudflare-dist', { host: 'cloudflare' })
    const pub = join(folder, 'cloudflare-dist', 'public')
    const cached = (path: string) =>
      `${path}\n  ! cache-control\n  cache-control: ${A_YEAR}\n`

    expect(await readFile(join(pub, '_headers'), 'utf8')).toBe(
      [
        `/*\n${security.map(([n, v]) => `  ${n}: ${v}\n`).join('')}`,
        cached('/_built/*'),
        cached('/media/*'),
      ].join('\n'),
    )
    expect(await readFile(join(pub, '_redirects'), 'utf8')).toBe(
      '/en/about-us /en/about 301\n' +
        '/es/nosotros /es/acerca 301\n' +
        '/old/* /en/:splat 302\n',
    )
  })

  test("host 'netlify' writes _headers and _redirects, with each language's not-found page", async () => {
    await builtStatic('netlify-dist', { host: 'netlify' })
    const pub = join(folder, 'netlify-dist', 'public')
    const cached = (path: string) => `${path}\n  cache-control: ${A_YEAR}\n`

    expect(await readFile(join(pub, '_headers'), 'utf8')).toBe(
      [
        `/*\n${security.map(([n, v]) => `  ${n}: ${v}\n`).join('')}`,
        cached('/_built/*'),
        cached('/media/*'),
      ].join('\n'),
    )
    expect(await readFile(join(pub, '_redirects'), 'utf8')).toBe(
      '/en/about-us /en/about 301\n' +
        '/es/nosotros /es/acerca 301\n' +
        '/old/* /en/:splat 302\n' +
        '/en/* /en/404.html 404\n' +
        '/es/* /es/404.html 404\n',
    )
  })

  test("host 'vercel' writes vercel.json: headers, redirects and clean URLs", async () => {
    await builtStatic('vercel-dist', { host: 'vercel' })
    const pub = join(folder, 'vercel-dist', 'public')
    const cached = (source: string) => ({
      source,
      headers: [{ key: 'cache-control', value: A_YEAR }],
    })

    expect(
      JSON.parse(await readFile(join(pub, 'vercel.json'), 'utf8')),
    ).toEqual({
      cleanUrls: true,
      headers: [
        {
          source: '/(.*)',
          headers: security.map(([key, value]) => ({ key, value })),
        },
        cached('/_built/(.*)'),
        cached('/media/(.*)'),
      ],
      redirects: [
        { source: '/en/about-us', destination: '/en/about', statusCode: 301 },
        { source: '/es/nosotros', destination: '/es/acerca', statusCode: 301 },
        { source: '/old/:splat*', destination: '/en/:splat*', statusCode: 302 },
      ],
    })
  })

  test("a host's files the build can't write faithfully fail it: a host without 'static', a redirect a function works out, over Cloudflare's 100 header rules, pages at several hosts, a host file of the app's own", async () => {
    const entry = join(folder, 'src', 'main.ts')
    const router = boat()
      .get('/', { load: () => null, page: () => html('home'), prerender: true })
      .redirect('/lookup/:id', (ctx) => `/${ctx.params.id}`)
    const many = Array.from({ length: 100 }, (_, i) => ({
      dir: join(folder, 'media'),
      at: `/many/${i}`,
      cache: 60_000,
    }))

    await expect(
      // @ts-expect-error the types refuse it; this is a build from JavaScript
      build({ server: site(), entry, host: 'netlify' }),
    ).rejects.toThrow(
      "windmill: build: host writes a static host's files; build with target: 'static'",
    )
    await expect(
      build({
        server: keep({ router }),
        target: 'static',
        host: 'netlify',
        out: join(folder, 'function-dist'),
      }),
    ).rejects.toThrow(
      "  - the redirect from /lookup/:id is worked out by a function, which a static host can't run; redirect to a path or a route()",
    )
    await expect(
      build({
        server: keep({
          router: boat().get('/', {
            page: () => html('home'),
            prerender: true,
          }),
          static: many,
        }),
        target: 'static',
        host: 'cloudflare',
        out: join(folder, 'many-dist'),
      }),
    ).rejects.toThrow(
      '  - Cloudflare reads 100 header rules and these need 102; keep fewer static folders with a cache rule',
    )

    const arcade = route('arcade', { en: '/arcade', es: '/arcade' })
    const perHost = boat({
      languages: ['en', 'es'],
      langFrom: 'subdomain',
    }).get(arcade, {
      load: () => null,
      page: () => html('arcade'),
      prerender: true,
    })
    await expect(
      build({
        server: keep({ router: perHost }),
        target: 'static',
        host: 'vercel',
        origin: 'https://museo.mx',
        out: join(folder, 'per-host-dist'),
      }),
    ).rejects.toThrow(
      "  - the pages live at several hosts (en.museo.mx, es.museo.mx, museo.mx), a site each: publish each host's folder with its host's files written by hand",
    )
    await put(join(folder, 'public', '_redirects'), '/a /b\n')
    await expect(
      build({
        server: site(),
        target: 'static',
        host: 'netlify',
        out: join(folder, 'own-dist'),
        assets: ['/fonts/body.woff2', '/media/a.png'],
      }),
    ).rejects.toThrow(
      '  - a static folder has /_redirects, which the build writes for netlify; remove yours, or build without host',
    )
    await rm(join(folder, 'public', '_redirects'))
  })

  test("over a host's number of redirects fails the build: Cloudflare 2,000 static and 100 with a param or *, Vercel 2,048", async () => {
    const withRedirects = (fixed: number, dynamic: number) => {
      const router = boat().get('/', {
        page: () => html('home'),
        prerender: true,
      })
      for (let i = 0; i < fixed; i++) router.redirect(`/old/${i}`, '/')
      for (let i = 0; i < dynamic; i++) router.redirect(`/old-${i}/:id`, '/')
      return keep({ router })
    }
    const built = (
      host: 'cloudflare' | 'vercel',
      server: ReturnType<typeof keep>,
    ) =>
      build({
        server,
        target: 'static',
        host,
        out: join(folder, `redirects-${host}-dist`),
      })

    await expect(built('cloudflare', withRedirects(2001, 101))).rejects.toThrow(
      '  - Cloudflare reads 2000 redirects without a param or * and 100 with one, and these are 2001 and 101; redirect fewer paths, or with a pattern',
    )
    await expect(built('vercel', withRedirects(2049, 0))).rejects.toThrow(
      '  - Vercel reads 2048 redirects and these are 2049; redirect fewer paths, or with a pattern',
    )
  })

  test("with a host, a link to a declared redirect passes: the host's own rules answer it", async () => {
    const log = spyOn(console, 'log').mockImplementation(() => {})
    try {
      await build({
        server: site('<a href="/en/about-us">us</a><a href="/old/x">old</a>'),
        out: join(folder, 'redirect-link-dist'),
        assets: ['/fonts/body.woff2', '/media/a.png'],
        target: 'static',
        host: 'netlify',
      })
    } finally {
      log.mockRestore()
    }

    await expect(
      build({
        server: site('<a href="/en/about-us">us</a>'),
        out: join(folder, 'redirect-link-bare-dist'),
        assets: ['/fonts/body.woff2', '/media/a.png'],
        target: 'static',
      }),
    ).rejects.toThrow(
      'http://localhost/en/about links /en/about-us, which no page or file of the build holds: a static site has no server to answer it',
    )
  })

  test("with a host, a link a declared redirect's :param can't take (an empty segment) is broken, as boat reads it", async () => {
    const router = boat()
      .get('/', {
        page: () => html('<a href="/old//info">old</a>'),
        prerender: true,
      })
      .redirect('/old/:id/info', '/')

    await expect(
      build({
        server: keep({ router }),
        out: join(folder, 'empty-param-dist'),
        target: 'static',
        host: 'netlify',
      }),
    ).rejects.toThrow(
      'http://localhost/ links /old//info, which no page or file of the build holds',
    )
  })

  test("'binary' compiles one executable that serves the build inside it, loading no .env and no bunfig.toml, with public/ still written", async () => {
    const app = join(folder, 'binary')
    const source = (path: string) =>
      JSON.stringify(join(import.meta.dir, '..', '..', path))
    await put(join(app, 'package.json'), '{ "name": "@museo/tiny-museum" }')
    await put(join(app, 'src', 'client.ts'), `console.log('client')\n`)
    await put(
      join(app, 'src', 'server.ts'),
      `import { boat } from ${source('shared/boat')}\n` +
        `import { keep } from ${source('server/keep/keep')}\n` +
        `const page = (body: string) => new Response('<!doctype html>' + body, { headers: { 'content-type': 'text/html; charset=utf-8' } })\n` +
        `const router = boat()\n` +
        `  .get('/', { page: (ctx) => page('<script type="module" src="' + ctx.asset('/app.js') + '"></script><p>home</p>'), prerender: true })\n` +
        `  .get('/env', () => new Response(process.env.SECRET ?? 'unset'))\n` +
        `export const server = keep({ router, scripts: { entry: ${JSON.stringify(join(app, 'src', 'client.ts'))}, at: '/app.js' } })\n`,
    )
    await put(
      join(app, 'src', 'main.ts'),
      `import { server } from './server'\nawait server.listen(0, { built: './dist' })\n`,
    )
    const { server } = await import(join(app, 'src', 'server.ts'))
    const log = spyOn(console, 'log').mockImplementation(() => {})
    const started = performance.now()
    try {
      await build({
        server,
        entry: join(app, 'src', 'main.ts'),
        out: join(app, 'dist'),
        target: 'binary',
      })
    } finally {
      log.mockRestore()
    }
    console.info(
      `windmill: binary built in ${Math.round(performance.now() - started)} ms`,
    )
    const files = await tree(join(app, 'dist'))
    const { assets } = JSON.parse(
      await readFile(join(app, 'dist', 'server', 'manifest.json'), 'utf8'),
    )

    // run from a folder with no build, an .env and a bunfig.toml: what it serves comes from inside it
    const elsewhere = join(folder, 'elsewhere')
    await put(join(elsewhere, '.env'), 'SECRET=leaked\n')
    await put(join(elsewhere, 'bunfig.toml'), 'preload = ["./leak.ts"]\n')
    await put(join(elsewhere, 'leak.ts'), `process.env.SECRET = 'preloaded'\n`)
    const running = Bun.spawn([join(app, 'dist', 'server', 'tiny-museum')], {
      cwd: elsewhere,
      stdout: 'pipe',
    })
    try {
      let said = ''
      const reader = running.stdout.getReader()
      while (!/listening on (\S+)/.test(said)) {
        const { value, done } = await reader.read()
        if (done) break
        said += new TextDecoder().decode(value)
      }
      const url = /listening on (\S+)/.exec(said)![1]!
      const home = await fetch(url)
      const script = await fetch(new URL(assets['/app.js'], url))
      const env = await fetch(new URL('/env', url))

      expect(files).toContain('server/tiny-museum')
      expect(files).toContain('public/index.html')
      expect(files).not.toContain('server/index.js')
      expect(await home.text()).toContain('<p>home</p>')
      expect(script.headers.get('cache-control')).toContain('immutable')
      expect(await script.text()).toContain('client')
      expect(await env.text()).toBe('unset')
    } finally {
      running.kill()
      await running.exited
    }
  }, 60_000)

  test("bridge's script is built with the app's: 'server' and 'binary' serve it at the URL ctx.asset gives, bundling nothing from Nexo's src/", async () => {
    const app = join(folder, 'bridged')
    const source = (path: string) =>
      JSON.stringify(join(import.meta.dir, '..', '..', path))
    await put(join(app, 'package.json'), '{ "name": "bridged" }')
    await put(
      join(app, 'src', 'server.ts'),
      `import { boat } from ${source('shared/boat')}\n` +
        `import { keep } from ${source('server/keep/keep')}\n` +
        `import { bridge } from ${source('server/bridge')}\n` +
        `const page = (body: string) => new Response('<!doctype html>' + body, { headers: { 'content-type': 'text/html; charset=utf-8' } })\n` +
        `const router = boat().get('/', { page: (ctx) => page('<script type="module" src="' + ctx.asset('/_nexo/bridge.js') + '"></script>'), prerender: true })\n` +
        `export const server = keep({ router }).use(bridge())\n`,
    )
    await put(
      join(app, 'src', 'main.ts'),
      `import { server } from './server'\nawait server.listen(0, { built: './dist-' + process.argv[2] })\n`,
    )
    const { server } = await import(join(app, 'src', 'server.ts'))

    for (const target of ['server', 'binary'] as const) {
      const out = join(app, `dist-${target}`)
      const log = spyOn(console, 'log').mockImplementation(() => {})
      try {
        await build({ server, entry: join(app, 'src', 'main.ts'), out, target })
      } finally {
        log.mockRestore()
      }
      const { assets } = JSON.parse(
        await readFile(join(out, 'server', 'manifest.json'), 'utf8'),
      )
      const command =
        target === 'server'
          ? ['bun', join(out, 'server', 'index.js'), target]
          : [join(out, 'server', 'bridged'), target]
      const running = Bun.spawn(command, {
        cwd: app,
        stdout: 'pipe',
        stderr: 'pipe',
      })
      try {
        let said = ''
        const reader = running.stdout.getReader()
        while (!/listening on (\S+)/.test(said)) {
          const { value, done } = await reader.read()
          if (done) break
          said += new TextDecoder().decode(value)
        }
        // ended without listening: what it said on stderr is why
        if (!said.includes('listening on'))
          throw new Error(await new Response(running.stderr).text())
        const url = /listening on (\S+)/.exec(said)![1]!
        const home = await (await fetch(url)).text()
        const script = await fetch(new URL(assets['/_nexo/bridge.js'], url))

        expect(assets['/_nexo/bridge.js']).toMatch(/^\/_built\/[^/]+\.js$/)
        expect(home).toContain(`src="${assets['/_nexo/bridge.js']}"`)
        expect(script.status).toBe(200)
        expect(script.headers.get('cache-control')).toContain('immutable')
      } finally {
        running.kill()
        await running.exited
      }
    }
  }, 120_000)

  test("a built page that writes bridge's script at /_nexo/bridge.js stops the build: in production only ctx.asset's URL exists", async () => {
    const router = boat().get('/', {
      page: () =>
        html('<script type="module" src="/_nexo/bridge.js"></script>'),
      prerender: true,
    })
    await expect(
      build({
        server: keep({ router }).use(bridge()),
        target: 'static',
        out: join(folder, 'fixed-bridge-dist'),
      }),
    ).rejects.toThrow(
      "http://localhost/ links /_nexo/bridge.js, a script's path in development only; write ctx.asset('/_nexo/bridge.js')",
    )
  })

  test("the app's script and bridge's, from Nexo's folder outside the app, are named right under /_built/: no folder of the disk reaches their URLs", async () => {
    const router = boat().get('/', {
      page: (ctx) =>
        html(
          `<script type="module" src="${ctx.asset('/app.js')}"></script>` +
            `<script type="module" src="${ctx.asset('/_nexo/bridge.js')}"></script>`,
        ),
      prerender: true,
    })
    const scripts = { entry: join(folder, 'src', 'client.ts'), at: '/app.js' }
    const out = join(folder, 'flat-dist')
    const log = spyOn(console, 'log').mockImplementation(() => {})
    try {
      await build({
        server: keep({ router, scripts }).use(bridge()),
        target: 'static',
        out,
      })
    } finally {
      log.mockRestore()
    }
    const { assets } = JSON.parse(
      await readFile(join(out, 'server', 'manifest.json'), 'utf8'),
    )

    expect(assets['/app.js']).toMatch(/^\/_built\/[^/]+\.js$/)
    expect(assets['/_nexo/bridge.js']).toMatch(/^\/_built\/[^/]+\.js$/)
  })

  test("two scripts at one path stop the build, a hook's too: the page could name only one", async () => {
    const server = keep({ router: boat() }).use(bridge()).use(bridge())
    const { entry } = server.setup.scripts[0]!
    await expect(
      build({ server, target: 'static', out: join(folder, 'twin-dist') }),
    ).rejects.toThrow(
      `windmill: build: scripts at "/_nexo/bridge.js" (${entry}) and scripts at "/_nexo/bridge.js" (${entry}) share a path; give one another path`,
    )
  })
})

describe('serviceWorker', () => {
  const router = () =>
    boat().get('/', {
      load: () => null,
      page: () => html('home'),
      prerender: true,
    })
  const pieces = join(
    import.meta.dir,
    '..',
    '..',
    'client',
    'windmill',
    'service-worker.ts',
  )

  /** The app's worker: it hands the list it was built with to whoever runs it. */
  async function worker(): Promise<string> {
    const entry = join(folder, 'src', 'service-worker.ts')
    await put(
      entry,
      `import { built } from ${JSON.stringify(pieces)}\n;(globalThis as any).builtList = built\n`,
    )
    return entry
  }

  test('is bundled at /sw.js, unhashed, as one classic script carrying the list: the version, the hashed files but their maps, the prerendered pages', async () => {
    const out = join(folder, 'worker-dist')
    await built({ out, serviceWorker: await worker() })
    const manifest = JSON.parse(
      await readFile(join(out, 'server', 'manifest.json'), 'utf8'),
    )
    const code = await readFile(join(out, 'public', 'sw.js'), 'utf8')
    new Function(code)() // a classic script: an import or export would not even parse

    const hashed = (await tree(join(out, 'public')))
      .filter((f) => f.startsWith('_built/') && /\.(js|css|png|woff2)$/.test(f))
      .map((f) => `/${f}`)

    expect(manifest.serviceWorker).toBe('/sw.js')
    expect((globalThis as any).builtList).toEqual({
      version: manifest.version,
      immutable: hashed,
      pages: manifest.pages,
    })
  })

  test('keep sends /sw.js with no-cache', async () => {
    const out = join(folder, 'worker-keep-dist')
    const server = keep({ router: router(), static: join(folder, 'public') })
    const log = spyOn(console, 'log').mockImplementation(() => {})
    await build({
      server,
      out,
      entry: join(folder, 'src', 'main.ts'),
      serviceWorker: await worker(),
    })
    const listening = await server.listen(0, { built: out })
    log.mockRestore()
    try {
      const sw = await fetch(new URL('/sw.js', listening.url!))

      expect(sw.status).toBe(200)
      expect(sw.headers.get('cache-control')).toBe('no-cache')
    } finally {
      await listening.stop()
    }
  })

  test("each static host's files send /sw.js with no-cache", async () => {
    const entry = await worker()
    const written = async (host: 'cloudflare' | 'netlify' | 'vercel') => {
      const out = join(folder, `worker-${host}-dist`)
      const log = spyOn(console, 'log').mockImplementation(() => {})
      try {
        await build({
          server: keep({ router: router() }),
          out,
          target: 'static',
          host,
          serviceWorker: entry,
        })
      } finally {
        log.mockRestore()
      }
      const name = host === 'vercel' ? 'vercel.json' : '_headers'
      return readFile(join(out, 'public', name), 'utf8')
    }

    expect(await written('cloudflare')).toContain(
      '/sw.js\n  ! cache-control\n  cache-control: no-cache\n',
    )
    expect(await written('netlify')).toContain(
      '/sw.js\n  cache-control: no-cache\n',
    )
    expect(JSON.parse(await written('vercel')).headers).toContainEqual({
      source: '/sw.js',
      headers: [{ key: 'cache-control', value: 'no-cache' }],
    })
  })

  test('fails the build for pages at several hosts, and for a static file at /sw.js', async () => {
    const entry = await worker()
    const arcade = route('arcade', { en: '/arcade', es: '/arcade' })
    const perHost = boat({
      languages: ['en', 'es'],
      langFrom: 'subdomain',
    }).get(arcade, {
      load: () => null,
      page: () => html('arcade'),
      prerender: true,
    })
    await expect(
      build({
        server: keep({ router: perHost }),
        entry: join(folder, 'src', 'main.ts'),
        origin: 'https://museo.mx',
        out: join(folder, 'worker-hosts-dist'),
        serviceWorker: entry,
      }),
    ).rejects.toThrow(
      "  - the pages live at several hosts (en.museo.mx, es.museo.mx, museo.mx), and one service worker can't list each host's own; build without serviceWorker",
    )

    await put(join(folder, 'public', 'sw.js'), 'self.skipWaiting()\n')
    try {
      await expect(
        build({
          server: keep({ router: router(), static: join(folder, 'public') }),
          entry: join(folder, 'src', 'main.ts'),
          out: join(folder, 'worker-own-dist'),
          serviceWorker: entry,
        }),
      ).rejects.toThrow(
        '  - a static folder has /sw.js, where the build writes serviceWorker; remove yours, or give it to build as serviceWorker',
      )
    } finally {
      await rm(join(folder, 'public', 'sw.js'))
    }
  })
})
