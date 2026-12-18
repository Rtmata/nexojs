import { nameFromText } from '../../shared/markup/name-from-text'
import { COMPONENT_STYLE, PAGE_SHEET } from '../../shared/markup/vocabulary'
import {
  adopt,
  adoptedSheets,
  cssOf,
  drop,
  inUse,
  namedStylesIn,
  refuseImport,
  useSheet,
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
    adopt(sheet, 'bridge')
  }
}

/**
 * The markup bridge brought counts as a user of the page-wide sheets its
 * response listed, for as long as `signal` (its segment's or body's life)
 * lives: a component that used one too and ends doesn't take it from that
 * markup (see `useSheet`, the count omino shares).
 */
export function useSheets(
  sheets: readonly NamedSheet[],
  signal: AbortSignal,
): void {
  for (const sheet of sheets)
    if (sheet.kind === PAGE_SHEET) useSheet(PAGE_SHEET, sheet.name, { signal })
}

/**
 * The sheets a head brings: the CSS omino names, then each of the app's
 * own `<style>` — one omino didn't name — as a page-wide sheet keyed by
 * its CSS (`style-…`, the same CSS the same key). So it comes in adopted
 * instead of inserted (a policy would block the element), stays while the
 * next page has it too, and leaves with the page that brought it. Its
 * `media` stays its condition, as an `@media` around its CSS (a sheet
 * adopted has no attribute to carry it); one that starts with an
 * `@import` throws, as `adopt` does, unless this page already has it (it
 * stays, never adopted). The key is worked out each time heads are
 * compared: nothing is written on the app's element.
 */
export function sheetsIn(head: HTMLHeadElement): NamedSheet[] {
  const keysOnThisPage = new Set(ownStylesIn(document.head).map(keyOf))
  const own = ownStylesIn(head).map((style): NamedSheet => {
    const name = keyOf(style)
    // the raw text: ownCss wraps it in @media, where an @import is no longer at the start and refuseImport would miss it
    if (!keysOnThisPage.has(name))
      refuseImport(style.textContent ?? '', name, 'bridge')
    return { kind: PAGE_SHEET, name, css: ownCss(style) }
  })
  return [...namedStylesIn(head), ...own]
}

/**
 * A whole page arrived: the page-wide sheets it doesn't list go, as the
 * page that brought them did, an app's own `<style>` by its key — but
 * never one with a living user (a persisted component's `withRules`). A
 * component's CSS stays: it reaches only that component's markup, and a
 * later page with it finds it there.
 */
export function dropUnlisted(sheets: readonly NamedSheet[]): void {
  const listed = new Set(
    sheets.filter((s) => s.kind === PAGE_SHEET).map((s) => s.name),
  )
  for (const sheet of [...namedStylesIn(document.head), ...adoptedSheets()])
    if (
      sheet.kind === PAGE_SHEET &&
      !listed.has(sheet.name) &&
      !inUse(PAGE_SHEET, sheet.name)
    )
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

/** The key an app's own `<style>` is known by: its CSS (with its condition) hashed, the same CSS the same key. */
function keyOf(style: Element): string {
  return nameFromText('style', ownCss(style))
}

/** An app's own `<style>` as a sheet holds it: its CSS, inside an `@media` when it has one. */
function ownCss(style: Element): string {
  const css = style.textContent ?? ''
  const media = style.getAttribute('media')?.trim()
  return media ? `@media ${media} {\n${css}\n}` : css
}
