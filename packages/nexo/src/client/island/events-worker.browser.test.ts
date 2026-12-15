/**
 * line's events for a scene in a worker, in real engines: Playwright's
 * mouse on the page's canvas, the hit test in the worker, the cursor back
 * on the page. Served at http://events-worker.test (a module worker
 * needs a real origin).
 */
import { describe, expect, test } from 'bun:test'
import type { Page, Route } from 'playwright'
import { glEngines } from '../cable/gl.fixture'

const entry = new URL('./events-worker.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'esm' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

const FILES: Record<string, { contentType: string; body: string }> = {
  '/': {
    contentType: 'text/html',
    body: '<!doctype html><title>events in a worker</title><body style="margin:0">',
  },
  '/scene.js': { contentType: 'text/javascript', body: code },
}

function serve(route: Route) {
  const file = FILES[new URL(route.request().url()).pathname]
  return file
    ? route.fulfill({ status: 200, ...file })
    : route.fulfill({ status: 404, body: '' })
}

/**
 * Waits for `count` entries the worker posted at Playwright's points, and
 * takes them. Chromium runs in a real window: the display's own cursor,
 * where it happens to be, can add entries at other points.
 */
async function logged(page: Page, count: number): Promise<string[]> {
  const ours = (entry: string) => /:(40,40|150,40)$/.test(entry)
  await page.waitForFunction(
    ([count, pattern]) =>
      (window as any).workerLog.filter((e: string) =>
        new RegExp(pattern).test(e),
      ).length >= count,
    [count, ':(40,40|150,40)$'] as const,
  )
  const all: string[] = await page.evaluate(() =>
    (window as any).workerLog.splice(0),
  )
  return all.filter(ours)
}

/** The worker's scene at resolution 2, clicked and left; what it saw and the cursors on the page. */
async function results(launch: (typeof glEngines)[number][1]) {
  const browser = await launch()
  try {
    const page = await browser.newPage()
    await page.route('http://events-worker.test/**', serve)
    await page.goto('http://events-worker.test/')
    await page.addScriptTag({ url: '/scene.js', type: 'module' })
    await page.waitForFunction(() => (window as any).startWorkerScene)
    const started: any = await page.evaluate(() =>
      (window as any).startWorkerScene(2),
    )
    if (started.error) return { error: started.error as string }
    const cursor = () =>
      page.evaluate(() => document.querySelector('canvas')!.style.cursor)
    await page.mouse.move(40, 40)
    const over = await logged(page, 1)
    await page.waitForFunction(
      () => document.querySelector('canvas')!.style.cursor === 'pointer',
    )
    const hovered = await cursor()
    await page.mouse.down()
    await page.mouse.up()
    const clicked = await logged(page, 3)
    await page.mouse.move(150, 40)
    const left = await logged(page, 1)
    await page.waitForFunction(
      () => document.querySelector('canvas')!.style.cursor !== 'pointer',
    )
    return { over, hovered, clicked, left, away: await cursor() }
  } finally {
    await browser.close()
  }
}

for (const [name, launch, skip] of glEngines) {
  const got = skip ? null : await results(launch)
  const noWorkerGl = got !== null && 'error' in got
  describe.skipIf(skip)(`scene events in a worker in ${name}`, () => {
    // WebKit's Linux build gives a worker's OffscreenCanvas no WebGL at
    // all, so the scene can't be drawn there (the island worker test says
    // the same); the events code is the page's, tested on the page.
    test.skipIf(noWorkerGl)(
      `the page forwards, the worker hits the square and sends the cursor back${noWorkerGl ? ` (skipped: ${name} gives no WebGL2 on an OffscreenCanvas in a worker)` : ''}`,
      () => {
        const g = got as Exclude<typeof got, { error: string } | null>
        expect(g.over).toEqual(['pointerover:mouse:40,40'])
        expect(g.hovered).toBe('pointer')
        expect(g.clicked).toEqual([
          'pointerdown:mouse:40,40',
          'pointerup:mouse:40,40',
          'pointertap:mouse:40,40',
        ])
        expect(g.left).toEqual(['pointerout:mouse:150,40'])
        expect(g.away).toBe('crosshair') // the canvas's own, as on the page
      },
    )

    test.if(noWorkerGl)('where workers have no WebGL2, cable says so', () => {
      expect((got as { error: string }).error).toStartWith(
        'cable: this browser gives no WebGL2 context in a worker',
      )
    })
  })
}
