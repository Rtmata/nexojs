/**
 * The style values ensureCssValue lets through, read by real engines
 * (Chromium, WebKit, Firefox): none may write a declaration of its own,
 * nor swallow the one after it. Values come from a seeded generator over
 * the characters that end or hide a declaration, plus the attacks found
 * so far; the browser's reading of each accepted one is the verdict.
 */
import { afterAll, describe, expect, test } from 'bun:test'
import { chromium, firefox, webkit, type BrowserType } from 'playwright'
import { ensureCssValue } from './attributes'

const engines: [string, BrowserType][] = [
  ['chromium', chromium],
  ['webkit', webkit],
  ['firefox', firefox],
]

/** Values that wrote a declaration of their own past an earlier check. */
const ATTACKS = [
  'red; color: blue',
  '/*"*/;position:fixed',
  '"x\n;position:fixed',
  'url(a"b);position:fixed',
  'var(--x, "(" ); color: red',
  'fn(a "(" ); color: red',
  'url( "x(");position:fixed',
  'url(a(b);color:red;x:)',
  'u\\rl(a(b);color:red;x:)',
  'url( ")" );color:red',
  '@url(a")");color:red',
  '#url(a")");color:red',
  'url( "a)");position:fixed;--x:"x"',
  'url(x',
  '"',
  '"a);position:fixed;"',
  'calc(1px',
  'a\\',
  '/* open',
  '"x\f;color:red',
  '"x\r;color:red',
  '\\75 rl(a(b);color:red;x:)',
]

/** Values a page writes and that must keep working. */
const LEGITIMATE = [
  'url("a;b.png")',
  'url(data:image/png;base64,iVBORw0KGgo=)',
  'calc(1px + 2px)',
  'image-set("a.png" 1x)',
  'var(--f, "a;(b")',
  '"Helvetica Neue", sans-serif',
  'rgb(0 0 0 / 50%)',
  'red !important',
]

/** The pieces generated values are made of: what opens, closes, escapes or ends something in CSS. */
const PIECES = [
  '"',
  "'",
  '(',
  ')',
  'url(',
  'url( ',
  'URL(',
  '@',
  '#',
  '\\',
  ';',
  '{',
  '}',
  '[',
  ']',
  ' ',
  '\n',
  '/*',
  '*/',
  'a',
  'red',
  ':',
  'color:red',
  ',',
  'var(--x,',
  '-',
  '!important',
  'é',
  '\r',
  '\f',
  '\r\n',
  '\0',
  '\t',
  '\\75 rl(',
  '\\28 ',
  '1',
  'e',
  '+',
  '.',
]

/** mulberry32: the same values on every run. */
function seeded(seed: number): () => number {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function generated(count: number): string[] {
  const random = seeded(20261218)
  return Array.from({ length: count }, () => {
    const length = 1 + Math.floor(random() * 8)
    return Array.from(
      { length },
      () => PIECES[Math.floor(random() * PIECES.length)]!,
    ).join('')
  })
}

/** Whether omino lets the value through; anything thrown but its own refusal is a bug of the reader, and fails the test. */
function accepted(value: string): boolean {
  try {
    ensureCssValue('p', 'background', value)
    return true
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('omino:'))
      return false
    throw error
  }
}

const candidates = [...ATTACKS, ...generated(4000)]
const letThrough = candidates.filter(accepted)

for (const [name, engine] of engines) {
  // Launched outside any hook or test: when a test times out, bun kills every process they started.
  const browser = await engine.launch()
  afterAll(() => browser.close())

  describe(`style values in ${name}`, () => {
    test('none it lets through writes a declaration of its own or swallows the next one', async () => {
      const page = await browser.newPage()
      const injected = await page.evaluate((values) => {
        const element = document.createElement('p')
        const wrong: string[] = []
        for (const value of values)
          // a custom property keeps what background drops as invalid, so both readings are checked
          for (const property of ['background', '--probe-value']) {
            element.setAttribute(
              'style',
              `--probe-a: 1; ${property}: ${value}; --probe-b: 2`,
            )
            const names = [...element.style]
            const own = names.every(
              (n) => n.startsWith('background') || n.startsWith('--probe-'),
            )
            if (!own || !names.includes('--probe-b')) wrong.push(value)
          }
        return [...new Set(wrong)]
      }, letThrough)
      await page.close()
      expect(injected).toEqual([])
    })
  })
}

describe('style values a page writes', () => {
  test('pass', () => {
    expect(LEGITIMATE.filter((value) => !accepted(value))).toEqual([])
  })
})
