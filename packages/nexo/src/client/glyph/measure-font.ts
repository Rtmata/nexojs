import { cssString } from '../../shared/glyph/css-string'
import type { Font, FontMetrics } from '../../shared/glyph/fonts'
import { round } from '../../shared/glyph/grammar/numbers'
import { faceDescriptors, loadProblem } from './load-font'

/** A name no page uses, so the font measured is this file and nothing the page already has. */
const PROBE = 'glyph measure probe'

/** Text with the letters' usual mix, for an average width. */
const SAMPLE = 'The quick brown fox jumps over the lazy dog, 0123456789.'

/**
 * Development only, from your dev entry: the numbers for a font's
 * `metrics`, measured by this browser itself — no font-file reader.
 * Loads the font's first file, measures it and the device font with a
 * canvas at 100px, prints a line to copy and returns the same numbers.
 * Browsers read different tables of a font, so this is this browser's
 * view; a device font that isn't installed measures the default instead.
 *
 *   measureFont(fonts.body, { local: 'Arial' })
 *   // glyph: Inter over Arial → metrics: { local: 'Arial', sizeAdjust: 1.0715, ascent: 0.9035, descent: 0.2253 }
 */
export async function measureFont(
  font: Font,
  { local = font.metrics?.local }: { readonly local?: string } = {},
): Promise<FontMetrics> {
  const deviceFont = deviceFontOf(font, local)
  const context = document.createElement('canvas').getContext('2d')
  if (!context)
    throw new Error(
      `glyph: measureFont ${JSON.stringify(font.family)}: this browser gives no 2D canvas to measure with; measure in another browser`,
    )
  const file = font.files[0]!
  const face = new FontFace(
    PROBE,
    `url("${cssString(file.src)}")`,
    faceDescriptors(file),
  )
  try {
    await face.load()
  } catch (cause) {
    throw new Error(
      `glyph: measureFont ${JSON.stringify(font.family)}: ${loadProblem(file.src, 0, cause)}`,
      { cause },
    )
  }
  document.fonts.add(face)
  try {
    return logged(font, measured(deviceFont, context))
  } finally {
    document.fonts.delete(face)
  }
}

/** The device font to measure against, or an error that says how to name one. */
function deviceFontOf(font: Font, local: string | undefined): string {
  if (local) return local
  throw new Error(
    `glyph: measureFont ${font.family}: say which device font it falls back to: { local: 'Arial' }`,
  )
}

/** The line to copy, printed; the same numbers returned. */
function logged(font: Font, metrics: FontMetrics): FontMetrics {
  console.log(
    `glyph: ${font.family} over ${metrics.local} → metrics: ${shown(metrics)}`,
  )
  return metrics
}

/** size-adjust = the font's width over the device font's; the overrides are relative to the adjusted size (Chrome's formula). */
function measured(
  local: string,
  context: CanvasRenderingContext2D,
): FontMetrics {
  const own = textAt100(context, PROBE)
  const sizeAdjust = own.width / textAt100(context, local).width
  const ratio = (px: number) => round(px / 100 / sizeAdjust)
  return {
    local,
    sizeAdjust: round(sizeAdjust),
    ascent: ratio(own.fontBoundingBoxAscent),
    descent: ratio(own.fontBoundingBoxDescent),
  }
}

/** The sample text in `family` at 100px, measured by a canvas. */
function textAt100(
  context: CanvasRenderingContext2D,
  family: string,
): TextMetrics {
  context.font = `100px "${cssString(family)}"`
  return context.measureText(SAMPLE)
}

function shown({ local, sizeAdjust, ascent, descent }: FontMetrics): string {
  return `{ local: '${local}', sizeAdjust: ${sizeAdjust}, ascent: ${ascent}, descent: ${descent} }`
}
