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
 * page-wide sheets, as omino writes them, and an app's own `<style>` by
 * the key of its CSS (see `sheetsIn`) — become the document's, one of
 * each name, adopted as constructed sheets. Inserted as `<style>`, they
 * would carry another answer's nonce (or a hash the first page's policy
 * doesn't list) and a Content Security Policy would block them. One
 * already in the document with the same CSS stays, whatever nonce it came
 * with — an app's own `<style>` among them, found by the same key; with
 * other CSS, the arriving one takes its place.
 */
export function bringSheets(sheets: readonly NamedSheet[]): void {
  const ownHere = new Set(ownStylesIn(document.head).map(keyOf))
  for (const sheet of sheets) {
    if (sheet.kind === PAGE_SHEET && ownHere.has(sheet.name)) continue
    const css = cssOf(sheet.kind, sheet.name)
    if (css !== null && css.trim() === sheet.css.trim()) continue
    if (css !== null) drop(sheet.kind, sheet.name)
    adopt(sheet)
  }
}

/**
 * The sheets a head brings: the CSS omino names, then each of the app's
 * own `<style>` — one omino didn't name — as a page-wide sheet keyed by
 * its CSS (`style-…`, the same CSS the same key). So it comes in adopted
 * instead of inserted (a policy would block the element), stays while the
 * next page has it too, and leaves with the page that brought it. The key
 * is worked out each time heads are compared: nothing is written on the
 * app's element.
 */
export function sheetsIn(head: HTMLHeadElement): NamedSheet[] {
  const own = ownStylesIn(head).map((style): NamedSheet => ({
    kind: PAGE_SHEET,
    name: keyOf(style),
    css: style.textContent ?? '',
  }))
  return [...namedStylesIn(head), ...own]
}

/**
 * A whole page arrived: the page-wide sheets it doesn't list go, as the
 * page that brought them did, an app's own `<style>` by its key. A
 * component's CSS stays: it reaches only that component's markup, and a
 * later page with it finds it there.
 */
export function dropUnlisted(sheets: readonly NamedSheet[]): void {
  const listed = new Set(
    sheets.filter((s) => s.kind === PAGE_SHEET).map((s) => s.name),
  )
  for (const sheet of [...namedStylesIn(document.head), ...adoptedSheets()])
    if (sheet.kind === PAGE_SHEET && !listed.has(sheet.name))
      drop(PAGE_SHEET, sheet.name)
  for (const style of ownStylesIn(document.head))
    if (!listed.has(keyOf(style))) style.remove()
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

/** The app's own `<style>` in a head: the ones omino didn't name. */
function ownStylesIn(head: HTMLHeadElement): Element[] {
  return [...head.querySelectorAll(OWN_STYLE)]
}

const OWN_STYLE = `:scope > style:not([${COMPONENT_STYLE}], [${PAGE_SHEET}])`

/** The key an app's own `<style>` is known by: its CSS hashed, the same CSS the same key. */
function keyOf(style: Element): string {
  return nameFromText('style', style.textContent ?? '')
}
