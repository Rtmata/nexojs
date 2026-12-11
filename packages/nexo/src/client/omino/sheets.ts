import { COMPONENT_STYLE, PAGE_SHEET } from '../../shared/markup/vocabulary'
import {
  pageCss,
  samePageSheet,
  type ComponentStyles,
  type PageSheet,
} from '../../shared/omino/styles'
import { adopt, cssOf } from '../sheets/named-sheets'

/**
 * A component's CSS in the browser: once per document. A page the server
 * already styled (`<style data-scope-for>` in `<head>`) is left as it is;
 * otherwise the CSS is adopted as a constructed sheet, which a Content
 * Security Policy doesn't block the way it does an inserted `<style>`.
 */
export function ensureSheet(styles: ComponentStyles): void {
  const css = pageCss(styles)
  const known = cssOf(COMPONENT_STYLE, styles.name)
  if (known !== null) return sameOrThrow(styles.name, known, css)
  adopt({ kind: COMPONENT_STYLE, name: styles.name, css })
}

/** A page-wide sheet (glyph's), once per document by name, the same way: the server's `<style>`, or adopted. */
export function ensurePageSheet(sheet: PageSheet): void {
  const known = cssOf(PAGE_SHEET, sheet.name)
  if (known === null)
    return adopt({ kind: PAGE_SHEET, name: sheet.name, css: sheet.css })
  if (known.trim() !== sheet.css.trim()) throw samePageSheet(sheet.name)
}

const shared = new Map<string, { sheet: CSSStyleSheet; css: string }>()

/** `shadow`: one constructed sheet per component, adopted by every instance. */
export function shadowSheet(styles: ComponentStyles): CSSStyleSheet {
  const known = shared.get(styles.name)
  if (known)
    return (sameOrThrow(styles.name, known.css, styles.css), known.sheet)
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(styles.css)
  shared.set(styles.name, { sheet, css: styles.css })
  return sheet
}

/** Two components with one name and different styles would share a sheet: an error here as on the server. */
function sameOrThrow(name: string, known: string, css: string): void {
  if (known.trim() === css.trim()) return
  throw new Error(
    `omino: two components named "${name}" have different styles; the scope is the class name, so give one another name`,
  )
}
