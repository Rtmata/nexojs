/** panel in real engines: Chromium, WebKit, Firefox. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import {
  chromium,
  firefox,
  webkit,
  type Browser,
  type BrowserType,
  type Page,
} from 'playwright'

const engines: [string, BrowserType][] = [
  ['chromium', chromium],
  ['webkit', webkit],
  ['firefox', firefox],
]

const entry = new URL('./panel.fixture.tsx', import.meta.url).pathname
// `nexo-source`: the JSX runtime read from its source, as the code under test, not from dist/
const built = await Bun.build({
  entrypoints: [entry],
  format: 'esm',
  conditions: ['nexo-source'],
})
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

for (const [name, engine] of engines) {
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  const browser = await engine.launch()
  describe(`panel in ${name}`, () => {
    let page: Page
    const play = (scenario: string) =>
      page.evaluate((s) => (window as any).scenarios[s](), scenario)

    beforeAll(async () => {
      page = await browser.newPage()
      await page.setContent('<!doctype html><title>panel</title><body></body>')
      await page.evaluate(async (code) => {
        const url = URL.createObjectURL(
          new Blob([code], { type: 'text/javascript' }),
        )
        ;(window as any).scenarios = await import(url)
      }, code)
    })
    afterAll(async () => {
      await browser?.close()
    })

    test('from markup: params, the events map, idempotent, ended with its signal', async () => {
      expect(await play('fromMarkup')).toEqual([
        'connect 2 true 2',
        'next 3 next',
        'click on el 3',
        'focus input',
        'enter tile',
        'ended',
      ])
    })

    test("a key whose event doesn't bubble, with a selector, is an error that says the fix", async () => {
      expect(await play('unheardKeys')).toEqual([
        "panel: 'focus input': focus doesn't bubble, so a selector can't catch it from below; write 'focusin input'",
        "panel: 'toggle details': toggle doesn't bubble, so a selector can't catch it from below; listen to it in connect, on the element itself",
        "panel: 'command .step': command doesn't bubble, so a selector can't catch it from below; listen to it in connect, on the element itself",
        'ok',
      ])
    })

    test('the events map sees children added later', async () => {
      expect(await play('laterChildren')).toEqual([
        'connect 0 false 0',
        'next 1 next',
        'click on el 1',
      ])
    })

    test('an unknown panel and a bad param are reported; the bad param falls back', async () => {
      const caught = await play('errors')
      expect(caught[0]).toContain('names no panel')
      expect(caught[1]).toContain('gallery.start: expected a number')
      expect(caught[2]).toBe('connected 2') // a bad param is reported and its default stands: only the unknown panel stays out
    })

    test('the same panel as an omino ref, with typed params', async () => {
      expect(await play('asRef')).toEqual([
        'connect 5 false 1',
        'next 6 next',
        'click on el 6',
        'ended',
      ])
    })

    test('what markup() writes, attach() reads back the same', async () => {
      expect(await play('roundTrip')).toEqual(['connect 4 true 3'])
    })

    test('observe: added connects, removed ends', async () => {
      expect(await play('observing')).toEqual(['connect 0 false 0', 'ended'])
    })

    test('observe with a signal already aborted connects nothing, now or later', async () => {
      expect(await play('observeAborted')).toEqual([])
    })

    test('a handler that throws is reported, and the next one still runs', async () => {
      expect(await play('throwingHandler')).toEqual([
        'first broke',
        'second ran',
      ])
    })

    test('a panel whose data-panel was taken off still ends when its container is removed', async () => {
      expect(await play('removedAfterUnnamed')).toEqual([
        'connect 0 false 0',
        'ended',
      ])
    })

    test('a connect that attaches its own element again connects it once', async () => {
      expect(await play('reentrant')).toEqual(['connects 1'])
    })

    test('observe whose signal ends while it attaches leaves no observer behind', async () => {
      expect(await play('observeEndedWhileAttaching')).toEqual([
        'connect 0 false 0',
      ])
    })

    test("a selector the browser can't read throws where the panel is written, naming the key", async () => {
      expect(await play('malformedSelector')).toBe(
        "panel: 'click ..next': \"..next\" isn't a CSS selector the browser can read; fix it",
      )
    })

    test('spaces inside a selector stay as written', async () => {
      expect(await play('spacedSelector')).toEqual(['a  b'])
    })

    test("a connect that throws ends what it added, and the page's other panels connect", async () => {
      expect(await play('throwingConnect')).toEqual(['connected 1'])
    })
  })
}
