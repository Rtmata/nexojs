import { readColor } from './read'

/**
 * A colour glyph reads, written as hex: `#rrggbb`, or `#rrggbbaa` when its
 * alpha is below 1. For what wants hex where `resolve` and `colorMix` give
 * the browser's notation (`color(srgb …)`, `oklch(…)`): a contrast table,
 * a design tool, an email. Hex is sRGB, so a colour outside it throws
 * unless `clip: true` clips each channel, as browsers show it.
 *
 *   toHex(resolve(tokens).values['color-soft']) // '#e0ebfe'
 *   toHex('oklch(0.7 0.4 30)', { clip: true })  // '#ff0000'
 */
/* @__NO_SIDE_EFFECTS__ */
export function toHex(
  color: string,
  options: { readonly clip?: boolean } = {},
): string {
  const { red, green, blue, alpha } = readColor(color)
  const bytes = [red, green, blue].map((channel) => Math.round(channel * 255))
  const outside = bytes.some((byte) => byte < 0 || byte > 255)
  if (outside && !options.clip)
    throw new Error(
      `glyph: toHex: "${color}" is outside sRGB, which hex can't write; pass { clip: true } to clip each channel to sRGB, as browsers show it`,
    )
  if (alpha < 1) bytes.push(Math.round(alpha * 255))
  const clipped = bytes.map((byte) => Math.min(255, Math.max(0, byte)))
  return `#${clipped.map((byte) => byte.toString(16).padStart(2, '0')).join('')}`
}
