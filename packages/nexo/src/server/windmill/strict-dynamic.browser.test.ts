/**
 * A built page under a policy with `'strict-dynamic'`, in Chromium,
 * Firefox and WebKit through Playwright. There `'self'` is ignored, and a
 * built page has no nonce: its script runs because the build names it by
 * the hash its `integrity` checks, and the script that one adds runs
 * because a trusted script added it.
 */
import { afterAll, expect, test } from 'bun:test'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, firefox, webkit, type BrowserType } from 'playwright'
import { boat } from '../../shared/boat'
import { keep } from '../keep'
import { build } from './build'

const folder = await mkdtemp(join(tmpdir(), 'windmill-strict-dynamic-'))
await mkdir(join(folder, 'src'))
await writeFile(join(folder, 'src', 'main.ts'), 'export {}\n')
await writeFile(
  join(folder, 'src', 'client.ts'),
  `document.body.dataset.ran = 'script'\nconst late = document.createElement('script')\nlate.src = '/late.js'\ndocument.head.append(late)\n`,
)
await mkdir(join(folder, 'public'))
await writeFile(
  join(folder, 'public', 'late.js'),
  `document.body.dataset.later = 'added'\n`,
)

function site() {
  const router = boat().get('/', {
    page: (ctx) =>
      new Response(
        `<!doctype html><html><head><meta charset="utf-8"><script type="module" src="${ctx.asset('/app.js')}" nonce="${ctx.nonce}"></script></head><body></body></html>`,
        { headers: { 'content-type': 'text/html; charset=utf-8' } },
      ),
    prerender: true,
  })
  return keep({
    router,
    static: join(folder, 'public'),
    scripts: { entry: join(folder, 'src', 'client.ts'), at: '/app.js' },
    securityHeaders: {
      csp: {
        'default-src': ["'self'"],
        'script-src': ["'self'", 'nonce', "'strict-dynamic'"],
      },
    },
  })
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

const engines: [string, BrowserType][] = [
  ['chromium', chromium],
  ['firefox', firefox],
  ['webkit', webkit],
]

for (const [name, engine] of engines) {
  test(`a built page with 'strict-dynamic' runs its script and the script it adds, in ${name}`, async () => {
    const browser = await engine.launch()
    try {
      const page = await browser.newPage()
      await page.addInitScript(`
        window.violations = []
        document.addEventListener('securitypolicyviolation', (event) =>
          window.violations.push(event.effectiveDirective + ' ' + event.blockedURI), true)
      `)
      await page.goto(server.url!.href)
      await page.waitForSelector('body[data-later]', {
        state: 'attached',
        timeout: 5000,
      })
      expect(
        await page.evaluate(() => ({
          ran: document.body.dataset.ran,
          later: document.body.dataset.later,
          violations: (window as any).violations,
        })),
      ).toEqual({ ran: 'script', later: 'added', violations: [] })
    } finally {
      await browser.close()
    }
  }, 30_000)
}
