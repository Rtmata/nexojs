import { COMPONENT_STYLE, PAGE_SHEET } from '../../shared/markup/vocabulary'
import {
  pageCss,
  samePageSheet,
  sameScope,
  type ComponentStyles,
  type PageSheet,
} from '../../shared/omino/styles'
import { adopt, cssOf, drop } from '../sheets/named-sheets'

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
  adopt({ kind: COMPONENT_STYLE, name: styles.name, css })
}

/** A page-wide sheet (glyph's), once per document by name, the same way: the server's `<style>`, or adopted. */
function ensurePageSheet(sheet: PageSheet): void {
  const known = cssOf(PAGE_SHEET, sheet.name)
  if (known === null)
    return adopt({ kind: PAGE_SHEET, name: sheet.name, css: sheet.css })
  if (known.trim() !== sheet.css.trim()) throw samePageSheet(sheet.name)
}

/** How many living components use each `whileUsed` sheet this script adopted. */
const users = new Map<string, number>()

/**
 * A page-wide sheet a component lists, for that component's life. Most
 * stay in once there (glyph's). A `whileUsed` one (`withRules`') that this
 * script adopted leaves the document when its last user's life ends, so a
 * value that changes leaves no sheet behind for each; one the server wrote
 * or bridge brought stays, as markup outside this mount may use it.
 */
export function usePageSheet(sheet: PageSheet, signal: AbortSignal): void {
  const count = users.get(sheet.name)
  const elsewhere =
    count === undefined && cssOf(PAGE_SHEET, sheet.name) !== null
  if (!sheet.whileUsed || elsewhere) return ensurePageSheet(sheet)
  if (signal.aborted) return // a life already over uses nothing
  if (count === undefined)
    adopt({ kind: PAGE_SHEET, name: sheet.name, css: sheet.css })
  users.set(sheet.name, (count ?? 0) + 1)
  signal.addEventListener('abort', () => release(sheet.name), { once: true })
}

/** One user fewer; the last one takes the sheet out. */
function release(name: string): void {
  const left = users.get(name)! - 1
  if (left > 0) {
    users.set(name, left)
    return
  }
  users.delete(name)
  drop(PAGE_SHEET, name)
}

const shared = new Map<string, { sheet: CSSStyleSheet; css: string }>()

/** `shadow`: one constructed sheet per component, adopted by every instance. */
export function shadowSheet(styles: ComponentStyles): CSSStyleSheet {
  const known = shared.get(styles.name)
  if (known) {
    sameOrThrow(styles, known.css, styles.css)
    return known.sheet
  }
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
