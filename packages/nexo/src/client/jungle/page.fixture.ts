/**
 * The harness jungle's browser tests share: the three engines, each able
 * to open a fake microphone, and a page at http://jungle.localhost (a
 * secure origin, as the microphone needs) with a fixture's code on it.
 */
import {
  chromium,
  firefox,
  webkit,
  type Browser,
  type BrowserContext,
  type Page,
  type Route,
} from 'playwright'

export const engines: [string, () => Promise<Browser>][] = [
  [
    'chromium',
    () =>
      chromium.launch({
        args: [
          '--use-fake-ui-for-media-stream',
          '--use-fake-device-for-media-stream',
        ],
      }),
  ],
  ['webkit', () => webkit.launch()],
  [
    'firefox',
    () =>
      firefox.launch({
        firefoxUserPrefs: {
          'media.navigator.streams.fake': true,
          'media.navigator.permission.disabled': true,
        },
      }),
  ],
]

/** A context whose pages may open the fake microphone: WebKit asks for it as a permission; Firefox's pref already allows it. */
export function contextOf(
  name: string,
  browser: Browser,
): Promise<BrowserContext> {
  return browser.newContext(
    name === 'firefox' ? {} : { permissions: ['microphone'] },
  )
}

/** A fixture bundled for the page. */
export async function bundle(file: string): Promise<string> {
  const entry = new URL(file, import.meta.url).pathname
  const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
  if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
  return built.outputs[0]!.text()
}

/** 16-bit mono PCM WAV at 8000 Hz: what a browser decodes exactly, in every engine. */
export function wav(samples: ArrayLike<number>, rate = 8000): Buffer {
  const data = Buffer.alloc(samples.length * 2)
  for (let i = 0; i < samples.length; i++)
    data.writeInt16LE(
      Math.round(Math.max(-1, Math.min(1, samples[i]!)) * 32767),
      i * 2,
    )
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + data.length, 4)
  header.write('WAVEfmt ', 8)
  header.writeUInt32LE(16, 16) // the format chunk's size
  header.writeUInt16LE(1, 20) // PCM
  header.writeUInt16LE(1, 22) // one channel
  header.writeUInt32LE(rate, 24)
  header.writeUInt32LE(rate * 2, 28) // bytes a second
  header.writeUInt16LE(2, 32) // bytes a frame
  header.writeUInt16LE(16, 34) // bits a sample
  header.write('data', 36)
  header.writeUInt32LE(data.length, 40)
  return Buffer.concat([header, data])
}

export type Files = Record<
  string,
  {
    contentType: string
    body: string | Buffer
    /** Response headers besides its type (a page's Content-Security-Policy). */
    headers?: Record<string, string>
  }
>

/** A fresh page at http://jungle.localhost/ serving `files`, with `code` on it, clicked once unless `untouched`. */
export async function pageWith(
  context: BrowserContext,
  files: Files,
  code: string,
  options: {
    readonly untouched?: boolean
    readonly fetches?: Record<string, number>
  } = {},
): Promise<Page> {
  const page = await context.newPage()
  const serve = (route: Route) => {
    const path = new URL(route.request().url()).pathname
    if (options.fetches)
      options.fetches[path] = (options.fetches[path] ?? 0) + 1
    const file = files[path]
    return file
      ? route.fulfill({ status: 200, ...file })
      : route.fulfill({ status: 404, body: '' })
  }
  await page.route('http://jungle.localhost/**', serve)
  await page.goto('http://jungle.localhost/')
  await page.addScriptTag({ content: code })
  if (!options.untouched) await page.click('body') // the visitor's gesture: a context made after it runs
  return page
}

/** An HTML page with a body to click. */
export const HOME = {
  contentType: 'text/html',
  body: '<!doctype html><title>jungle</title><body style="min-height: 100vh">',
}
