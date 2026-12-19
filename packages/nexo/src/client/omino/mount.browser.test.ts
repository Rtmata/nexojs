/**
 * omino's client renderer in real engines: Chromium, WebKit and
 * Firefox through Playwright. The scenarios live in mount.fixture.tsx,
 * bundled once and imported into a blank page of each browser.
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

const engines: [string, BrowserType][] = [
  ['chromium', chromium],
  ['webkit', webkit],
  ['firefox', firefox],
]

async function bundle(): Promise<string> {
  const entry = new URL('./mount.fixture.tsx', import.meta.url).pathname
  // `nexo-source`: the JSX runtime read from its source, as the code under test, not from dist/
  const built = await Bun.build({
    entrypoints: [entry],
    format: 'esm',
    conditions: ['nexo-source'],
  })
  if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
  return built.outputs[0]!.text()
}

const code = await bundle()

async function open(browser: Browser): Promise<Page> {
  const page = await browser.newPage()
  await page.setContent('<!doctype html><title>omino</title><body></body>')
  await page.evaluate(async (code) => {
    const url = URL.createObjectURL(
      new Blob([code], { type: 'text/javascript' }),
    )
    ;(window as any).scenarios = await import(url)
  }, code)
  return page
}

for (const [name, engine] of engines) {
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  const browser = await engine.launch()
  describe(`mount in ${name}`, () => {
    let page: Page
    const play = (scenario: string) =>
      page.evaluate((s) => (window as any).scenarios[s](), scenario)

    beforeAll(async () => {
      page = await open(browser)
    })
    afterAll(async () => {
      await browser?.close()
    })

    test('elements, attributes and text', async () => {
      expect(await play('elementsAndText')).toBe(
        '<p class="note" data-n="3">hi <b>there</b> 0</p>',
      )
    })

    test('a text hole: right away at mount, then on the microtask, same node', async () => {
      expect(await play('textHole')).toEqual({
        first: '1',
        before: '1',
        after: '2',
        sameNode: true,
      })
    })

    test('a function is a hole', async () => {
      expect(await play('functionHole')).toBe('30')
    })

    test('attribute, class and style holes', async () => {
      expect(await play('attributeHoles')).toEqual({
        first:
          '<div title="a" class="base active" style="font-size: 10px; --accent: red;"></div>',
        after: '<div class="base" style="--accent: red;"></div>',
      })
    })

    test('a class object: a name two keys share stays while either is on', async () => {
      expect(await play('sharedClassName')).toEqual({
        one: 'primary',
        none: null,
      })
    })

    test('value and checked are live properties', async () => {
      expect(await play('liveValue')).toEqual({
        value: 'from the signal',
        checked: true,
        attribute: null,
      })
    })

    test('prop: sets a property', async () => {
      expect(await play('propPrefix')).toEqual({
        first: [1, 2],
        after: [3],
        attribute: false,
      })
    })

    test('a hole returning JSX is a region', async () => {
      expect(await play('regionSwap')).toEqual({
        first: '<!----><b>B</b><!---->',
        after: '<!----><i>I</i><!---->',
      })
    })

    test('if is a presence hole, not recreated while true', async () => {
      expect(await play('presence')).toEqual({
        kept: true,
        gone: true,
        back: true,
      })
    })

    test('components: once, slots, context of holes, mounted children first, ended with their region', async () => {
      const result = await play('components')
      expect(result.html).toBe(
        '<div><section><h2>Ada</h2><small>foot</small><em>new</em></section></div>',
      )
      expect(result.title).toBe('Grace')
      expect(result.log).toEqual([
        'card template',
        'badge template',
        'badge mounted true',
        'card mounted',
        'badge ended',
      ])
    })

    test('ref runs once in the document and ends with it', async () => {
      expect(await play('refs')).toEqual(['input true', 'ref ended'])
    })

    test('listeners are removed with their life', async () => {
      expect(await play('listeners')).toEqual({ clicks: 1, removed: true })
    })

    test('mistakes are refused with a clear error', async () => {
      const caught = await play('errors')
      expect(caught).toHaveLength(6)
      expect(caught[0]).toContain('lowercase')
      expect(caught[1]).toContain('inline JavaScript')
      expect(caught[2]).toContain('script URL')
      expect(caught[3]).toContain("'font-size'")
      expect(caught[4]).toContain('<script>')
      expect(caught[5]).toContain('returned a promise')
    })

    test('prop: is guarded as its attribute is: srcdoc from raw() only, no script URL', async () => {
      const result = await play('guardedProps')
      expect(result.trusted).toBe('<p>book</p>')
      expect(result.text).toContain(
        "srcdoc> is read as HTML, so plain text isn't taken there",
      )
      expect(result.url).toContain('holds a script URL')
      expect(result.urlObject).toContain('holds a script URL')
      expect(result.innerHtml).toContain('innerHTML> is read as HTML')
    })

    test('svg namespaces, foreignObject and raw()', async () => {
      expect(await play('svgAndRaw')).toEqual({
        svg: 'http://www.w3.org/2000/svg',
        rect: 'http://www.w3.org/2000/svg',
        width: '20',
        p: 'http://www.w3.org/1999/xhtml',
        raw: 'trusted',
        rawInSvg: 'http://www.w3.org/2000/svg',
      })
    })

    test('the context reaches every template', async () => {
      expect(await play('context')).toBe('es')
    })

    test('For: a row per key, made once; a new object updates its row', async () => {
      expect(await play('forRows')).toEqual({
        text: ['0:Dune II', '1:Emma', '2:Kim'],
        made: [1, 2, 3],
        kept: true,
        same: true,
      })
    })

    test('For: a reorder moves the fewest nodes and keeps them', async () => {
      expect(await play('forReorder')).toEqual({
        text: ['0:b4', '1:b1', '2:b2', '3:b3'],
        sameNodes: true,
        moved: 1,
        made: [1, 2, 3, 4],
      })
    })

    test('For: a leaving row ends', async () => {
      expect(await play('forLeave')).toEqual({ ended: [1], text: ['2'] })
    })

    test('For: a SignalArray, keyed by the items', async () => {
      expect(await play('forSignalArray')).toEqual(['sent'])
    })

    test('For: by position, rows stay and their items change', async () => {
      expect(await play('forByPosition')).toEqual({
        text: ['b', 'a'],
        made: ['a', 'b'],
      })
    })

    test('For: two items with one key are an error', async () => {
      expect(await play('forDuplicate')).toContain('two items with the key 1')
    })

    test('exit: marked, inert, focus out, awaited, then removed', async () => {
      expect(await play('exitWithCss')).toEqual({
        during: { present: true, marked: true, inert: true, focusOut: true },
        after: true,
      })
    })

    test('a region swaps out-in by default, and only the latest comes in', async () => {
      expect(await play('swapOutIn')).toEqual({ during: 'a', after: 'c' })
    })

    test('Swap together: both while the old leaves', async () => {
      expect(await play('swapTogether')).toEqual({ during: 'ab', after: 'b' })
    })

    test('Swap in-out: the new comes first, the old leaves after', async () => {
      expect(await play('swapInOut')).toEqual({ during: 'ab', after: 'b' })
    })

    test('exit as a function is awaited, with signal and reducedMotion', async () => {
      expect(await play('exitFunction')).toEqual({
        seen: ['p', false, 'boolean'],
        during: true,
        after: true,
      })
    })

    test('exit-timeout ends an exit that never finishes', async () => {
      expect(await play('exitTimeout')).toEqual({ during: true, after: true })
    })

    test('an endless animation inside a leaving element does not hold it', async () => {
      expect(await play('exitPastSpinner')).toBe(true)
    })

    test('For move: a reorder during a slide keeps the new slide going', async () => {
      expect(await play('moveDuringMove')).toEqual([true, true, true])
    })

    test('For move: a function that never calls update still leaves the rows in order', async () => {
      expect(await play('moveForgetsUpdate')).toEqual({
        after: ['3', '4', '1'],
        late: ['3', '4', '1'],
      })
    })

    test('For move: a function that calls update later, in its promise, picks the moment', async () => {
      expect(await play('moveUpdatesLater')).toEqual({
        before: ['1', '2', '3'],
        after: ['3', '2', '1'],
      })
    })

    test('For move: a held reorder (a View Transition) welcomes new rows once they are in the page', async () => {
      expect(await play('moveHoldsNewRows')).toEqual({
        before: ['1', '2'],
        after: ['2', '1', '3'],
        connected: [true],
      })
    })

    test('For move: a new row whose ref scrolls does not make the others slide', async () => {
      expect(await play('newRowScrolls')).toEqual([false, false, false])
    })

    test('For move: a function that throws still leaves the rows in order and welcomes the new one', async () => {
      const result = await play('moveThrows')
      expect(result.rows).toEqual(['2', '1', '3'])
      expect(result.welcomed).toEqual(['3'])
    })

    test('For move: a row leaving while the others slide keeps its exit', async () => {
      expect(await play('leaveDuringMove')).toEqual(['3', '1', '2'])
    })

    test('For rows leave with their exit and come with their entry', async () => {
      expect(await play('rowsComeAndGo')).toEqual({
        during: ['1-', '2', '3+'],
        after: ['2', '3'],
      })
    })

    test('bind:value on text: both ways, the caret stays when nothing changed', async () => {
      expect(await play('bindText')).toEqual({
        first: 'Ada',
        fromDom: 'Grace',
        caretKept: true,
        toDom: 'Lin',
      })
    })

    test('bind-on="change" waits for commit', async () => {
      expect(await play('bindOnChange')).toEqual({
        afterInput: '',
        afterChange: 'typing',
      })
    })

    test('an IME composition writes once it ends', async () => {
      expect(await play('bindIme')).toEqual({ composing: '', ended: '你' })
    })

    test('numbers are valueAsNumber or null; dates the platform string or null', async () => {
      expect(await play('bindNumberAndDate')).toEqual({
        first: '3',
        empty: null,
        typed: 12.5,
        cleared: '',
        dayTyped: '2026-10-29',
        dayEmpty: null,
      })
    })

    test('the control table: checkbox, radio group, checkbox group, selects', async () => {
      expect(await play('bindControls')).toEqual({
        firstRadio: [false, true, false],
        firstSelect: '2',
        agree: true,
        size: 'l',
        tags: ['a', 'b'],
        pick: '1',
        many: ['x', 'y'],
      })
    })

    test('files, read-only; contenteditable text', async () => {
      expect(await play('bindFilesAndEditable')).toEqual({
        file: 'a.txt',
        first: 'hi',
        text: 'typed',
      })
    })

    test('a { get, set } transforms', async () => {
      expect(await play('bindTransform')).toEqual({
        first: 'ADA',
        stored: 'grace',
      })
    })

    test('a connector lens binds a checkbox to a field deep in a draft: the draft is replaced by a changed copy, and a new draft checks it again', async () => {
      expect(await play('bindLens')).toEqual({
        first: true,
        unchecked: false,
        replaced: true,
        kept: true,
        back: true,
      })
    })

    test('bind:open on details, bind:volume on media', async () => {
      expect(await play('bindDetailsAndVolume')).toEqual({
        open: true,
        toDom: 0.3,
        fromDom: 0.7,
      })
    })

    test('sizes from one ResizeObserver', async () => {
      expect(await play('bindSize')).toEqual({ first: 120, after: 80 })
    })

    test('bind: mistakes are clear errors', async () => {
      const caught = await play('bindErrors')
      expect(caught).toHaveLength(3)
      expect(caught[0]).toContain('bind:checked')
      expect(caught[1]).toContain('.get() and .set()')
      expect(caught[2]).toContain('bind-on')
    })

    test('styles with @scope: only the component, not outside, not inside a child; adopted as a constructed sheet, no <style> inserted', async () => {
      expect(await play('scopedStyles')).toEqual({
        tile: 'rgb(255, 0, 0)',
        outside: 'rgb(0, 0, 0)',
        inner: 'rgb(0, 0, 0)',
        root: '3px',
        sheets: 1,
        inserted: 0,
        marked: true,
      })
    })

    test('a page-wide sheet: once, adopted, no scope, a component with only sheets unmarked', async () => {
      expect(await play('pageSheets')).toEqual({
        sheets: 1,
        inserted: 0,
        outside: 'rgb(0, 128, 0)',
        onlySheet: null,
        withOwn: true,
      })
    })

    test('withRules: its sheet adopted once, never inserted, its rules applied', async () => {
      expect(await play('rulesAdopted')).toEqual({
        sheets: 1,
        inserted: 0,
        color: 'rgb(0, 0, 255)',
      })
    })

    test('a page-wide sheet the server wrote is kept; once its <style> leaves the page, the next render adopts it', async () => {
      expect(await play('pageSheetBack')).toEqual({ kept: true, back: 1 })
    })

    test("a component's CSS the server wrote stays the one; the same name with other CSS (one hash for two texts) throws", async () => {
      const result = await play('serverStyleKept')
      expect(result.styles).toBe(1)
      expect(result.adopted).toBe(0)
      expect(result.error).toContain(
        "omino: Collided's styles got the scope name",
      )
    })

    test("adopted sheets come last, but glyph's layers still lose to the app's unlayered CSS, and a component's own CSS wins over a layer", async () => {
      expect(await play('adoptedCascade')).toEqual({
        glyph: 'rgb(0, 0, 4)',
        own: 'rgb(0, 0, 6)',
      })
    })

    test("a sheet with an @import throws, naming it: an adopted sheet can't load one", async () => {
      expect(await play('sheetWithImport')).toBe(
        'omino: the sheet "test.imports" starts with @import url(\'/fonts/museo.css\'), which an adopted sheet can\'t load (the browser drops it); write it as <link rel="stylesheet" href="…">',
      )
    })

    test("a shadow component's CSS with an @import throws the same way: its shared sheet is constructed", async () => {
      const message = await play('shadowSheetWithImport')
      expect(message).toContain("starts with @import url('/fonts/museo.css')")
      expect(message).toContain('write it as <link rel="stylesheet"')
    })

    test('@import in a comment, in a string, or after the rules is no import: the sheet is adopted', async () => {
      expect(await play('sheetWithoutImport')).toBeNull()
    })

    test("encapsulation 'shadow': a shadow root, one shared adopted sheet", async () => {
      expect(await play('shadowStyles')).toEqual({
        inShadow: 'in the shadow',
        color: 'rgb(0, 0, 255)',
        light: 'rgb(0, 0, 0)',
        shared: true,
        headSheet: false,
      })
    })

    test('review: ONCLICK refused, number spelling kept, dialog open at mount, exit-timeout text, aborted mount', async () => {
      expect(await play('uppercaseEvent')).toMatchObject({ threw: true })
      expect(await play('numberSpelling')).toEqual({
        signal: 1,
        shown: '1.0',
        emptied: '',
      })
      expect(await play('dialogOpenAtMount')).toEqual({
        open: true,
        modal: true,
        errors: [],
      })
      expect(await play('exitTimeoutText')).toContain('takes milliseconds')
      expect(await play('mountAlreadyAborted')).toBe(0)
      expect(await play('motionsAndDialogEdges')).toEqual({
        left: 0,
        stillHere: true,
      })
    })

    test('round 4: live class arrays, number radio groups, late select options, a throwing view keeps the old one', async () => {
      expect(await play('classArrayLive')).toEqual({
        before: 'btn size-s',
        after: 'btn active size-l',
      })
      expect(await play('groupAndSelect')).toEqual({
        radios: [true, false],
        selected: 'md',
      })
      const region = (await play('regionKeepsOld')) as {
        during: string
        after: string
      }
      expect(region.during).toBe('a')
      expect(region.after).toBe('b')
    })

    test('aborting the mount ends components and removes the content', async () => {
      expect(await play('abortEnds')).toEqual({
        log: ['ended'],
        empty: true,
        total: 1,
      })
    })

    test('bind:group with numbers: unchecking takes the number out, checking puts the number in', async () => {
      expect(await play('groupOfNumbers')).toEqual({
        first: true,
        after: false,
        tags: [2],
        size: 2,
      })
    })

    test('a multiple select reads a list of texts: numbers match, a string is no list', async () => {
      expect(await play('multiSelectValues')).toEqual({
        numbers: ['1', '3'],
        text: [],
      })
    })

    test("a web component's slot attribute stays, as on the server", async () => {
      expect(await play('slotAttribute')).toBe('footer')
    })

    test('a <script src> built in the browser is refused', async () => {
      expect(await play('scriptSource')).toContain(
        'omino: a <script src> made in the browser would load and run code',
      )
    })

    test('value is written after min, max and step', async () => {
      expect(await play('rangeValue')).toBe('150')
    })

    test('a style hole that returns an object is written as the server writes it', async () => {
      expect(await play('styleHoleObject')).toEqual({
        first: 'color: rgb(1, 2, 3); margin-top: 4px',
        after: 'rgb(4, 5, 6)',
      })
    })

    test("!important is the value's priority; a value that would end its declaration is refused", async () => {
      const result = await play('styleImportant')
      expect(result.color).toBe('rgb(0, 0, 7)')
      expect(result.priority).toBe('important')
      expect(result.injected).toContain(
        "omino: <p style={{ color }}> holds a ';', '{' or '}' that would end the declaration and start another",
      )
    })

    test('a region whose new content throws ends what that content began', async () => {
      expect(await play('regionBuildFails')).toEqual({
        reported: ['broken template'],
        built: 1,
        ended: true,
      })
    })

    test('a new row that throws leaves the kept rows as the DOM shows them', async () => {
      expect(await play('forNewRowThrows')).toEqual({
        reported: ['row c'],
        shown: ['a1@0', 'b1@1'],
      })
    })

    test('a new row whose template throws ends what that row began', async () => {
      expect(await play('forRowThrowsEndsItsLife')).toEqual({
        reported: ['row c'],
        built: 2,
        ended: true,
      })
    })

    test('an out-in region whose owner ended while the old content left builds nothing new', async () => {
      expect(await play('outInAfterOwnerEnds')).toEqual(['a'])
    })

    test("withRules: the sheet leaves the document at its last user's end", async () => {
      expect(await play('rulesReleased')).toEqual({ during: 1, after: 0 })
    })

    test('withRules: two users share one sheet, kept until both end', async () => {
      expect(await play('rulesShared')).toEqual({
        both: 1,
        one: 1,
        color: 'rgb(0, 0, 9)',
        none: 0,
      })
    })

    test('the server and the browser write the same data-scope, whatever the build named the class', async () => {
      expect(await play('scopeLikeServer')).toEqual({
        same: true,
        color: 'rgb(0, 10, 0)',
      })
    })

    test('two classes a build named alike keep their own styles', async () => {
      expect(await play('minifiedNames')).toEqual({
        error: '',
        colors: { red: 'rgb(10, 0, 0)', blue: 'rgb(0, 0, 10)' },
      })
    })
  })
}
