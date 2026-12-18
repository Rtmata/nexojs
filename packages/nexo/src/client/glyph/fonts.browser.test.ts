/**
 * Fonts in real engines: Chromium, WebKit and Firefox through
 * Playwright, with DejaVu Sans Mono (fixtures/, Bitstream Vera license)
 * served at http://glyph.test/fonts/test.ttf, and `loadFont` in a module
 * worker served at http://glyph.test/worker.js.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import {
  chromium,
  firefox,
  webkit,
  type Browser,
  type BrowserType,
  type Page,
} from 'playwright'
import { defineFonts } from '../../shared/glyph/fonts'
import type { Sheet } from './pieces/load-font'
import type { Sheet as AdoptedSheet } from './pieces/adopt-theme'

/** The pieces name the sheet they give and take, so a caller can too. */
const sheetTypes: [Sheet, AdoptedSheet] | undefined = undefined
void sheetTypes

const engines: [string, BrowserType][] = [
  ['chromium', chromium],
  ['webkit', webkit],
  ['firefox', firefox],
]

const entry = new URL('./fonts.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()
const workerEntry = new URL('./fonts-worker.fixture.ts', import.meta.url)
  .pathname
const workerBuilt = await Bun.build({
  entrypoints: [workerEntry],
  format: 'esm',
})
if (!workerBuilt.success)
  throw new AggregateError(workerBuilt.logs, 'bundle failed')
const workerCode = await workerBuilt.outputs[0]!.text()
const font = await Bun.file(
  new URL('./fixtures/DejaVuSansMono.ttf', import.meta.url),
).bytes()

const fonts = defineFonts({
  mono: {
    family: 'Test Mono',
    files: [{ src: '/fonts/test.ttf' }],
    fallback: 'monospace',
  },
})

for (const [name, engine] of engines) {
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  const browser = await engine.launch()
  describe(`fonts in ${name}`, () => {
    let page: Page

    beforeAll(async () => {
      page = await browser.newPage()
      await page.route('http://glyph.test/**', (route) =>
        // A file whose answer never comes: the route is left pending.
        route.request().url().endsWith('/fonts/never.ttf')
          ? undefined
          : route.request().url().endsWith('/fonts/test.ttf')
            ? route.fulfill({
                body: Buffer.from(font),
                contentType: 'font/ttf',
              })
            : route.request().url().endsWith('/worker.js')
              ? route.fulfill({
                  body: workerCode,
                  contentType: 'text/javascript',
                })
              : route.fulfill({
                  contentType: 'text/html',
                  body: `<!doctype html><style>${fonts.css}</style><p id="p" style='font-family: ${fonts.mono.stack}'>iiii</p>`,
                }),
      )
      await page.goto('http://glyph.test/')
      await page.addScriptTag({ content: code })
    }, 30_000)
    afterAll(async () => {
      await browser?.close()
    })

    test("defineFonts' @font-face loads the file", async () => {
      const status = await page.evaluate(async () => {
        await document.fonts.load('16px "Test Mono"')
        return [...document.fonts].find(
          (f) => f.family.replace(/"/g, '') === 'Test Mono',
        )?.status
      })
      expect(status).toBe('loaded')
    })

    test('measureFont: the font against itself is 1, its ascent and descent from the browser', async () => {
      const metrics = await page.evaluate(async () => {
        const g = (window as any).glyph
        await g.loadFont(
          { family: 'Same Mono', files: [{ src: '/fonts/test.ttf' }] },
          { signal: new AbortController().signal },
        )
        return g.measureFont(
          {
            family: 'Test Mono',
            stack: '',
            files: [{ src: '/fonts/test.ttf' }],
          },
          { local: 'Same Mono' },
        )
      })
      expect(metrics.sizeAdjust).toBe(1)
      expect(metrics.ascent).toBeGreaterThan(0.7)
      expect(metrics.ascent).toBeLessThan(1.1)
      expect(metrics.descent).toBeGreaterThan(0.1)
      expect(metrics.descent).toBeLessThan(0.4)
    })

    test('loadFont from bytes: in the page while the signal lives, its text works in an iframe', async () => {
      const result = await page.evaluate(async () => {
        const g = (window as any).glyph
        const bytes = await (await fetch('/fonts/test.ttf')).arrayBuffer()
        const controller = new AbortController()
        const mine = await g.loadFont(
          { family: 'Mi Fuente', files: [{ src: bytes }] },
          { signal: controller.signal },
        )
        const frame = document.createElement('iframe')
        frame.srcdoc = `<style>${mine.css}</style><p>x</p>`
        const ready = new Promise((resolve) =>
          frame.addEventListener('load', resolve, { once: true }),
        )
        document.body.append(frame)
        await ready
        const inFrame =
          await frame.contentDocument!.fonts.load('16px "Mi Fuente"')
        const named = () =>
          [...document.fonts].some(
            (f) => f.family.replace(/"/g, '') === 'Mi Fuente',
          )
        const before = named()
        controller.abort()
        return {
          blob: mine.css.includes('url("blob:'),
          inFrame: inFrame.length,
          before,
          after: named(),
        }
      })
      expect(result).toEqual({
        blob: true,
        inFrame: 1,
        before: true,
        after: false,
      })
    })

    test('loadFont: bytes that are not a font reject, saying what the browser reads and what it said', async () => {
      const message = await page.evaluate(async () => {
        const g = (window as any).glyph
        try {
          await g.loadFont(
            { family: 'Bad', files: [{ src: new Uint8Array([1, 2, 3]) }] },
            { signal: new AbortController().signal },
          )
        } catch (error) {
          return (error as Error).message
        }
      })
      expect(message).toStartWith(
        'glyph: loadFont "Bad": the browser could not load file 1, given as bytes (it said ',
      )
      expect(message).toEndWith(
        '); it must be WOFF2, WOFF, TTF or OTF, and a CSP font-src must allow blob:',
      )
    })

    test('loadFont: a URL that gives no font rejects naming the URL, not only the format', async () => {
      const message = await page.evaluate(async () => {
        const g = (window as any).glyph
        try {
          await g.loadFont(
            { family: 'Lost', files: [{ src: '/fonts/nowhere.ttf' }] },
            { signal: new AbortController().signal },
          )
        } catch (error) {
          return (error as Error).message
        }
      })
      expect(message).toStartWith(
        'glyph: loadFont "Lost": the browser could not load "/fonts/nowhere.ttf" (it said ',
      )
      expect(message).toEndWith(
        '); check that the URL answers with the file (no 404, CORS and a CSP font-src allow it) and that it is WOFF2, WOFF, TTF or OTF',
      )
    })

    test('loadFont: a file that fails rejects at once, while another still loads', async () => {
      const message = await page.evaluate(async () => {
        const g = (window as any).glyph
        const loading = g.loadFont(
          {
            family: 'Half',
            files: [{ src: '/fonts/never.ttf' }, { src: '/fonts/nowhere.ttf' }],
          },
          { signal: new AbortController().signal },
        )
        const waited = new Promise((resolve) =>
          setTimeout(() => resolve('still waiting'), 2000),
        )
        try {
          return await Promise.race([loading, waited])
        } catch (error) {
          return (error as Error).message
        }
      })
      expect(message).toStartWith(
        'glyph: loadFont "Half": the browser could not load "/fonts/nowhere.ttf" (it said ',
      )
    })

    test('loadFont: an abort while a file never answers rejects at once, with the reason', async () => {
      const message = await page.evaluate(async () => {
        const g = (window as any).glyph
        const stop = new AbortController()
        const loading = g.loadFont(
          { family: 'Waiting', files: [{ src: '/fonts/never.ttf' }] },
          { signal: stop.signal },
        )
        setTimeout(() => stop.abort(new Error('the dialog closed')), 50)
        const waited = new Promise((resolve) =>
          setTimeout(() => resolve('still waiting'), 2000),
        )
        try {
          return await Promise.race([loading, waited])
        } catch (error) {
          return (error as Error).message
        }
      })
      expect(message).toBe('the dialog closed')
    })

    test("loadFont checks a person's weight, style and display before any CSS is written", async () => {
      const messages = await page.evaluate(async () => {
        const g = (window as any).glyph
        const fonts = [
          { weight: '400; } body { display:none } @font-face { x:' },
          { style: '</style><img onerror=alert(1)>' },
        ].map((file) => ({ family: 'Evil', files: [{ src: '/x', ...file }] }))
        fonts.push({
          family: 'Evil',
          files: [{ src: '/x' }],
          display: 'x;}',
        } as never)
        const tried = fonts.map(async (font) => {
          try {
            await g.loadFont(font, { signal: new AbortController().signal })
          } catch (error) {
            return (error as Error).message
          }
        })
        return Promise.all(tried)
      })
      expect(messages).toEqual([
        'glyph: loadFont "Evil": weight "400; } body { display:none } @font-face { x:" is a number such as 400, a range such as "100 900", normal or bold; each number from 1 to 1000',
        'glyph: loadFont "Evil": style "</style><img onerror=alert(1)>" is normal, italic or oblique',
        'glyph: loadFont "Evil": display "x;}" is auto, block, swap, fallback or optional',
      ])
    })

    test('measureFont: a file the browser could not load names it', async () => {
      const message = await page.evaluate(async () => {
        const g = (window as any).glyph
        try {
          await g.measureFont(
            { family: 'Gone', stack: '', files: [{ src: '/fonts/gone.ttf' }] },
            { local: 'Arial' },
          )
        } catch (error) {
          return (error as Error).message
        }
      })
      expect(message).toStartWith(
        'glyph: measureFont "Gone": the browser could not load "/fonts/gone.ttf" (it said ',
      )
    })

    test("loadFont in a worker: the font goes in the worker's fonts, its canvas text uses it, the abort takes it out", async () => {
      const result = await page.evaluate(
        () =>
          new Promise((resolve) => {
            const worker = new Worker('/worker.js', { type: 'module' })
            worker.onmessage = ({ data }) => (worker.terminate(), resolve(data))
            worker.onerror = (event) => resolve({ error: event.message })
            worker.postMessage('load')
          }),
      )
      expect(result).toEqual({ loaded: true, wider: true, after: false })
    })
  })
}
