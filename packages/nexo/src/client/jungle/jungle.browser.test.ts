/** jungle's pieces in real engines: offline contexts for exact samples, a running one where time must pass. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Browser, BrowserContext, Page } from 'playwright'
import {
  bundle,
  contextOf,
  engines,
  HOME,
  pageWith,
  wav,
  type Files,
} from './page.fixture'

const code = await bundle('./jungle.fixture.ts')
const workerCode = await bundle('./worker.fixture.ts')

let flakyAsked = 0
const FILES: Files = {
  '/': HOME,
  '/steady.wav': {
    contentType: 'audio/wav',
    body: wav(new Array(8000).fill(0.5)),
  },
  '/noise.ogg': {
    contentType: 'audio/ogg',
    body: Buffer.from(Array.from({ length: 512 }, (_, i) => (i * 37) % 256)),
  },
}
/** A file that fails the first time it is asked for. */
const flaky = () =>
  ++flakyAsked === 1
    ? undefined
    : { contentType: 'audio/wav', body: wav(new Array(800).fill(0.5)) }

const run = (page: Page, name: string, ...args: unknown[]) =>
  page.evaluate(
    ([name, args]) =>
      (window as any).jungleTest[name as string](...(args as unknown[])),
    [name, args] as const,
  )

for (const [name, launch] of engines) {
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  const browser: Browser = await launch()
  describe(`jungle in ${name}`, () => {
    let context: BrowserContext
    let page: Page
    let canSuspend: boolean
    const fetches: Record<string, number> = {}

    beforeAll(async () => {
      flakyAsked = 0
      context = await contextOf(name, browser)
      const files = new Proxy(FILES, {
        get: (target, path: string) =>
          path === '/flaky.wav' ? flaky() : target[path],
      })
      page = await pageWith(context, files, code, { fetches })
      canSuspend = await run(page, 'canSuspend')
    }, 30_000)
    afterAll(async () => {
      await browser.close()
    })

    describe('loadSound', () => {
      test('decodes a file at the context’s rate into an AudioBuffer', async () => {
        expect(await run(page, 'decodes')).toEqual([8000, 8000, 1, 0.5])
      })

      test('inside line’s loadBundle with its assets cache: fetched once, the same buffer', async () => {
        fetches['/steady.wav'] = 0
        expect(await run(page, 'inABundle')).toBe(true)
        expect(fetches['/steady.wav']).toBe(1)
      })

      test('a file it can’t decode, or that isn’t there, is an error that says so', async () => {
        const { undecodable, browserSaid, missing } = await run(
          page,
          'failures',
        )
        expect(undecodable).toMatch(
          /^jungle: \/noise\.ogg can't be decoded here \(\w+\); this browser may not play this format: offer another$/,
        )
        expect(browserSaid).toBe(true) // the browser's own error, as its cause
        expect(missing).toBe('jungle: /missing.wav answered 404')
      })

      test('with a cache, a caller giving up stops only its own waiting', async () => {
        fetches['/steady.wav'] = 0
        expect(await run(page, 'callerGivesUp')).toEqual(['AbortError', 8000])
        expect(fetches['/steady.wav']).toBe(1)
      })

      test('a failed loading isn’t kept: the next one fetches again', async () => {
        expect(await run(page, 'failureNotKept')).toEqual([
          'jungle: /flaky.wav answered 404',
          800,
        ])
      })
    })

    describe('play', () => {
      test('volume, when (audio clock seconds), offset and duration (ms)', async () => {
        expect(await run(page, 'playShapes')).toEqual([0, 0.5, 0.5, 0])
      })

      test('offset starts inside the sound, which plays to its end', async () => {
        expect(await run(page, 'playFromOffset')).toEqual([0.25, 0.75, 0])
      })

      test('playbackRate 2 and detune 1200 both play an octave up, in half the time', async () => {
        expect(await run(page, 'rates')).toEqual([
          [0.5, 0],
          [0.5, 0],
        ])
      })

      test('a loop turns back between loopStart and loopEnd (ms)', async () => {
        const { early, low, high } = await run(page, 'loops')
        expect(early).toBe(0.1)
        expect(low).toBeGreaterThanOrEqual(0.25)
        expect(high).toBeLessThan(0.5)
      })

      test('aborting its signal stops it within the fade, and ended resolves', async () => {
        expect(await run(page, 'stoppedBeforeRendering')).toEqual({
          at20ms: 0,
          loudest: 0,
        })
      })

      test('an already aborted signal with a later `when`: it never sounds', async () => {
        expect(await run(page, 'neverSounds')).toBe(0)
      })

      // Firefox's OfflineAudioContext has no suspend(): there the stop is checked before rendering, above
      test.skipIf(name === 'firefox')(
        'stopped while it plays: a 10 ms fade, not a click',
        async () => {
          expect(canSuspend).toBe(true)
          expect(await run(page, 'stoppedMidway')).toEqual({
            before: 1,
            fadeStartsNear: true,
            fadeIsGradual: true,
            after: 0,
          })
        },
      )
    })

    describe('rampTo', () => {
      test('follows its easing, linear by default; theater’s easings fit', async () => {
        const { linear, cubic, expected } = await run(page, 'eased')
        expect(linear.slice(0, 3)).toEqual([0.25, 0.5, 0.75])
        cubic
          .slice(0, 3)
          .forEach((value: number, i: number) =>
            expect(value).toBeCloseTo(expected[i], 2),
          )
        expect(linear[3]).toBeCloseTo(0.99, 2)
      })

      // Firefox's OfflineAudioContext has no suspend(): there it is re-aimed on a running context, below
      test.skipIf(name === 'firefox')(
        're-aimed midway, it turns from where it is: no jump',
        async () => {
          expect(canSuspend).toBe(true)
          const { top, jump, end } = await run(page, 'reaimedMidway')
          expect(top).toBeGreaterThan(0.45)
          expect(top).toBeLessThan(0.56)
          expect(jump).toBeLessThan(0.01)
          expect(end).toBe(0)
        },
      )

      test('re-aimed on a running context, it turns from where it is and arrives', async () => {
        const { middle, turning, end } = await run(page, 'reaimedLive')
        expect(middle).toBeGreaterThan(0.2)
        expect(middle).toBeLessThan(0.8)
        expect(turning).toBeLessThan(middle + 0.05)
        expect(turning).toBeGreaterThan(0)
        expect(end).toBe(0)
      })

      test('aborting its signal holds the value where it is', async () => {
        const { held, later } = await run(page, 'heldOnAbort')
        expect(held).toBeGreaterThan(0.2)
        expect(held).toBeLessThan(0.9)
        expect(later).toBeCloseTo(held, 1)
      })

      test('an older ramp’s abort doesn’t stop a newer one on the same param', async () => {
        expect(await run(page, 'olderAbortLeavesNewer')).toBeCloseTo(0.5, 3)
      })

      test('a duration of 0 sets the value at once; a negative one is an error', async () => {
        expect(await run(page, 'atOnce')).toEqual([
          0.7,
          0.7,
          "jungle: rampTo's duration is -1; it's ms from 0, and 0 sets the value at once",
        ])
      })
    })

    describe('resumeOnInput', () => {
      // Playwright's Chromium runs every AudioContext from the start, even
      // with --autoplay-policy=user-gesture-required: nothing to resume there
      test.skipIf(name === 'chromium')(
        'a context suspended by the browser runs after the first press',
        async () => {
          const fresh = await pageWith(context, FILES, code, {
            untouched: true,
          })
          expect(await run(fresh, 'startsSuspended')).toBe('suspended')
          await fresh.click('body')
          await fresh.waitForFunction(
            () => (window as any).jungleTest.stateNow() === 'running',
          )
          await fresh.close()
        },
      )

      test('a suspend the page asked for is left alone: a press doesn’t undo it', async () => {
        expect(await run(page, 'appSuspendKept')).toBe('suspended')
        await page.click('body')
        await page.keyboard.press('a')
        await page.waitForTimeout(300)
        expect(await run(page, 'stateNow')).toBe('suspended')
      })

      test('listens while suspended at first and while interrupted, not while running or after its signal', async () => {
        expect(await run(page, 'interruptions')).toEqual([1, 2, 3, 3, 3, 4, 4])
      })

      test('a context already closed is left alone: a press doesn’t try to resume it', async () => {
        expect(await run(page, 'closedLeftAlone')).toBe(0)
      })
    })

    describe('cue and trigger', () => {
      test('a take at random, never the same twice in a row, every take used', async () => {
        const { repeats, used, loneOrder } = await run(page, 'picks')
        expect(repeats).toBe(0)
        for (const count of used) expect(count).toBeGreaterThan(50)
        expect(loneOrder).toEqual([true, true, true])
      })

      test('volume and rate picked inside their ranges, spread across them', async () => {
        const { volumes, rates, fixed } = await run(page, 'ranges')
        expect(volumes[0]).toBeGreaterThanOrEqual(0.5)
        expect(volumes[1]).toBeLessThanOrEqual(1)
        expect(volumes[1] - volumes[0]).toBeGreaterThan(0.4)
        expect(rates[0]).toBeGreaterThanOrEqual(0.9 - 1e-6)
        expect(rates[1]).toBeLessThanOrEqual(1.1 + 1e-6)
        expect(rates[1] - rates[0]).toBeGreaterThan(0.15)
        expect(fixed[0]).toBeCloseTo(0.3, 6)
        expect(fixed[1]).toBe(2)
      })

      test('a region plays its part of the buffer, at when', async () => {
        expect(await run(page, 'region')).toEqual([0, 0.35, 0.45, 0])
      })

      test('voices limits what sounds at once: the oldest fades out', async () => {
        const { sounding, at500, at1ms } = await run(page, 'voiceLimit')
        expect(sounding).toBe(3) // the oldest too, until its fade ends
        expect(at500).toBe(2)
        expect(at1ms).toBeGreaterThan(2) // the oldest still fading
      })

      test('a take placed ahead makes room when it starts: the one before sounds until then', async () => {
        expect(await run(page, 'voiceLimitAhead')).toEqual([0, 1, 1, 1])
      })

      test('a take already stopped stays silent when a take placed ahead makes room', async () => {
        expect(await run(page, 'voiceLimitStoppedAhead')).toEqual([0, 1])
      })

      test('a take making room for one placed ahead stays in sounding, so stopping every take there stops it', async () => {
        expect(await run(page, 'voiceLimitStopAll')).toEqual({
          sounding: 2,
          at50ms: 0,
        })
      })
    })

    describe('audioClock, toAudioTime and toPageTime', () => {
      // Playwright's Linux WebKit reports getOutputTimestamp's performanceTime
      // moving twice as fast as its clock (400 ms per 200 ms, measured), so
      // the match against now is checked in Chromium and Firefox only.
      const webkitClockOff = name === 'webkit'

      test('one is the other’s inverse; now is the audio clock now, less the output latency', async () => {
        const { roundTrip, atReading, shorthandsTrip, nowAhead, stillAhead } =
          await run(page, 'timeMatch', webkitClockOff)
        expect(Math.abs(roundTrip)).toBeLessThan(1e-6) // both ways through one reading of the clocks
        expect(atReading).toBe(true)
        expect(Math.abs(shorthandsTrip)).toBeLessThan(20) // two readings: apart by a block of samples or so
        if (!webkitClockOff) {
          expect(nowAhead).toBeLessThan(0.05)
          expect(nowAhead).toBeGreaterThan(-0.3)
        }
        expect(stillAhead).toBeCloseTo(0.5, 1) // a suspended clock stands where it is
      })
    })

    describe('placeAt and placeListener', () => {
      test('a panner glides from left to right', async () => {
        const [start, middle, end] = await run(page, 'placed')
        expect(start).toBeGreaterThan(0.3)
        expect(Math.abs(middle)).toBeLessThan(0.15)
        expect(end).toBeLessThan(-0.3)
      })

      test('the listener turned to face +x hears the front on its left; moved left, on its right', async () => {
        const { turned, moved } = await run(page, 'listenerPlaced')
        expect(turned).toBeGreaterThan(0.3)
        expect(moved).toBeLessThan(-0.3)
      })
    })

    describe('readLevel and readSpectrum', () => {
      test('a full sine reads about 0.71; its band is the loudest; all in 0 to 1', async () => {
        const result = await run(page, 'levels')
        expect(result.level).toBeCloseTo(Math.SQRT1_2, 1)
        expect(result.levelInto).toBeCloseTo(Math.SQRT1_2, 1)
        expect(result.wrongLevel).toBe(
          "jungle: readLevel's array has 3 numbers; it needs the analyser's fftSize, 2048",
        )
        expect(Math.abs(result.loudest - result.expected)).toBeLessThanOrEqual(
          1,
        )
        expect(result).toMatchObject({ same: true, inRange: true, fresh: true })
        expect(result.wrong).toBe(
          "jungle: readSpectrum's array has 3 numbers; it needs the analyser's frequencyBinCount, 1024",
        )
      })
    })

    describe('microphone', () => {
      test('opens the (fake) microphone as a node, and lets it go when the signal aborts', async () => {
        const { before, after, none } = await run(page, 'microphoneOpens')
        expect(before).toEqual([true, 'live'])
        expect(after).toBe('ended')
        expect(none).toStartWith(
          'jungle: no microphone could be opened (OverconstrainedError)',
        )
      })

      test('a signal already aborted: the visitor isn’t asked', async () => {
        expect(await run(page, 'microphoneGivenUp')).toEqual({
          asked: 0,
          said: 'AbortError',
        })
      })

      test('a node that can’t be made lets the microphone go, and says why', async () => {
        expect(await run(page, 'microphoneNodeFails')).toEqual({
          said: "jungle: the microphone opened, but its node couldn't be made (NotSupportedError): another sample rate",
          platformSaid: 'NotSupportedError',
          tracks: ['ended'],
        })
      })
    })

    describe('tone', () => {
      test('attack, decay, sustain and release shape the note, scaled by volume', async () => {
        const peaks: number[] = await run(page, 'toneShape')
        const expected = [0.5, 1, 0.75, 0.5, 0.25, 0].map((v) => v * 0.8)
        peaks.forEach((peak, i) => expect(peak).toBeCloseTo(expected[i]!, 1))
      })

      // Firefox's OfflineAudioContext has no suspend(): there a held note is checked before rendering, below
      test.skipIf(name === 'firefox')(
        'held, with no duration: it sustains until its signal aborts, then releases from there',
        async () => {
          const peaks = await run(page, 'toneReleased', {
            abortAt: 0.512, // on a render quantum's edge (128 frames at 8000 Hz), where suspend stops
            attack: 10,
            times: [0.3, 0.45, 0.562, 0.65],
          })
          const expected = [0.8, 0.8, 0.4, 0]
          peaks.forEach((peak: number, i: number) =>
            expect(peak).toBeCloseTo(expected[i]!, 1),
          )
        },
      )

      test.skipIf(name === 'firefox')(
        'with a duration and a signal, aborting releases it early',
        async () => {
          const peaks = await run(page, 'toneReleased', {
            abortAt: 0.304,
            duration: 800,
            attack: 10,
            times: [0.2, 0.354, 0.45, 0.6],
          })
          const expected = [0.8, 0.4, 0, 0]
          peaks.forEach((peak: number, i: number) =>
            expect(peak).toBeCloseTo(expected[i]!, 1),
          )
        },
      )

      test.skipIf(name === 'firefox')(
        'released during its attack, the release starts from the level it has reached, not from the top',
        async () => {
          const peaks = await run(page, 'toneReleased', {
            abortAt: 0.096,
            attack: 200,
            times: [0.09, 0.146, 0.25],
          })
          expect(peaks[0]).toBeCloseTo(0.36, 1) // 0.8 × 0.45 of the way up
          expect(peaks[1]).toBeCloseTo(0.19, 1) // halfway down from 0.8 × 0.48, where it was
          expect(peaks[2]).toBe(0)
        },
      )

      test('held or with a duration, a note whose signal aborted before its `when` never sounds, and ends', async () => {
        expect(await run(page, 'abortedNeverSounds')).toEqual([0, 0])
      })
    })

    describe('noise', () => {
      test('loud through its envelope, then silent; two at once differ; one buffer per colour and context, looped', async () => {
        expect(await run(page, 'noiseShape')).toEqual({
          loud: true,
          bounded: true,
          different: true,
          after: 0,
          sameBuffer: true,
          otherColour: true,
          otherContext: true,
          looped: true,
        })
      })

      test.skipIf(name === 'firefox')(
        'held, it sounds until its signal aborts, then releases',
        async () => {
          expect(await run(page, 'noiseHeld')).toEqual({
            before: true,
            after: 0,
          })
        },
      )
    })

    describe('reverbImpulse', () => {
      test('stereo, silent for preDelay, then independent noise falling about 60 dB over decay; a ConvolverNode takes it', async () => {
        const result = await run(page, 'impulse')
        expect(result.shape).toEqual([2, 4400, 8000])
        expect(result).toMatchObject({
          silentFirst: true,
          soundsAfter: true,
          independent: true,
          echoes: true,
        })
        expect(result.fallsAbout60dB).toBeGreaterThan(-60)
        expect(result.fallsAbout60dB).toBeLessThan(-48)
      })
    })

    describe('scheduleAhead', () => {
      test('a page whose CSP refuses a worker from a blob: hears why, and how to allow it', async () => {
        const strict = await pageWith(
          context,
          {
            '/': {
              ...HOME,
              headers: { 'Content-Security-Policy': "worker-src 'self'" },
            },
          },
          code,
        )
        const said = await run(strict, 'refusedWorker')
        await strict.close()
        expect(said).toEqual([
          {
            message:
              "jungle: scheduleAhead's timer worker didn't start: the page's Content-Security-Policy must allow it, with worker-src 'self' blob:",
            withCause: true, // what the engine said, kept
          },
        ])
      })

      test('windows from now, contiguous, a lookahead ahead of the clock; a late wake covers the gap; abort ends the worker', async () => {
        const result = await run(page, 'windows')
        expect(result).toMatchObject({
          startsNow: true,
          contiguous: true,
          ahead: true,
          notFurther: true,
          lateCovered: true,
          afterAbort: 0,
          workersMade: 2, // one for the windows, one for a piece that ends within its first
          workersTerminated: 2,
          calledAborted: 0,
        })
        expect(result.wakes).toBeGreaterThanOrEqual(4) // about every 50 ms, waited for up to 2 s
      })

      test('the timer first wakes as soon as its worker starts, not half a lookahead later', async () => {
        expect(await run(page, 'firstWake')).toBeLessThan(500)
      })
    })

    describe('postSound and playMessages', () => {
      test('the page plays what the worker posts: a buffer to its destination, a cue triggered; wrong names are errors; nothing after the signal', async () => {
        const { channels, errors } = await run(page, 'worker', workerCode)
        expect(channels).toEqual([1, 0.5, 1])
        expect(errors).toHaveLength(3)
        expect(errors[0]).toContain(
          'jungle: the worker posted nope, and playMessages has no sound by that name; it has beep, hit',
        )
        expect(errors[1]).toContain(
          'jungle: hit is a cue, which plays as it was set up; post it with no options',
        )
        expect(errors[2]).toContain(
          'jungle: beep was posted to nowhere, and playMessages has no destination by that name; give it destinations: { nowhere: bus }',
        )
      })
    })
  })
}
