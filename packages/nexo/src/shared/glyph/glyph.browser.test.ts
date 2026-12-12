/**
 * glyph's CSS in real engines: Chromium, WebKit and Firefox through
 * Playwright, for what only a browser decides — the layer order,
 * `light-dark()` resolving by `color-scheme`, themes and accents nested in
 * rooms, and what `color-mix()` computes. The CSS is made here, in Bun,
 * and put in a blank page as it is: nothing is bundled.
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
import { defineAccent } from './accent'
import { base } from './base'
import { colorMix } from './color/mix'
import { readColor } from './color/read'
import { elements } from './elements'
import { reset } from './reset'
import { recipe } from './recipe'
import { resolve } from './resolve'
import { defineTheme } from './theme'
import { defineTokens } from './tokens'

const engines: [string, BrowserType][] = [
  ['chromium', chromium],
  ['webkit', webkit],
  ['firefox', firefox],
]

const tokens = defineTokens({
  color: {
    text: { light: '#222', dark: '#eee' },
    surface: { light: '#fff', dark: '#111' },
    primary: '#2563eb',
    'on-primary': '#fff',
    border: '#ccc',
    ring: 'var(--color-primary)',
    'primary-soft': 'color-mix(in srgb, var(--color-ring) 30%, #f59e0b)',
  },
  font: { body: 'serif', mono: 'monospace' },
})

/** An accent: only primary and what points to it, nested in a dark room. */
const red = defineAccent(tokens, 'red', { color: { primary: '#b91c1c' } })

/**
 * An accent `within` two themes: nightfall sets ring to its own yellow,
 * dusk (from nightfall) points it back at primary. Listed dusk first, so
 * nightfall's rule comes later in the sheet.
 */
const nightfall = defineTheme(tokens, 'nightfall', {
  colorScheme: 'dark',
  color: { ring: '#ff0' },
})
const dusk = defineTheme(tokens, 'dusk', {
  from: nightfall,
  color: { ring: 'var(--color-primary)' },
})
const ember = defineAccent(tokens, 'ember', {
  within: [dusk, nightfall],
  color: { primary: '#b91c1c' },
})

/** The app's element styles, over glyph's base; a recipe on the same element, over them. */
const appElements = elements('app', 'code, kbd {\n  font-family: fantasy;\n}')
const tag = recipe('tag', { base: () => ({ 'font-family': 'cursive' }) })

/** A part wins over a nested rule of the base that weighs more. */
const card = recipe('card', {
  base: () => ({ '& p.card__title': { color: 'rgb(1, 0, 0)' } }),
  parts: { title: () => ({ color: 'rgb(0, 1, 0)' }) },
})

/** `inside`: the inner recipe's var set by the outer one wins over the inner's own variant. */
const box = recipe('box', {
  vars: { fill: 'white' },
  base: (v) => ({ 'background-color': v.fill }),
  variants: { tone: { dark: { fill: 'rgb(0, 0, 0)' } } },
})
const shelf = recipe('shelf', {
  base: () => ({}),
  inside: [{ recipe: box, vars: { fill: 'rgb(244, 244, 244)' } }],
})

/** `inside` twice over one recipe: a swatch in a dialog in a frame, both setting its fill. */
const swatch = recipe('swatch', {
  vars: { fill: 'white' },
  base: (v) => ({ 'background-color': v.fill }),
})
const frame = recipe('frame', {
  base: () => ({}),
  inside: [{ recipe: swatch, vars: { fill: 'rgb(1, 0, 0)' } }],
})
const dialog = recipe('dialog', {
  base: () => ({}),
  inside: [{ recipe: swatch, vars: { fill: 'rgb(0, 2, 0)' } }],
})

/** The nested swatch, with the two outer sheets in the order given. */
function nestedPage(sheets: string[]): string {
  return `<!doctype html><title>inside</title>
${sheets.map((css) => `<style>${css}</style>`).join('\n')}
<style>${swatch.css}</style>
<div class="${frame()}"><div class="${dialog()}"><p id="nested" class="${swatch()}">s</p></div></div>`
}

/** Mixes the browser computes beside glyph: each space, two percents that add to less than 100%, alpha. */
const MIXES = [
  'color-mix(in srgb, #3b82f6 30%, #f59e0b)',
  'color-mix(in oklab, #3b82f6 30%, #f59e0b)',
  'color-mix(in oklch, #3b82f6 30%, #f59e0b)',
  'color-mix(in oklch longer hue, #3b82f6 30%, #f59e0b)',
  'color-mix(in srgb, #3b82f6 20%, #f59e0b 30%)',
  'color-mix(in oklab, rgb(59 130 246 / 0.4) 50%, #f59e0b)',
]

/** A theme that fixes the dark scheme, and one that only changes colours. */
const night = defineTheme(tokens, 'night', { colorScheme: 'dark' })
const paper = defineTheme(tokens, 'paper', {
  color: { text: '#300', surface: '#ffe' },
})
/** A recipe over the tokens: a variant beats the base by layer alone, a compound beats both, a part inherits a var. */
const button = recipe('button', {
  vars: { bg: tokens.color.surface, pad: '4px' },
  base: (v) => ({ 'background-color': v.bg, padding: v.pad }),
  variants: {
    intent: {
      primary: { bg: tokens.color.primary },
      ghost: { bg: 'transparent' },
    },
    size: { small: { pad: '2px' }, medium: {} },
  },
  defaultVariants: { intent: 'primary', size: 'medium' },
  when: [{ intent: 'ghost', size: 'small', set: { pad: '0px' } }],
  parts: { icon: (v) => ({ 'padding-left': v.pad }) },
})

/** Two groups, the first with a condition nested on the root: the group declared later still wins. */
const row = recipe('row', {
  vars: { bg: 'white' },
  base: (v) => ({ 'background-color': v.bg }),
  variants: {
    stripe: { on: { '&:nth-child(odd)': { bg: 'rgb(1, 1, 1)' } } },
    tone: { red: { bg: 'rgb(255, 0, 0)' } },
  },
})

/** A theme that takes the scheme of the room around it. */
const inner = defineTheme(tokens, 'inner', { colorScheme: 'inherit' })
/** A name with everything that could end its selector or its <style>. */
const odd = defineTheme(tokens, 'modo "noche" \\ </style>', {
  colorScheme: 'dark',
})

/**
 * glyph's sheets in the reverse of their layer order, then a probe that
 * names the layers the other way round: if the order line in glyph's
 * sheets didn't fix the order, the probe's first mention would.
 */
const PAGE = `<!doctype html><title>glyph</title>
<style>${tag.css}</style>
<style>${appElements.css}</style>
<style>${base(tokens).css}</style>
<style>${tokens.css}</style>
<style>${reset.css}</style>
<style>${paper.css}</style>
<style>${night.css}</style>
<style>${inner.css}</style>
<style>${button.css}</style>
<style>${odd.css}</style>
<style>${row.css}</style>
<style>${red.css}</style>
<style>${nightfall.css}</style>
<style>${dusk.css}</style>
<style>${ember.css}</style>
<style>${card.css}</style>
<style>${shelf.css}</style>
<style>${box.css}</style>
<style>
  @layer glyph.recipes { .probe { color: rgb(0, 0, 1) } }
  @layer glyph.reset { #probe.probe { color: rgb(0, 0, 2) } }
  :where(.mine) { color: rgb(0, 0, 3) }
</style>
<p id="text">text</p>
<a id="link" href="#">link</a>
<p id="probe" class="probe">probe</p>
<a id="mine" class="mine" href="#">mine</a>
<div style="color-scheme: dark">
  <p id="inherits">inherits html's colour, resolved there</p>
  <p id="room" style="color: ${tokens.color.text}">uses the token here</p>
</div>
<p id="odd" data-theme="modo &quot;noche&quot; \\ &lt;/style&gt;">any text names a theme</p>
<p id="primary" class="${button().root}"><i id="icon" class="${button().icon}">i</i></p>
<p id="ghost-small" class="${button({ intent: 'ghost', size: 'small' }).root}">g</p>
<div><p id="row" class="${row({ stripe: 'on', tone: 'red' })}">r</p></div>
<span id="mix" style="color: color-mix(in oklch, #3b82f6 20%, white)">mix</span>
<code id="code">code</code>
<kbd id="tagged" class="${tag()}">kbd</kbd>
<div class="${card().root}"><p id="title" class="${card().title}">title</p></div>
<div class="${shelf()}"><p id="boxed" class="${box({ tone: 'dark' })}">box</p></div>
${MIXES.map((mix, i) => `<span id="mix-${i}" style="color: ${mix}">mix</span>`).join('\n')}
<span id="soft" style="color: ${tokens.color['primary-soft']}">soft</span>
<section data-theme="night">
  <div id="red" data-theme="red">
    <p id="red-text" style="background-color: ${tokens.color.surface}; outline-color: ${tokens.color.ring}; border-color: ${tokens.color['primary-soft']}">an accent in a dark room</p>
  </div>
</section>
<section data-theme="nightfall">
  <div data-theme="ember"><p id="ember-in-nightfall" style="outline-color: ${tokens.color.ring}">e</p></div>
  <div data-theme="dusk">
    <div data-theme="ember"><p id="ember-in-dusk" style="outline-color: ${tokens.color.ring}">e</p></div>
  </div>
</section>
<section data-theme="dusk">
  <div data-theme="nightfall">
    <div data-theme="ember"><p id="ember-in-nightfall-in-dusk" style="outline-color: ${tokens.color.ring}">e</p></div>
  </div>
</section>
<section id="night" data-theme="night">
  <p id="night-text">a dark room</p>
  <section id="paper" data-theme="paper">
    <p id="paper-text">a paper room inside it</p>
  </section>
  <section id="inner" data-theme="inner">an inheriting room inside it</section>
</section>`

/** The computed value of `property` on `#id`. */
function computed(page: Page, id: string, property: string): Promise<string> {
  return page.evaluate(
    ([id, property]) =>
      getComputedStyle(document.getElementById(id!)!).getPropertyValue(
        property!,
      ),
    [id, property],
  )
}

/** A colour as 0–255 channels, read by glyph: engines serialize differently. */
function bytes(css: string): number[] {
  const { red, green, blue } = readColor(css)
  return [red, green, blue].map((c) => Math.round(c * 255))
}

/** Each channel, alpha too, 0–255, at most one apart: engines round their last digit their own way. */
function expectNear(shown: string, computed: string): void {
  const channels = (css: string) => {
    const { red, green, blue, alpha } = readColor(css)
    return [red, green, blue, alpha].map((c) => c * 255)
  }
  const [a, b] = [channels(shown), channels(computed)]
  a.forEach((c, i) => expect(Math.abs(c - b[i]!)).toBeLessThanOrEqual(1))
}

for (const [name, engine] of engines) {
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  const browser = await engine.launch()
  describe(`glyph in ${name}`, () => {
    let page: Page

    beforeAll(async () => {
      page = await browser.newPage()
      await page.setContent(PAGE)
    })
    afterAll(async () => {
      await browser?.close()
    })

    test('a { light, dark } token follows the system scheme', async () => {
      await page.emulateMedia({ colorScheme: 'light' })
      expect(await computed(page, 'text', 'color')).toBe('rgb(34, 34, 34)')
      await page.emulateMedia({ colorScheme: 'dark' })
      expect(await computed(page, 'text', 'color')).toBe('rgb(238, 238, 238)')
      expect(await computed(page, 'text', 'background-color')).toBe(
        'rgba(0, 0, 0, 0)',
      )
    })

    test('…and the scheme where the token is used, not where it is defined', async () => {
      await page.emulateMedia({ colorScheme: 'light' })
      expect(await computed(page, 'room', 'color')).toBe('rgb(238, 238, 238)')
      // A property that inherits gets the value already resolved where it was set
      expect(await computed(page, 'inherits', 'color')).toBe('rgb(34, 34, 34)')
    })

    test('base reads the tokens', async () => {
      await page.emulateMedia({ colorScheme: 'light' })
      expect(await computed(page, 'link', 'color')).toBe('rgb(37, 99, 235)')
    })

    test("glyph's layer order holds whatever order its sheets come in", async () => {
      expect(await computed(page, 'probe', 'color')).toBe('rgb(0, 0, 1)')
    })

    test('your unlayered CSS wins over every layer, specificity aside', async () => {
      expect(await computed(page, 'mine', 'color')).toBe('rgb(0, 0, 3)')
    })

    test("colorScheme: 'dark' flips the light-dark tokens, whatever the system says", async () => {
      await page.emulateMedia({ colorScheme: 'light' })
      expect(await computed(page, 'night-text', 'color')).toBe(
        'rgb(238, 238, 238)',
      )
      expect(await computed(page, 'night', 'background-color')).toBe(
        'rgb(17, 17, 17)',
      )
    })

    test('a room inside another theme shows its own text and surface', async () => {
      await page.emulateMedia({ colorScheme: 'light' })
      expect(await computed(page, 'paper-text', 'color')).toBe('rgb(51, 0, 0)')
      expect(await computed(page, 'paper', 'background-color')).toBe(
        'rgb(255, 255, 238)',
      )
      // Its light-dark tokens follow the system again, not the dark room around it
      expect(await computed(page, 'paper', 'color-scheme')).toBe('light dark')
    })

    test("colorScheme: 'inherit' takes the dark of the room around it", async () => {
      await page.emulateMedia({ colorScheme: 'light' })
      expect(await computed(page, 'inner', 'color-scheme')).toBe('dark')
      expect(await computed(page, 'inner', 'color')).toBe('rgb(238, 238, 238)')
    })

    test('a theme named with quotes, a backslash and </style> still applies', async () => {
      await page.emulateMedia({ colorScheme: 'light' })
      expect(await computed(page, 'odd', 'color')).toBe('rgb(238, 238, 238)')
    })

    test('a recipe: a variant wins over the base, a compound over both, a part reads the root var (D)', async () => {
      expect(await computed(page, 'primary', 'background-color')).toBe(
        'rgb(37, 99, 235)',
      )
      expect(await computed(page, 'primary', 'padding-top')).toBe('4px')
      expect(await computed(page, 'icon', 'padding-left')).toBe('4px')
      expect(await computed(page, 'ghost-small', 'background-color')).toBe(
        'rgba(0, 0, 0, 0)',
      )
      expect(await computed(page, 'ghost-small', 'padding-top')).toBe('0px')
    })

    test('a variant with a nested condition weighs one class: the group declared later wins', async () => {
      expect(await computed(page, 'row', 'background-color')).toBe(
        'rgb(255, 0, 0)',
      )
    })

    test("colorMix computes what the browser's color-mix(in oklch) shows", async () => {
      const shown = await computed(page, 'mix', 'color')
      expect(bytes(shown)).toEqual(bytes(colorMix('#3b82f6', 'white', 20)))
    })

    test("colorMix in each space, and glyph's color-mix(), compute what the browser shows", async () => {
      for (const space of ['srgb', 'oklab', 'oklch'] as const) {
        const i = ['srgb', 'oklab', 'oklch'].indexOf(space)
        const mix = colorMix('#3b82f6', '#f59e0b', 30, { in: space })
        expectNear(await computed(page, `mix-${i}`, 'color'), mix)
      }
      for (const [i, mix] of MIXES.entries())
        expectNear(await computed(page, `mix-${i}`, 'color'), mix)
    })

    test('a color-mix() token: resolve() gives what the browser computes', async () => {
      await page.emulateMedia({ colorScheme: 'light' })
      const soft = resolve(tokens).values['color-primary-soft']
      expectNear(await computed(page, 'soft', 'color'), soft)
    })

    test('an accent in a dark room keeps its surface and text, and changes only the accent and what points to it', async () => {
      await page.emulateMedia({ colorScheme: 'light' })
      expect(await computed(page, 'red', 'color-scheme')).toBe('dark')
      expect(await computed(page, 'red-text', 'color')).toBe(
        'rgb(238, 238, 238)',
      )
      expect(await computed(page, 'red-text', 'background-color')).toBe(
        'rgb(17, 17, 17)',
      )
      expect(await computed(page, 'red-text', 'outline-color')).toBe(
        'rgb(185, 28, 28)',
      )
      expectNear(
        await computed(page, 'red-text', 'border-top-color'),
        resolve(red).values['color-primary-soft'],
      )
    })

    test("the app's element styles win over glyph's base and lose to a recipe, whatever the order of their sheets", async () => {
      expect(await computed(page, 'code', 'font-family')).toBe('fantasy')
      expect(await computed(page, 'tagged', 'font-family')).toBe('cursive')
    })

    test("a part wins over the base's nested rule, whatever that weighs", async () => {
      expect(await computed(page, 'title', 'color')).toBe('rgb(0, 1, 0)')
    })

    test("inside: the outer recipe's value for the inner one's var wins over the inner one's variant", async () => {
      expect(await computed(page, 'boxed', 'background-color')).toBe(
        'rgb(244, 244, 244)',
      )
    })

    test('an accent within a theme: a token the theme set to its own colour keeps it', async () => {
      expect(await computed(page, 'ember-in-nightfall', 'outline-color')).toBe(
        'rgb(255, 255, 0)',
      )
    })

    test('an accent within themes nested: the nearest one listed decides, whatever the sheet order', async () => {
      expect(await computed(page, 'ember-in-dusk', 'outline-color')).toBe(
        'rgb(185, 28, 28)',
      )
      expect(
        await computed(page, 'ember-in-nightfall-in-dusk', 'outline-color'),
      ).toBe('rgb(255, 255, 0)')
    })

    test('inside: the nearest outer recipe sets the var, whatever order the sheets come in', async () => {
      const nested = await browser.newPage()
      for (const sheets of [
        [frame.css, dialog.css],
        [dialog.css, frame.css],
      ]) {
        await nested.setContent(nestedPage(sheets))
        expect(await computed(nested, 'nested', 'background-color')).toBe(
          'rgb(0, 2, 0)',
        )
      }
      await nested.close()
    })
  })
}
