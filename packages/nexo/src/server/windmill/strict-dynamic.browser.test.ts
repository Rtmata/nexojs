/**
 * A built page under a policy with `'strict-dynamic'`, in Chromium,
 * Firefox and WebKit through Playwright. There `'self'` is ignored, and a
 * built page has no nonce: its script runs because the build names it by
 * the hash its `integrity` checks, the script that one adds runs because a
 * trusted script added it, and the chunks it imports (one shared with a
 * second entry, one loaded by `import()`) run because the page's import
 * map gives their integrity and the policy names them by it. The app
 * writes an import map of its own, mapping a bare specifier to a file of
 * the site with the integrity it gives it (and the policy names): the
 * build merges it into its own, so both the chunks and that file run.
 * bridge's script, named by `ctx.asset` as the app's are, runs the same
 * way: built with them, by its integrity.
 */
import { afterAll, expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, firefox, webkit, type BrowserType } from 'playwright'
import { boat } from '../../shared/boat'
import { bridge } from '../bridge'
import { keep } from '../keep'
import { build } from './build'

const folder = await mkdtemp(join(tmpdir(), 'windmill-strict-dynamic-'))
await mkdir(join(folder, 'src'))
await writeFile(join(folder, 'src', 'main.ts'), 'export {}\n')
await writeFile(
  join(folder, 'src', 'client.ts'),
  `import { shared } from './shared'\ndocument.body.dataset.ran = 'script'\ndocument.body.dataset.shared = shared()\nimport('./lazy').then((lazy) => lazy.mark())\nimport(document.body.dataset.greet!).then((greet) => greet.mark())\nconst late = document.createElement('script')\nlate.src = '/late.js'\ndocument.head.append(late)\n`,
)
await writeFile(
  join(folder, 'src', 'other.ts'),
  `import { shared } from './shared'\nconsole.log(shared())\n`,
)
await writeFile(
  join(folder, 'src', 'shared.ts'),
  `export const shared = () => 'chunk'\n`,
)
await writeFile(
  join(folder, 'src', 'lazy.ts'),
  `export const mark = () => { document.body.dataset.lazy = 'imported' }\n`,
)
await mkdir(join(folder, 'public'))
await writeFile(
  join(folder, 'public', 'late.js'),
  `document.body.dataset.later = 'added'\n`,
)
const greet = `export const mark = () => { document.body.dataset.greeted = 'mapped' }\n`
await writeFile(join(folder, 'public', 'greet.js'), greet)
const greetHash = `sha256-${createHash('sha256').update(greet).digest('base64')}`
const ownMap = JSON.stringify({
  imports: { greet: '/greet.js' },
  integrity: { '/greet.js': greetHash },
})

function site() {
  const router = boat().get('/', {
    page: (ctx) =>
      new Response(
        `<!doctype html><html><head><meta charset="utf-8"><script type="importmap" nonce="${ctx.nonce}">${ownMap}</script><script type="module" src="${ctx.asset('/app.js')}" nonce="${ctx.nonce}"></script><script type="module" src="${ctx.asset('/_nexo/bridge.js')}" nonce="${ctx.nonce}"></script></head><body data-greet="greet"></body></html>`,
        { headers: { 'content-type': 'text/html; charset=utf-8' } },
      ),
    prerender: true,
  })
  return keep({
    router,
    static: join(folder, 'public'),
    scripts: [
      { entry: join(folder, 'src', 'client.ts'), at: '/app.js' },
      { entry: join(folder, 'src', 'other.ts'), at: '/other.js' },
    ],
    securityHeaders: {
      csp: {
        'default-src': ["'self'"],
        'script-src': ["'self'", 'nonce', "'strict-dynamic'", `'${greetHash}'`],
      },
    },
  }).use(bridge())
}

const log = console.log
console.log = () => {} // the build's summary line
await build({
  server: site(),
  entry: join(folder, 'src', 'main.ts'),
  out: join(folder, 'dist'),
})
console.log = log
const server = await site().listen(0, { built: join(folder, 'dist') })

afterAll(async () => {
  await server.stop()
  await rm(folder, { recursive: true })
})

test("bridge's script carries its integrity, and the page's policy names it by that hash", async () => {
  const { assets } = JSON.parse(
    await readFile(join(folder, 'dist', 'server', 'manifest.json'), 'utf8'),
  )
  const html = await readFile(
    join(folder, 'dist', 'public', 'index.html'),
    'utf8',
  )
  const src = assets['/_nexo/bridge.js']
  const bytes = await readFile(join(folder, 'dist', 'public', src.slice(1)))
  const integrity = `sha256-${createHash('sha256').update(bytes).digest('base64')}`

  expect(html).toContain(`src="${src}"`)
  expect(html).toContain(`integrity="${integrity}"`)
  const policy =
    /<meta http-equiv="Content-Security-Policy" content="([^"]*)"/i.exec(
      html,
    )?.[1]
  expect(policy).toContain(`'${integrity}'`)
})

const engines: [string, BrowserType][] = [
  ['chromium', chromium],
  ['firefox', firefox],
  ['webkit', webkit],
]

for (const [name, engine] of engines) {
  test(`a built page with 'strict-dynamic' runs its script, the script it adds, the chunks it imports, the file the app's own import map names and bridge's script, in ${name}`, async () => {
    const browser = await engine.launch()
    try {
      const page = await browser.newPage()
      await page.addInitScript(`
        window.violations = []
        document.addEventListener('securitypolicyviolation', (event) =>
          window.violations.push(event.effectiveDirective + ' ' + event.blockedURI), true)
      `)
      await page.goto(server.url!.href)
      await page.waitForSelector(
        'html[data-bridge-started] body[data-later][data-lazy][data-greeted]',
        {
          state: 'attached',
          timeout: 5000,
        },
      )
      expect(
        await page.evaluate(() => ({
          ran: document.body.dataset.ran,
          later: document.body.dataset.later,
          shared: document.body.dataset.shared,
          lazy: document.body.dataset.lazy,
          greeted: document.body.dataset.greeted,
          violations: (window as any).violations,
        })),
      ).toEqual({
        ran: 'script',
        later: 'added',
        shared: 'chunk',
        lazy: 'imported',
        greeted: 'mapped',
        violations: [],
      })
    } finally {
      await browser.close()
    }
  }, 30_000)
}
