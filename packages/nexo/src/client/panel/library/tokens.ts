import { panel } from '../panel'
import { json } from '../params'
import { Marks } from './marks'

/**
 * Tokens (Archive's paint/tokens): CSS custom properties set on an element
 * from its params, back to what the server sent when it disconnects.
 *
 *   <div data-panel="tokens" data-tokens-values='{"accent":"#e3b341","gap":"1rem"}'>
 *   → style="--accent: #e3b341; --gap: 1rem"
 */
export const tokens = panel({
  params: { values: json({}, isTokenValues) },
  connect(el, { values }, { signal }) {
    const marks = new Marks()
    for (const [key, value] of Object.entries(values))
      marks.style(el as HTMLElement, `--${key}`, String(value))
    signal.addEventListener('abort', () => marks.restore(), { once: true })
  },
})

/** A JSON object of property names to strings or numbers. */
function isTokenValues(
  value: unknown,
): value is Record<string, string | number> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every(
      (token) => typeof token === 'string' || typeof token === 'number',
    )
  )
}
