import { nameFromText } from '../../shared/markup/name-from-text'
import { COMPONENT_STYLE, PAGE_SHEET } from '../../shared/markup/vocabulary'
import {
  adopt,
  adoptedSheets,
  cssOf,
  drop,
  namedStylesIn,
  type NamedSheet,
} from '../sheets/named-sheets'

/**
 * The named styles a response brings — each component's CSS and the
 * page-wide sheets, as omino writes them — become the document's, one of
 * each name, adopted as constructed sheets. Inserted as `<style>`, they
 * would carry another answer's nonce (or a hash the first page's policy
 * doesn't list) and a Content Security Policy would block them. One
 * already in the document with the same CSS stays, whatever nonce it came
 * with; with other CSS, the arriving one takes its place.
 */
export function bringSheets(sheets: readonly NamedSheet[]): void {
  for (const sheet of sheets) {
    const css = cssOf(sheet.kind, sheet.name)
    if (css !== null && css.trim() === sheet.css.trim()) continue
    if (css !== null) drop(sheet.kind, sheet.name)
    adopt(sheet)
  }
}

/**
 * An app's own `<style>` in a head — one omino didn't name — becomes a
 * page-wide sheet named by its CSS (`data-sheet="style-…"`, the same CSS
 * the same name): it then comes in as the page's other sheets do, adopted
 * instead of inserted (a policy would block the element), stays while the
 * next page has it too, and leaves with the page that brought it.
 */
export function nameAppStyles(head: HTMLHeadElement): void {
  const unnamed = `:scope > style:not([${COMPONENT_STYLE}], [${PAGE_SHEET}])`
  for (const style of head.querySelectorAll(unnamed))
    style.setAttribute(
      PAGE_SHEET,
      nameFromText('style', style.textContent ?? ''),
    )
}

/**
 * A whole page arrived: the page-wide sheets it doesn't list go, as the
 * page that brought them did. A component's CSS stays: it reaches only
 * that component's markup, and a later page with it finds it there.
 */
export function dropUnlisted(sheets: readonly NamedSheet[]): void {
  const listed = new Set(
    sheets.filter((s) => s.kind === PAGE_SHEET).map((s) => s.name),
  )
  for (const sheet of [...namedStylesIn(document.head), ...adoptedSheets()])
    if (sheet.kind === PAGE_SHEET && !listed.has(sheet.name))
      drop(PAGE_SHEET, sheet.name)
}

/**
 * The sheets adopted so far, written as `<style>` into the copy of the
 * head a page that leaves is kept with: when the visitor comes back, they
 * arrive with it as a response's do.
 */
export function writeAdopted(head: HTMLHeadElement): void {
  for (const { kind, name, css } of adoptedSheets()) {
    const style = head.ownerDocument.createElement('style')
    style.setAttribute(kind, name)
    style.textContent = css
    head.append(style)
  }
}
