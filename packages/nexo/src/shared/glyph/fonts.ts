import { cssString } from './css-string'
import type { Sheet } from './sheet'
import { BREAKS_OUT_OF_CSS } from './style-block'

/** One file of a font: a weight (a range for a variable font) and a style. */
export interface FontFile {
  /** Your own file, a path or URL: glyph never downloads. */
  readonly src: string
  /** `400`, or `'100 900'` for a variable font. */
  readonly weight?: number | string
  readonly style?: FontStyleWord
}

/**
 * The fallback, adjusted to the font so nothing moves when it arrives:
 * a font on the device (`local`) and the numbers `measureFont`
 * prints, as ratios — `sizeAdjust: 1.07` is `size-adjust: 107%`.
 */
export interface FontMetrics {
  readonly local: string
  readonly sizeAdjust: number
  readonly ascent: number
  readonly descent: number
  readonly lineGap?: number
}

/** What `defineFonts` takes for each font. */
export interface FontDefinition {
  readonly family: string
  readonly files: readonly FontFile[]
  /** `font-display`; `swap` when left out. */
  readonly display?: FontDisplayWord
  /** What shows before and without it, CSS's own words: `sans-serif`, `Georgia, serif`. */
  readonly fallback: string
  readonly metrics?: FontMetrics
}

/** A font as `defineFonts` gives it: `stack` goes into a token (`font: { body: fonts.body.stack }`). */
export interface Font {
  readonly family: string
  /** `"Inter", "Inter fallback", sans-serif`: the font, its adjusted fallback, the rest. */
  readonly stack: string
  readonly files: readonly FontFile[]
  readonly metrics?: FontMetrics
}

/** Each font by its key, and the sheet of `@font-face` rules that a `styles` list names. */
export type Fonts<F> = { readonly [K in keyof F]: Font } & Sheet

/** What each font of `F` must be: a definition, or, for a key the fonts keep, an error that says why. */
export type CheckedFonts<F> = {
  readonly [K in keyof F]: K extends 'name' | 'css'
    ? "glyph: a font can't be called name or css: the fonts keep them for their sheet"
    : FontDefinition
}

/** Which face of a font `preloadFont` gives the link for. */
export interface PreloadFace {
  /** `400` when left out: the weight body text shows. */
  readonly weight?: number
  /** `normal` when left out. */
  readonly style?: FontStyleWord
}

/**
 * Your font files as `@font-face` rules, written once from one declaration:
 * the family name can't drift between the rule and its uses, since
 * the token takes `stack`. With `metrics`, a fallback face from a device
 * font, sized to match. The rules stay out of layers: `@font-face`
 * has no cascade to order, and the same text serves an iframe.
 *
 *   const fonts = defineFonts({
 *     body: { family: 'Inter', files: [{ src: '/fonts/inter.woff2', weight: '100 900' }], fallback: 'sans-serif' },
 *   })
 *   const tokens = defineTokens({ font: { body: fonts.body.stack } })
 *   static styles = [fonts, tokens]
 */
/* @__NO_SIDE_EFFECTS__ */
export function defineFonts<const F extends CheckedFonts<F>>(
  definitions: F,
): Fonts<F> {
  const entries = Object.entries(definitions as Record<string, FontDefinition>)
  for (const [key, definition] of entries) checkDefinition(key, definition)
  const rules = entries.flatMap(([, definition]) => facesOf(definition))
  const fonts = entries.map(([key, definition]) => [key, fontOf(definition)])
  return Object.freeze({
    ...Object.fromEntries(fonts),
    name: `glyph.fonts(${entries.map(([key]) => key).join(', ')})`,
    css: rules.join('\n'),
  }) as Fonts<F>
}

/**
 * The `<link rel="preload">` for the one file that draws a weight and
 * style of the font — 400 normal unless asked, what body text shows — as
 * HTML for the `<head>`: omino places it with `raw()`, any other page as
 * it is. One file only: every preload competes with the page's first
 * image and CSS, so the faces shown lower load when the text asks.
 * A file without a weight draws any; a range, the weights inside it.
 *
 *   <head>{raw(preloadFont(fonts.body))}</head>
 *   preloadFont(fonts.body, { weight: 700, style: 'italic' })
 */
export function preloadFont(font: Font, face: PreloadFace = {}): string {
  const { weight = 400, style = 'normal' } = face
  const file = font.files.find(
    (f) => (f.style ?? 'normal') === style && drawsWeight(f, weight),
  )
  if (!file) {
    const drawn = font.files.map(
      (f) => `${f.weight ?? 'any weight'} ${f.style ?? 'normal'}`,
    )
    throw new Error(
      `glyph: preloadFont: ${JSON.stringify(font.family)} has no file for weight ${weight}, ${style}; its files draw ${drawn.join(', ')}`,
    )
  }
  const type = MEDIA_TYPES[extensionOf(file.src)]
  const typed = type ? ` type="${type}"` : ''
  return `<link rel="preload" as="font"${typed} href="${htmlAttribute(file.src)}" crossorigin>`
}

/** Whether `file` draws `weight`: no weight is any, a range holds its ends, a keyword is its number. */
function drawsWeight(file: FontFile, weight: number): boolean {
  if (file.weight === undefined) return true
  const [low, high = low] = String(file.weight)
    .split(/\s+/)
    .map((w) => WEIGHT_KEYWORDS[w] ?? Number(w))
  return weight >= low! && weight <= high!
}

const WEIGHT_KEYWORDS: Record<string, number> = { normal: 400, bold: 700 }

/** One `@font-face` per file, then the adjusted fallback when there are metrics. */
function facesOf(definition: FontDefinition): string[] {
  const { family, files, display = 'swap', metrics } = definition
  const faces = files.map((file) => faceRule(family, file, file.src, display))
  return metrics ? [...faces, fallbackRule(family, metrics)] : faces
}

/** `@font-face` for one file at `url` (its own path, or a `blob:` URL for bytes). */
export function faceRule(
  family: string,
  file: Omit<FontFile, 'src'>,
  url: string,
  display: FontDisplayWord,
): string {
  const format = FORMATS[extensionOf(url)]
  const lines = [
    `font-family: "${cssString(family)}";`,
    `src: url("${cssString(url)}")${format ? ` format("${format}")` : ''};`,
    ...(file.weight === undefined ? [] : [`font-weight: ${file.weight};`]),
    ...(file.style === undefined ? [] : [`font-style: ${file.style};`]),
    `font-display: ${display};`,
  ]
  return `@font-face {\n${lines.map((l) => `  ${l}`).join('\n')}\n}`
}

function fallbackRule(family: string, metrics: FontMetrics): string {
  const { local, sizeAdjust, ascent, descent, lineGap = 0 } = metrics
  const lines = [
    `font-family: "${cssString(fallbackName(family))}";`,
    `src: local("${cssString(local)}");`,
    `size-adjust: ${percent(sizeAdjust)};`,
    `ascent-override: ${percent(ascent)};`,
    `descent-override: ${percent(descent)};`,
    `line-gap-override: ${percent(lineGap)};`,
  ]
  return `@font-face {\n${lines.map((l) => `  ${l}`).join('\n')}\n}`
}

function fontOf(definition: FontDefinition): Font {
  const { family, files, fallback, metrics } = definition
  const adjusted = metrics ? [`"${cssString(fallbackName(family))}"`] : []
  const stack = [`"${cssString(family)}"`, ...adjusted, fallback].join(', ')
  return Object.freeze({
    family,
    stack,
    files: Object.freeze([...files]),
    metrics,
  })
}

function fallbackName(family: string): string {
  return `${family} fallback`
}

function percent(ratio: number): string {
  return `${Math.round(ratio * 10000) / 100}%`
}

const FORMATS: Record<string, string> = {
  woff2: 'woff2',
  woff: 'woff',
  ttf: 'truetype',
  otf: 'opentype',
}

const MEDIA_TYPES: Record<string, string> = {
  woff2: 'font/woff2',
  woff: 'font/woff',
  ttf: 'font/ttf',
  otf: 'font/otf',
}

/** `woff2` from `/fonts/inter.woff2?v=3`; `''` for a `blob:` URL or none. */
function extensionOf(url: string): string {
  const path = url.split(/[?#]/)[0]!
  const dot = path.lastIndexOf('.')
  return dot < 0 ? '' : path.slice(dot + 1).toLowerCase()
}

function htmlAttribute(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

/** What a weight may be: a number, a range of two, or a keyword; each number 1–1000 (CSS Fonts 4). */
const WEIGHT = /^(?:normal|bold|\d+(?:\.\d+)?(?:\s+\d+(?:\.\d+)?)?)$/

/**
 * A mistake in a declaration is a mistake in code: it throws, saying the
 * first one (CONTRIBUTING). Plain JS (TS stops a reserved key already)
 * may give anything, so each check stands on the ones before it.
 */
function checkDefinition(key: string, definition: FontDefinition): void {
  const fail = (problem: string): never => {
    throw new Error(`glyph: defineFonts ${key}: ${problem}`)
  }
  const { family, files, fallback, metrics, display } = definition
  if (key === 'name' || key === 'css')
    fail(
      "a font can't be called name or css: the fonts keep them for their sheet",
    )
  if (!isText(family)) fail('family is the font\'s name, such as "Inter"')
  if (!Array.isArray(files) || files.length === 0)
    fail('files lists at least one file: [{ src: "/fonts/inter.woff2" }]')
  const badFile = files.map(fileProblem).find(Boolean)
  if (badFile) fail(badFile)
  if (!isText(fallback) || BREAKS_OUT_OF_CSS.test(fallback))
    fail('fallback is what shows without the font, such as "sans-serif"')
  const badDisplay = displayProblem(display)
  if (badDisplay) fail(badDisplay)
  const badMetrics = metrics === undefined ? undefined : metricsProblem(metrics)
  if (badMetrics) fail(badMetrics)
}

function fileProblem(file: FontFile): string | undefined {
  const { src } = file
  if (typeof src !== 'string' || src === '' || /[\n\r]/.test(src))
    return `${JSON.stringify(src)} can't be a file's src`
  return faceProblem(file)
}

/**
 * What is wrong with a file's weight or style, if anything: both go into
 * the `@font-face` as they are, so only CSS's own words pass. `loadFont`
 * checks a person's files with it.
 */
export function faceProblem({
  weight,
  style,
}: Omit<FontFile, 'src'>): string | undefined {
  if (weight !== undefined && !isWeight(String(weight)))
    return `weight ${JSON.stringify(weight)} is a number such as 400, a range such as "100 900", normal or bold; each number from 1 to 1000`
  if (style !== undefined && !STYLES.includes(style))
    return `style ${JSON.stringify(style)} is normal, italic or oblique`
  return undefined
}

/** What is wrong with a `display`, if anything: it goes into the `@font-face` as it is. */
export function displayProblem(display: unknown): string | undefined {
  if (display === undefined || isDisplayWord(display)) return undefined
  return `display ${JSON.stringify(display)} is auto, block, swap, fallback or optional`
}

const STYLES = ['normal', 'italic', 'oblique'] as const

/** `font-style`'s words a face takes. */
type FontStyleWord = (typeof STYLES)[number]

const DISPLAYS = ['auto', 'block', 'swap', 'fallback', 'optional'] as const

/** `font-display`'s words. */
export type FontDisplayWord = (typeof DISPLAYS)[number]

function isDisplayWord(value: unknown): value is FontDisplayWord {
  return (DISPLAYS as readonly unknown[]).includes(value)
}

function isWeight(text: string): boolean {
  if (!WEIGHT.test(text)) return false
  const numbers = text.split(/\s+/).filter((w) => !(w in WEIGHT_KEYWORDS))
  return numbers.map(Number).every((n) => n >= 1 && n <= 1000)
}

function metricsProblem(metrics: FontMetrics): string | undefined {
  if (!isText(metrics.local))
    return 'metrics.local names a font on the device, such as "Arial"'
  const bad = RATIOS.find((k) => !isRatio(metrics[k], k === 'lineGap'))
  return (
    bad && `metrics.${bad} is a ratio such as 1.07, as measureFont prints it`
  )
}

const RATIOS = ['sizeAdjust', 'ascent', 'descent', 'lineGap'] as const

/** A number from 0 up; `optional` lets it be left out (only lineGap is). */
function isRatio(n: unknown, optional: boolean): boolean {
  if (optional && n === undefined) return true
  return typeof n === 'number' && Number.isFinite(n) && n >= 0
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== ''
}
