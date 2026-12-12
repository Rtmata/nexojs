import {
  interpolate,
  MIX_SPACES,
  mixedText,
  type MixSpace,
} from './interpolate'
import { readColor } from './read'

/**
 * `percent` of `a` mixed with the rest of `b`, as CSS's
 * `color-mix(in <space>, a percent%, b)` does — alpha premultiplied, and in
 * oklch the shorter way round the hue, a grey taking the other's hue — so
 * a computed value looks like the one the browser would compute. The
 * space is oklch unless `in` says `oklab` or `srgb`. Returns the colour as
 * the browser writes it (`oklch(…)`, `oklab(…)`, `color(srgb …)`): it keeps
 * colours sRGB can't show, and the browser fits them to the screen.
 *
 *   colorMix('#3b82f6', 'white', 20)                  // 'oklch(0.9246 0.0376 259.81)'
 *   colorMix('#3b82f6', 'white', 20, { in: 'srgb' })  // 'color(srgb 0.8463 0.902 0.9929)'
 */
export function colorMix(
  a: string,
  b: string,
  percent: number,
  options: { readonly in?: MixSpace } = {},
): string {
  if (!(percent >= 0 && percent <= 100))
    throw new Error(
      `glyph: colorMix's percent is ${percent}; write 0 to 100, how much of the first colour`,
    )
  const space = options.in ?? 'oklch'
  if (!MIX_SPACES.includes(space))
    throw new Error(
      `glyph: colorMix's in is ${JSON.stringify(space)}; write ${MIX_SPACES.map((s) => `'${s}'`).join(', ')}`,
    )
  return mixedText(
    interpolate(readColor(a), readColor(b), percent / 100, space),
  )
}
