import { COMPONENT_STYLE, PAGE_SHEET } from '../../shared/markup/vocabulary'
import {
  pageCss,
  samePageSheet,
  sameScope,
  type ComponentStyles,
  type PageSheet,
} from '../../shared/omino/styles'
import { adopt, cssOf, refuseImport, useSheet } from '../sheets/named-sheets'

/**
 * A component's CSS in the browser: once per document. A page the server
 * already styled (`<style data-scope-for>` in `<head>`) is left as it is;
 * otherwise the CSS is adopted as a constructed sheet, which a Content
 * Security Policy doesn't block the way it does an inserted `<style>`.
 */
export function ensureSheet(styles: ComponentStyles): void {
  const css = pageCss(styles)
  const known = cssOf(COMPONENT_STYLE, styles.name)
  if (known !== null) return sameOrThrow(styles, known, css)
  adopt({ kind: COMPONENT_STYLE, name: styles.name, css }, 'omino')
}

/** A page-wide sheet (glyph's), once per document by name, the same way: the server's `<style>`, or adopted. */
function ensurePageSheet(sheet: PageSheet): void {
  const known = cssOf(PAGE_SHEET, sheet.name)
  if (known === null)
    return adopt(
      { kind: PAGE_SHEET, name: sheet.name, css: sheet.css },
      'omino',
    )
  if (known.trim() !== sheet.css.trim()) throw samePageSheet(sheet.name)
}

/**
 * A page-wide sheet a component lists, for that component's life. Most
 * stay in once there (glyph's). A `whileUsed` one (`withRules`') counts
 * the component as a user, in the count bridge shares (`useSheet`), and
 * leaves the document when its last user — a component, or markup bridge
 * brought that lists it — is gone, so a value that changes leaves no sheet
 * behind for each. One the server wrote as `<style>` stays, as markup
 * outside this mount may use it.
 */
export function usePageSheet(sheet: PageSheet, signal: AbortSignal): void {
  if (!sheet.whileUsed) return ensurePageSheet(sheet)
  if (signal.aborted) return // a life already over uses nothing
  ensurePageSheet(sheet)
  useSheet(PAGE_SHEET, sheet.name, { signal, whileUsed: true })
}

const shared = new Map<string, { sheet: CSSStyleSheet; css: string }>()

/** `shadow`: one constructed sheet per component, adopted by every instance. */
export function shadowSheet(styles: ComponentStyles): CSSStyleSheet {
  const known = shared.get(styles.name)
  if (known) {
    sameOrThrow(styles, known.css, styles.css)
    return known.sheet
  }
  refuseImport(styles.css, styles.name, 'omino')
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(styles.css)
  shared.set(styles.name, { sheet, css: styles.css })
  return sheet
}

/** Two styles with one name would share a sheet: an error here as on the server. */
function sameOrThrow(
  styles: ComponentStyles,
  known: string,
  css: string,
): void {
  if (known.trim() !== css.trim()) throw sameScope(styles)
}
