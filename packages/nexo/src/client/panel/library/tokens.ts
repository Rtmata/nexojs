import { panel } from '../panel'
import { json } from '../params'
import { Marks } from './marks'

/**
 * Tokens: CSS custom properties set on an element from its params, back
 * to what the server sent when it disconnects. A value the browser
 * refuses (`1px }`) is an error naming it.
 *
 *   <div data-panel="tokens" data-tokens-values='{"accent":"#e3b341","gap":"1rem"}'>
 *   → style="--accent: #e3b341; --gap: 1rem"
 */
export const tokens = panel({
  params: { values: json({}, isTokenValues) },
  connect(el, { values }, { signal }) {
    const marks = new Marks()
    signal.addEventListener('abort', () => marks.restore(), { once: true }) // first: one refused below ends what was written
    for (const [key, value] of Object.entries(values)) {
      const name = `--${key}`
      marks.style(el as HTMLElement, name, String(value))
      if ((el as HTMLElement).style.getPropertyValue(name) === '')
        throw new Error(
          `panel: tokens: ${name}: "${value}" isn't a value the browser takes for a custom property`,
        )
    }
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
