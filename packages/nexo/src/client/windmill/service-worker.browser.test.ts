/**
 * The service worker pieces in Chromium, Firefox and WebKit, on a real
 * build: windmill builds a small site whose worker precaches the hashed
 * files and the pages, answers navigations network first with an offline
 * page, and cleans old caches; keep serves the build, the page registers
 * /sw.js as a classic script, and then the server stops, as a network
 * that is gone (Playwright's setOffline doesn't reach Firefox's worker).
 */
import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  chromium,
  firefox,
  webkit,
  type Browser,
  type BrowserType,
  type Page,
} from 'playwright'
import { boat } from '../../shared/boat'
import { keep } from '../../server/keep/keep'
import { build } from '../../server/windmill/build'

const ENGINES: [string, BrowserType][] = [
  ['Chromium', chromium],
  ['Firefox', firefox],
  ['WebKit', webkit],
]
// launched outside any hook: when a test times out, bun kills every process they started
const browsers = new Map<string, Browser>()
for (const [name, engine] of ENGINES) browsers.set(name, await engine.launch())

let folder: string

/** Writes a file, making its folders. */
async function put(path: string, content: string) {
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, content)
}

const html = (body: string) =>
  new Response(`<!doctype html><meta charset="utf-8">${body}`, {
    headers: { 'content-type': 'text/html; charset=utf-8' },
  })

/** The site: a home naming the script, an about page and the offline page, prerendered, and a search only the server answers. */
function site() {
  const router = boat()
    .get('/', {
      load: () => null,
      page: (_, ctx) =>
        html(
          `<script type="module" src="${ctx.asset('/app.js')}"></script><h1>home</h1>`,
        ),
      prerender: true,
    })
    .get('/about', {
      load: () => null,
      page: () => html('<h1>about</h1>'),
      prerender: true,
    })
    .get('/offline', {
      load: () => null,
      page: () => html('<h1>offline</h1>'),
      prerender: true,
    })
    .get('/search', () => html('<h1>results</h1>'))
  return keep({
    router,
    scripts: { entry: join(folder, 'src', 'client.ts'), at: '/app.js' },
  })
}

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'windmill-sw-'))
  const pieces = JSON.stringify(join(import.meta.dir, 'service-worker.ts'))
  await put(join(folder, 'src', 'client.ts'), `console.log('app')\n`)
  await put(join(folder, 'src', 'main.ts'), `console.log('server')\n`)
  await put(
    join(folder, 'src', 'service-worker.ts'),
    `import { built, cleanOld, networkFirst, precache } from ${pieces}\n` +
      `precache([...built.immutable, ...built.pages])\n` +
      `networkFirst([...built.pages, '/search'], { offline: '/offline' })\n` +
      `cleanOld(built.version)\n`,
  )
})

afterAll(async () => {
  for (const browser of browsers.values()) await browser.close()
  await rm(folder, { recursive: true, force: true })
})

describe.each(ENGINES)('the service worker pieces in %s', (name) => {
  let out: string
  let origin: string
  let stop: () => Promise<void>
  let page: Page
  let manifest: {
    version: string
    pages: string[]
    assets: Record<string, string>
  }

  // a build of its own, served by a server of its own: the tests change its files, and stop it
  beforeAll(async () => {
    out = join(folder, `dist-${name}`)
    const server = site()
    const log = spyOn(console, 'log').mockImplementation(() => {})
    try {
      await build({
        server,
        out,
        entry: join(folder, 'src', 'main.ts'),
        serviceWorker: join(folder, 'src', 'service-worker.ts'),
      })
      const listening = await server.listen(0, { built: out })
      stop = () => listening.stop()
      origin = listening.url!.origin
    } finally {
      log.mockRestore()
    }
    manifest = JSON.parse(
      await readFile(join(out, 'server', 'manifest.json'), 'utf8'),
    )

    // a cache left by an older worker and one of the app's own, then the worker registered as a page registers it, controlling the page once active
    page = await browsers.get(name)!.newPage()
    await page.goto(`${origin}/`)
    await page.evaluate(async () => {
      await (
        await caches.open('windmill-older')
      ).put('/old', new Response('old'))
      await (await caches.open('saved-games')).put('/save', new Response('1'))
      await navigator.serviceWorker.register('/sw.js')
      await navigator.serviceWorker.ready
    })
    await page.waitForFunction(
      () => navigator.serviceWorker.controller !== null,
    )
  }, 30_000)

  afterAll(async () => {
    await page?.close()
    await stop?.().catch(() => {})
  })

  test("the pieces' cache is windmill-<version>; cleanOld deletes only windmill's older ones, the app's own stay, and the worker controls the open page at once", async () => {
    const names = await page.evaluate(() => caches.keys())

    expect(names.sort()).toEqual([
      'saved-games',
      `windmill-${manifest.version}`,
    ])
  })

  test('precache stores the list on install, and answers those files from the cache first', async () => {
    const script = manifest.assets['/app.js']!
    await writeFile(
      join(out, 'public', script.slice(1)),
      `console.log('changed')\n`,
    )
    const stored = await page.evaluate(async (version) => {
      const cache = await caches.open(`windmill-${version}`)
      return (await cache.keys()).map(
        (request) => new URL(request.url).pathname,
      )
    }, manifest.version)
    const hashed = (
      await readdir(join(out, 'public', '_built'), { recursive: true })
    )
      .filter((file) => /\.(js|css)$/.test(file))
      .map((file) => `/_built/${file}`)
    const answered = await page.evaluate(
      (url) => fetch(url).then((r) => r.text()),
      script,
    )

    expect(stored.sort()).toEqual([...hashed, ...manifest.pages].sort())
    expect(answered).toContain('"app"') // the stored copy, not the file changed on disk
  })

  test('networkFirst asks the network for a page, then its stored copy offline, then the offline page', async () => {
    const about = join(out, 'public', 'about.html')
    await writeFile(
      about,
      (await readFile(about, 'utf8')).replace('about', 'about, changed'),
    )

    await page.goto(`${origin}/about`)
    const online = await page.textContent('h1')
    await stop()
    await page.goto(`${origin}/about`)
    const stored = await page.textContent('h1')
    await page.goto(`${origin}/search`)
    const offline = await page.textContent('h1')

    expect(online).toBe('about, changed')
    expect(stored).toBe('about')
    expect(offline).toBe('offline')
  })
})
