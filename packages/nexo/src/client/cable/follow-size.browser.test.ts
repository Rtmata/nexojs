/**
 * fitCanvas with `worker` and followSize, in real engines: a canvas the
 * page transferred to a module worker keeps the page's CSS size ×
 * density, and island's renderer there the density. Served by the test
 * at http://follow.test.
 */
import { describe, expect, test } from 'bun:test'
import type { Browser, Page, Route } from 'playwright'
import { glEngines } from './gl.fixture'

const entry = new URL('./follow-size.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'esm' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

const FILES: Record<string, { contentType: string; body: string }> = {
  '/': {
    contentType: 'text/html',
    body: '<!doctype html><title>follow</title><body style="margin:0">',
  },
  '/scene.js': { contentType: 'text/javascript', body: code },
}

function serve(route: Route) {
  const file = FILES[new URL(route.request().url()).pathname]
  return file
    ? route.fulfill({ status: 200, ...file })
    : route.fulfill({ status: 404, body: '' })
}

const call = (page: Page, name: string, arg?: unknown) =>
  page.evaluate(
    ([name, arg]) => (window as any).followTest[name as string](arg),
    [name, arg] as const,
  )

/** Everything each engine is asked, in one launch: what the worker has at each step. */
async function results(launch: (typeof glEngines)[number][1]) {
  const browser = await launch()
  try {
    const context = await browser.newContext({ deviceScaleFactor: 2 })
    const page = await context.newPage()
    await page.route('http://follow.test/**', serve)
    await page.goto('http://follow.test/')
    await page.addScriptTag({ url: '/scene.js', type: 'module' })
    await page.waitForFunction(() => (window as any).followTest)
    const started: { ready?: true; error?: string } = await call(page, 'start')
    if (started.error) return { started, steps: [] }
    const first = await call(page, 'read')
    await call(page, 'grow')
    const grown = await call(page, 'read')
    await call(page, 'density', 3)
    const denser = await call(page, 'read')
    return { started, steps: [first, grown, denser] }
  } finally {
    await browser.close()
  }
}

const NO_WORKER_GL =
  "cable: this browser gives no WebGL2 context in a worker (some give a worker's OffscreenCanvas only 2D, as WebKit on Linux and Safari 16 do, or the canvas already has another kind); run cable on the page's thread, on the same OffscreenCanvas"

for (const [name, launch, skip] of glEngines) {
  const got = skip ? null : await results(launch)
  const noWorkerGl = got?.started.error === NO_WORKER_GL
  describe.skipIf(skip)(`followSize in ${name}`, () => {
    // WebKit's Linux build gives a worker's OffscreenCanvas no WebGL (see
    // island/worker.browser.test.ts): no cable there to follow the size.
    test.skipIf(noWorkerGl)(
      `the worker's canvas and renderer follow the page's CSS size and density${noWorkerGl ? ` (skipped: ${name} gives no WebGL2 on an OffscreenCanvas in a worker)` : ''}`,
      () => {
        expect(got!.started).toEqual({ ready: true })
        expect(got!.steps).toEqual([
          [200, 100, 2], // 100 × 50 CSS pixels at density 2
          [300, 100, 2], // grown to 150 wide
          [450, 150, 3], // the density now 3
        ])
      },
    )
  })
}
