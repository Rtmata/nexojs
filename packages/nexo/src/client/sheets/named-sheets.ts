import { COMPONENT_STYLE, PAGE_SHEET } from '../../shared/markup/vocabulary'

/**
 * The CSS omino names, in the browser: a component's (`data-scope-for`) and
 * the page-wide sheets (`data-sheet`), one of each name per document. The
 * server writes them as `<style>` in `<head>`; what comes later — a
 * component mounted in the browser, a page or a segment bridge brings —
 * is a constructed sheet in `document.adoptedStyleSheets`, which a Content
 * Security Policy doesn't block (an inserted `<style>` it does, without the
 * nonce or hash of the page that set the policy).
 *
 * omino and bridge are bundled apart, so neither keeps a list of its own:
 * each adopted sheet carries its kind, name and CSS under a registered
 * symbol (`Symbol.for`, the same in every script of the page), and the
 * document's `adoptedStyleSheets` is the one list both read. Its users
 * are counted on each sheet the same way (see `useSheet`), a server's
 * `<style>` too: a mount using a `whileUsed` sheet, and bridge for the
 * markup it brought that lists it.
 */

/** The marker a named `<style>` carries: a component's CSS, or a page-wide sheet. */
export type SheetKind = typeof COMPONENT_STYLE | typeof PAGE_SHEET

/** A named sheet: its kind, its name and the CSS it holds. */
export interface NamedSheet {
  readonly kind: SheetKind
  readonly name: string
  readonly css: string
}

/**
 * An `@import` where a sheet loads one: at its start, after only space,
 * comments, `@charset` and `@layer` statements (CSS Cascade 5). Anywhere
 * else every sheet ignores it, a `<style>` too. Each alternative starts
 * with its own character and a comment ends at its first closing mark,
 * so the text is read once.
 */
const IMPORT_AT_START =
  /^(?:\s|\/\*(?:[^*]|\*(?!\/))*\*\/|@charset "[^"]*";|@layer[^;{]*;)*(@import[^;]*)/i

const NAMED = Symbol.for('nexo.named-sheet')
const USE = Symbol.for('nexo.named-sheet.use')

/** Who uses a sheet now (adopted, or the server's `<style>`), and whether it leaves when the last one goes. */
interface Use {
  users: number
  whileUsed: boolean
}

type Adopted = CSSStyleSheet & { [NAMED]?: NamedSheet; [USE]?: Use }

/** What its users are counted on: the adopted sheet, or the `<style>` the server wrote. */
type Counted = object & { [USE]?: Use }

/** The CSS of the sheet of this kind and name in the document — a `<style>` the server wrote, or one adopted since — or `null`. */
export function cssOf(kind: SheetKind, name: string): string | null {
  const style = styleOf(kind, name)
  if (style) return style.textContent ?? ''
  return adoptedOf(kind, name)?.[NAMED]!.css ?? null
}

/**
 * Before a constructed sheet is made of `css`: one that starts with an
 * `@import` throws, naming the sheet and `owner` (the module making it),
 * as a constructed sheet drops its imports with only a warning in the
 * console, and the page would look otherwise than when the server wrote
 * that CSS as a `<style>`.
 */
export function refuseImport(css: string, name: string, owner: string): void {
  const imported = IMPORT_AT_START.exec(css)?.[1]
  if (imported === undefined) return
  throw new Error(
    `${owner}: the sheet "${name}" starts with ${imported.trim()}, which an adopted sheet can't load (the browser drops it); write it as <link rel="stylesheet" href="…">`,
  )
}

/** Adds a sheet to the document as a constructed one, after the rest; `owner` names the module adopting it, for `refuseImport`'s error. */
export function adopt(sheet: NamedSheet, owner: string): void {
  refuseImport(sheet.css, sheet.name, owner)
  const adopted: Adopted = new CSSStyleSheet()
  adopted.replaceSync(sheet.css)
  adopted[NAMED] = sheet
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, adopted]
}

/** Takes the sheet of this kind and name out of the document, whichever way it came in. */
export function drop(kind: SheetKind, name: string): void {
  styleOf(kind, name)?.remove()
  const adopted = adoptedOf(kind, name)
  if (adopted)
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
      (sheet) => sheet !== adopted,
    )
}

/**
 * One more user of the sheet of this kind and name, until `signal`
 * aborts: the count omino and bridge share. `whileUsed` (omino's
 * `withRules`) marks an adopted sheet that leaves the document when its
 * last user goes; a sheet nobody marked stays in the document. A `<style>`
 * the server wrote is counted too, so a whole page keeps it while it has a
 * user (see `inUse`), but it never leaves with its last one: markup the
 * server rendered may use it, uncounted. False when the document has no
 * sheet of that name.
 *
 *   useSheet(PAGE_SHEET, 'omino-rules-1a2b', { signal, whileUsed: true })
 */
export function useSheet(
  kind: SheetKind,
  name: string,
  { signal, whileUsed = false }: { signal: AbortSignal; whileUsed?: boolean },
): boolean {
  const adopted = adoptedOf(kind, name)
  const counted: Counted | null = adopted ?? styleOf(kind, name)
  if (!counted) return false
  if (signal.aborted) return true // a life already over uses nothing
  const use = (counted[USE] ??= { users: 0, whileUsed: false })
  use.users++
  use.whileUsed ||= whileUsed && adopted !== undefined
  signal.addEventListener('abort', () => release(counted), { once: true })
  return true
}

/** One user fewer; the last one takes a `whileUsed` sheet out — this very sheet: one of the same name with other CSS may have taken its place. */
function release(counted: Counted): void {
  const use = counted[USE]!
  use.users--
  if (use.users > 0 || !use.whileUsed) return
  document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
    (sheet) => sheet !== counted,
  )
}

/** Whether the sheet of this kind and name, adopted or the server's `<style>`, has a living user. */
export function inUse(kind: SheetKind, name: string): boolean {
  const candidates: (Counted | null | undefined)[] = [
    adoptedOf(kind, name),
    styleOf(kind, name),
  ]
  return candidates.some((sheet) => (sheet?.[USE]?.users ?? 0) > 0)
}

/** The named sheets adopted into the document, in their order (the server's `<style>` aren't among them: `namedStylesIn(document.head)`). */
export function adoptedSheets(): NamedSheet[] {
  return document.adoptedStyleSheets.flatMap((sheet: Adopted) =>
    sheet[NAMED] ? [sheet[NAMED]] : [],
  )
}

/** The named `<style>` elements under `root`, read as sheets, in their order. */
export function namedStylesIn(root: ParentNode): NamedSheet[] {
  const selector = `style[${COMPONENT_STYLE}], style[${PAGE_SHEET}]`
  return [...root.querySelectorAll(selector)].map((style) => {
    const kind = style.hasAttribute(COMPONENT_STYLE)
      ? COMPONENT_STYLE
      : PAGE_SHEET
    return {
      kind,
      name: style.getAttribute(kind)!,
      css: style.textContent ?? '',
    }
  })
}

function styleOf(kind: SheetKind, name: string): Element | null {
  return document.head.querySelector(`style[${kind}="${CSS.escape(name)}"]`)
}

function adoptedOf(kind: SheetKind, name: string): Adopted | undefined {
  return document.adoptedStyleSheets.find((sheet: Adopted) => {
    const named = sheet[NAMED]
    return named?.kind === kind && named.name === name
  })
}
