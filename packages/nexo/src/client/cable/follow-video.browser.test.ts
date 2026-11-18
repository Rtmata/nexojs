/** followVideo in real engines: a video's new frames reach its texture until the signal aborts. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Browser, Page } from 'playwright'
import { glEngines } from './gl.fixture'

const entry = new URL('./follow-video.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

/** The video's bytes: 16 × 16, ten frames a second, frame n a grey of luma 16 + 20n. */
const steps = [
  ...new Uint8Array(
    await Bun.file(new URL('./steps.fixture.webm', import.meta.url)).bytes(),
  ),
]

const play = (page: Page, name: string) =>
  page.evaluate(
    ([name, bytes]) => (window as any).followVideoTest[name](bytes),
    [name, steps] as const,
  )

/** Frame n's grey as RGB: limited-range luma 16 + 20n, so about 23n; the codec leaves a few levels off. */
const greyOf = (frame: number) => Math.round((20 * frame * 255) / 219)
const near = (value: number, frame: number) =>
  Math.abs(value - greyOf(frame)) <= 8

for (const [name, launch, skip] of glEngines) {
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  let browser: Browser
  if (!skip) browser = await launch()
  describe.skipIf(skip)(`followVideo in ${name}`, () => {
    let page: Page

    beforeAll(async () => {
      page = await browser.newPage()
      await page.setContent('<!doctype html><title>follow video</title>')
      await page.addScriptTag({ content: code })
    })
    afterAll(async () => {
      await browser?.close()
    })

    test('the frame a seek shows reaches the texture, as the browser paints it; after the signal aborts, none does', async () => {
      const got = await play(page, 'follows')
      expect(near(got.first, 0)).toBe(true)
      expect(Math.abs(got.followed - got.paintedThere)).toBeLessThanOrEqual(2) // what the browser paints of the video there
      expect(got.afterAbort).toBe(got.followed) // the seek back after the abort didn't reach it
      // WebKit on Linux paints every seeked frame as the first, in a 2D canvas too: there frame 5 can't show
      if (name !== 'webkit') expect(near(got.followed, 5)).toBe(true)
    })

    test('ending the gpu ends the following: a seek after it throws nothing', async () => {
      expect(await play(page, 'endsWithGpu')).toEqual([])
    })

    test('a signal that had already aborted throws, saying so', async () => {
      expect(await play(page, 'abortedSignal')).toContain(
        'followVideo: its signal had already aborted',
      )
    })
  })
}
