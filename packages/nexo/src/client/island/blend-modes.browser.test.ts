/**
 * island's advanced blend modes in real engines: each pixel against the
 * value W3C Compositing and Blending Level 1's formulas give, worked out
 * here in plain numbers.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Browser, Page } from 'playwright'
import { glEngines } from '../cable/gl.fixture'

const entry = new URL('./blend-modes.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

const play = (page: Page, name: string, ...args: unknown[]) =>
  page.evaluate(
    ([name, args]) =>
      (window as any).blendModesTest[name as string](...(args as unknown[])),
    [name, args] as const,
  )

type Rgb = [number, number, number]
type Channel = 0 | 1 | 2

/** The fixture's backdrop, bytes 51, 153, 204, opaque. */
const BACKDROP: Rgb = [0.2, 0.6, 0.8]
const BACKDROP_BYTES = [51, 153, 204, 255]

/** The spec's helpers for the modes that aren't separable. */
const lum = ([r, g, b]: Rgb) => 0.3 * r + 0.59 * g + 0.11 * b
function clipColor(c: Rgb): Rgb {
  const l = lum(c)
  const [n, x] = [Math.min(...c), Math.max(...c)]
  let out = c
  if (n < 0) out = out.map((v) => l + ((v - l) * l) / (l - n)) as Rgb
  if (x > 1) out = out.map((v) => l + ((v - l) * (1 - l)) / (x - l)) as Rgb
  return out
}
const setLum = (c: Rgb, l: number) =>
  clipColor(c.map((v) => v + l - lum(c)) as Rgb)
const sat = (c: Rgb) => Math.max(...c) - Math.min(...c)
function setSat(c: Rgb, s: number): Rgb {
  const channels: [Channel, Channel, Channel] = [0, 1, 2]
  const [min, mid, max] = channels.sort((a, b) => c[a] - c[b])
  const out: Rgb = [0, 0, 0]
  if (c[max] > c[min]) {
    out[mid] = ((c[mid] - c[min]) * s) / (c[max] - c[min])
    out[max] = s
  }
  return out
}

/** A separable mode: the same function on each channel. */
const each =
  (f: (b: number, s: number) => number) =>
  (cb: Rgb, cs: Rgb): Rgb =>
    cb.map((b, i) => f(b, cs[i]!)) as Rgb

const multiply = (b: number, s: number) => b * s
const screen = (b: number, s: number) => b + s - b * s
const hardLight = (b: number, s: number) =>
  s <= 0.5 ? multiply(b, 2 * s) : screen(b, 2 * s - 1)

/** The spec's B(Cb, Cs) for the modes tested. */
const SPEC: Record<string, (cb: Rgb, cs: Rgb) => Rgb> = {
  overlay: each((b, s) => hardLight(s, b)),
  darken: each(Math.min),
  lighten: each(Math.max),
  difference: each((b, s) => Math.abs(b - s)),
  'color-dodge': each((b, s) =>
    b === 0 ? 0 : s === 1 ? 1 : Math.min(1, b / (1 - s)),
  ),
  'soft-light': each((b, s) => {
    if (s <= 0.5) return b - (1 - 2 * s) * b * (1 - b)
    const d = b <= 0.25 ? ((16 * b - 12) * b + 4) * b : Math.sqrt(b)
    return b + (2 * s - 1) * (d - b)
  }),
  hue: (cb, cs) => setLum(setSat(cs, sat(cb)), lum(cb)),
  luminosity: (cb, cs) => setLum(cb, lum(cs)),
}

/** The source `rgba` (bytes) over the opaque backdrop in `mode`, as the spec composites it, in bytes. */
function expected(mode: string, rgba: number[]): number[] {
  const cs = rgba.slice(0, 3).map((v) => v / 255) as Rgb
  const as = rgba[3]! / 255
  const mixed = SPEC[mode]!(BACKDROP, cs)
  // co = cs·αs·(1 − αb) + cb·αb·(1 − αs) + αs·αb·B, with αb = 1
  const co = BACKDROP.map((cb, i) => cb * (1 - as) + as * mixed[i]!)
  return [...co.map((v) => v * 255), 255]
}

/**
 * Pixi v8.23's GPU blends, as factors on premultiplied colours (source
 * `s`, what is below `d`, 0 to 1): the colour, then the alpha.
 */
type Px = [number, number, number, number]
const over = (s: number, d: number, sa: number) => s + d * (1 - sa)
const GPU_SPEC: Record<string, (s: Px, d: Px) => number[]> = {
  normal: (s, d) => s.map((c, i) => over(c, d[i]!, s[3])),
  add: (s, d) => s.map((c, i) => c + d[i]!),
  multiply: (s, d) => [
    ...[0, 1, 2].map((i) => s[i]! * d[i]! + d[i]! * (1 - s[3])),
    over(s[3], d[3], s[3]),
  ],
  screen: (s, d) => [
    ...[0, 1, 2].map((i) => s[i]! + d[i]! * (1 - s[i]!)),
    over(s[3], d[3], s[3]),
  ],
  erase: (s, d) => d.map((c) => c * (1 - s[3])),
  none: (s) => s,
  min: (s, d) => s.map((c, i) => Math.min(c, d[i]!)),
  max: (s, d) => s.map((c, i) => Math.max(c, d[i]!)),
  'normal-npm': (s, d) => [
    ...[0, 1, 2].map((i) => s[i]! * s[3] + d[i]! * (1 - s[3])),
    over(s[3], d[3], s[3]),
  ],
  'add-npm': (s, d) => [
    ...[0, 1, 2].map((i) => s[i]! * s[3] + d[i]!),
    s[3] + d[3],
  ],
  'screen-npm': (s, d) => [
    ...[0, 1, 2].map((i) => s[i]! * s[3] + d[i]! * (1 - s[i]!)),
    over(s[3], d[3], s[3]),
  ],
}

/** A half see-through source over a half see-through backdrop, both straight: what each GPU mode stores, in bytes. */
const SOURCE = [230, 77, 128, 153]
const UNDER: Px = [0.2, 0.6, 0.8, 0.5]
function gpuExpected(mode: string): number[] {
  const sa = SOURCE[3]! / 255
  const s = [...SOURCE.slice(0, 3).map((v) => (v / 255) * sa), sa] as Px
  const d = [...UNDER.slice(0, 3).map((v) => v * UNDER[3]), UNDER[3]] as Px
  return GPU_SPEC[mode]!(s, d).map((v) => Math.min(1, v) * 255)
}

const near = (got: number[], want: number[]) =>
  got.every((v, i) => Math.abs(v - want[i]!) <= 3)
    ? true
    : `${got} is not ${want.map(Math.round)}`

const OPAQUE = [230, 77, 128, 255]
const HALF = [230, 77, 128, 128]
const MODES = Object.keys(SPEC)

/** Every advanced mode, in the order of line's `AdvancedBlendMode`: the picture's order. */
const ALL = [
  'color',
  'color-burn',
  'color-dodge',
  'darken',
  'difference',
  'divide',
  'exclusion',
  'hard-light',
  'hard-mix',
  'hue',
  'lighten',
  'linear-burn',
  'linear-dodge',
  'linear-light',
  'luminosity',
  'negation',
  'overlay',
  'pin-light',
  'saturation',
  'soft-light',
  'subtract',
  'vivid-light',
]

for (const [name, launch, skip] of glEngines) {
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  let browser: Browser
  if (!skip) browser = await launch()
  describe.skipIf(skip)(`the GPU's blend modes in ${name}`, () => {
    let page: Page

    beforeAll(async () => {
      page = await browser.newPage()
      await page.setContent('<!doctype html><title>gpu blends</title>')
      await page.addScriptTag({ content: code })
    })
    afterAll(async () => {
      await page?.close()
    })

    for (const mode of Object.keys(GPU_SPEC))
      test(`${mode}: Pixi's factors, colour and alpha, over a half see-through backdrop`, async () => {
        const got = await play(page, 'gpuMixed', mode, SOURCE, UNDER)
        expect(near(got, gpuExpected(mode))).toBe(true)
      })
  })

  describe.skipIf(skip)(`advanced blend modes in ${name}`, () => {
    let page: Page

    beforeAll(async () => {
      page = await browser.newPage()
      await page.setContent(
        '<!doctype html><title>blend modes</title><body style="margin:0">',
      )
      await page.addScriptTag({ content: code })
    })
    afterAll(async () => {
      await browser?.close()
    })

    for (const mode of MODES)
      test(`${mode}: an opaque source over the backdrop, as the spec mixes them; beside it the backdrop`, async () => {
        const [inside, beside] = await play(page, 'mixed', mode, OPAQUE)
        expect(near(inside, expected(mode, OPAQUE))).toBe(true)
        expect(beside).toEqual(BACKDROP_BYTES)
      })

    for (const mode of ['soft-light', 'hue'])
      test(`${mode}: a half see-through source, composited as the spec's source-over`, async () => {
        const [inside] = await play(page, 'mixed', mode, HALF)
        expect(near(inside, expected(mode, HALF))).toBe(true)
      })

    test('an antialiased surface gives its backdrop too', async () => {
      const [inside] = await play(page, 'mixed', 'overlay', OPAQUE, true)
      expect(near(inside, expected('overlay', OPAQUE))).toBe(true)
    })

    test('inside a mask: mixed where the mask shows, the backdrop left as it was elsewhere', async () => {
      const [shown, hidden] = await play(page, 'masked', 'difference', OPAQUE)
      expect(near(shown, expected('difference', OPAQUE))).toBe(true)
      expect(hidden).toEqual(BACKDROP_BYTES)
    })

    test('drawn into a framebuffer, the mode mixes with what the framebuffer holds', async () => {
      const inside = await play(page, 'inTarget', 'luminosity', OPAQUE)
      expect(near(inside, expected('luminosity', OPAQUE))).toBe(true)
    })

    test('a filter with backdrop reads what is below the node as uBackTexture', async () => {
      const [inside, beside] = await play(page, 'backdropFilter')
      expect(near(inside, [204, 102, 51, 255])).toBe(true) // 1 − (0.2, 0.6, 0.8)
      expect(beside).toEqual(BACKDROP_BYTES)
    })

    test('the blend modes picture draws', async () => {
      expect(await play(page, 'picture', ALL)).toBe(true)
      const picture = process.env.BLEND_MODES_PICTURE // a path, to look at the picture
      if (picture && name === 'chromium')
        await page.locator('canvas').last().screenshot({ path: picture }) // the canvas alone
    })
  })
}
