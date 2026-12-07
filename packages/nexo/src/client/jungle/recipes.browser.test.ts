/** The recipes in jungle's README work as written, in real engines. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Browser, BrowserContext, Page } from 'playwright'
import {
  bundle,
  contextOf,
  engines,
  pageWith,
  wav,
  type Files,
} from './page.fixture'

const code = await bundle('./recipes.fixture.ts')

const PAGE = `<!doctype html><title>recipes</title>
<body style="min-height: 100vh">
<audio src="/tone.wav" loop></audio>
<label><input type="checkbox" id="mute"> Mute</label>
<label>Volume <input type="range" id="volume" min="0" max="1" step="0.01" value="1"></label>
<div id="door" style="width: 40px; height: 80px"></div>
<button id="start" data-panel="sound" data-sound-cue="click">Start</button>`

const FILES: Files = {
  '/': { contentType: 'text/html', body: PAGE },
  '/tone.wav': {
    contentType: 'audio/wav',
    body: wav(
      Array.from(
        { length: 8000 },
        (_, i) => 0.5 * Math.sin((2 * Math.PI * 440 * i) / 8000),
      ),
    ),
  },
}

const run = (page: Page, name: string, ...args: unknown[]) =>
  page.evaluate(
    ([name, args]) =>
      (window as any).recipesTest[name as string](...(args as unknown[])),
    [name, args] as const,
  )

for (const [name, launch] of engines) {
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  const browser: Browser = await launch()
  describe(`jungle's recipes in ${name}`, () => {
    let context: BrowserContext
    let page: Page

    beforeAll(async () => {
      context = await contextOf(name, browser)
      page = await pageWith(context, FILES, code)
    }, 30_000)
    afterAll(async () => {
      await browser.close()
    })

    // Playwright's Linux WebKit plays the <audio> (its currentTime moves) but
    // its MediaElementAudioSourceNode gives only silence (measured)
    test.skipIf(name === 'webkit')(
      'a page <audio> plays through a bus',
      async () => {
        expect(await run(page, 'mediaElement')).toBeGreaterThan(0.1)
      },
    )

    test('the page volume follows its range, moved by the keyboard', async () => {
      await run(page, 'pageVolume', 'volume')
      await page.focus('#volume')
      await page.keyboard.press('ArrowLeft')
      expect(await page.evaluate(() => (window as any).rendered)).toBe(0.99)
    })

    test('the mute checkbox, clicked, silences the master', async () => {
      await run(page, 'pageVolume', 'mute')
      await page.click('#mute')
      expect(await page.evaluate(() => (window as any).rendered)).toBe(0)
    })

    test('Media Session shows what plays', async () => {
      expect(await run(page, 'mediaSession')).toEqual(['Jungle', 'The Witness'])
    })

    test('ducking lowers its own bus while the voice speaks, then brings it back; the player’s slider is left as it was', async () => {
      const { during, after, ducked } = await run(page, 'ducking')
      expect(during[0]).toBeCloseTo(ducked, 2)
      expect(after[0]).toBeCloseTo(1, 2)
      expect(during[1]).toBeCloseTo(0.8, 6)
      expect(after[1]).toBeCloseTo(0.8, 6)
    })

    test('layers with the same `when` start on the same sample; a ramp on each crossfades them', async () => {
      const { first, halfway, end } = await run(page, 'layers')
      expect(first).toBeCloseTo(0.1, 3)
      expect(halfway).toBeCloseTo(0.25 * 0.5 + 0.5 * 0.5, 2)
      expect(end).toBe(0.5)
    })

    test('the limiter keeps a sound four times full scale near full scale', async () => {
      const { open, limited } = await run(page, 'limiter')
      expect(open).toBeGreaterThan(3.9)
      expect(limited).toBeLessThan(open / 2)
    })

    test('stereo pan from a 2D x: right edge right, left edge left, middle both', async () => {
      const { right, left, middle } = await run(page, 'pan')
      expect(right[0]).toBeCloseTo(0, 3)
      expect(right[1]).toBeCloseTo(1, 2)
      expect(left[0]).toBeCloseTo(1, 2)
      expect(left[1]).toBeCloseTo(0, 3)
      expect(middle[0]).toBeCloseTo(middle[1], 3)
    })

    test('a low-pass muffles a high sound; a convolver gives a room its echo', async () => {
      const { open, muffled, echo } = await run(page, 'filters')
      expect(open).toBeCloseTo(Math.SQRT1_2, 1)
      expect(muffled).toBeLessThan(open / 10)
      expect(echo).toEqual([1, 1])
    })

    test('noise through a high-pass keeps only its highs', async () => {
      const { open, bright } = await run(page, 'filteredNoise')
      expect(open).toBeGreaterThan(0.1)
      expect(bright).toBeLessThan(open / 10)
    })

    test('a send: the dry sound at once, and the room made by reverbImpulse after it, only through the wet gain', async () => {
      const { sent, dryOnly } = await run(page, 'send')
      expect(sent.now).toBe(0.7)
      expect(dryOnly.now).toBe(0.7)
      expect(sent.tail).toBeGreaterThan(0.001)
      expect(dryOnly.tail).toBe(0)
    })

    test('a function segment of a theater sequence sounds a cue when the sequence reaches it, not before', async () => {
      const { early, late } = await run(page, 'theaterMoment')
      expect(early).toBe(0)
      expect(late).toBeGreaterThan(0.5)
    })

    test("panel's soundPanel plays the cue its markup names, on a click", async () => {
      expect(await run(page, 'fromMarkup')).toBe(0)
      await page.click('#start')
      expect(
        await page.evaluate(() => (window as any).heard()),
      ).toBeGreaterThan(0.5)
    })

    test('a sound scheduled with toAudioTime plays when asked, not before', async () => {
      const { early, late } = await run(page, 'onTime')
      expect(early).toBe(0)
      expect(late).toBeGreaterThan(0.5)
    })
  })
}
