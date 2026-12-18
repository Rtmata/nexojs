import type { NamedSheet } from '../sheets/named-sheets'
import { parsed } from './origin'
import { bringSheets, dropUnlisted, sheetsIn } from './sheets'

/**
 * The head of a new page merged into the current one, in two steps so the
 * new page never shows unstyled: its new stylesheets go in first and are
 * waited for, then the rest. Elements written the same stay (the stylesheet
 * already loaded, the bridge script), whatever nonce each answer gave
 * them; scripts are never added, so nothing runs — client code lives in
 * modules that listen for `bridge:swapped`. The CSS omino names comes in
 * as sheets, not elements (see `bringSheets`), and so does an app's own
 * `<style>`, known by its CSS (see `sheetsIn`); a policy
 * `<meta>` is never merged: the browser keeps enforcing the first page's,
 * and one added would only narrow it. What goes in and out is decided once, up
 * front, so placing a stylesheet early never changes what the merge sees
 * afterwards. A relative `href` or `src` in the new head is the new page's
 * (`url`, or its `<base>`): one this page would read elsewhere is written
 * whole before anything moves, so a stylesheet never loads from the page
 * being left, and two heads are compared by where their elements point,
 * however each wrote it.
 */
export class HeadMerge {
  readonly #incoming: Document

  readonly #incomingMarkup: Set<string>
  readonly #currentMarkup: Set<string>
  readonly #stale: Element[]
  readonly #fresh: Element[]
  /** The sheets the new head lists, named or the app's own: they come in adopted. */
  readonly sheets: NamedSheet[]

  constructor(incoming: Document, url: URL) {
    this.#incoming = incoming
    resolveUrls(incoming.head, baseOf(incoming, url), url)
    this.#incomingMarkup = new Set([...incoming.head.children].map(markupOf))
    this.#currentMarkup = new Set([...document.head.children].map(markupOf))
    this.#stale = replaceable(document.head).filter((e) => this.#missing(e))
    this.#fresh = replaceable(incoming.head).filter((e) => this.#missing(e))
    this.sheets = sheetsIn(incoming.head)
  }

  /**
   * Assets marked `data-bridge-track` must be the same on both pages; when
   * a deploy changed one, the new page is loaded the browser's way so the
   * old code never runs against new markup. Scripts count here, though
   * the merge never places them.
   */
  trackedChanged(): boolean {
    const heads = [document.head, this.#incoming.head]
    return heads
      .flatMap((head) => [...head.querySelectorAll(`[${TRACK}]`)])
      .some((element) => this.#missing(element))
  }

  /**
   * The new stylesheets, placed and waited for before the body changes.
   * A sheet that takes too long is not worth a frozen page: the wait gives
   * up after a while. A page cancelled meanwhile (`signal`) takes its
   * sheets out again: they were never this page's.
   */
  async loadStyles(signal: AbortSignal): Promise<void> {
    const sheets = this.#fresh.filter(isStylesheet)
    const undo = () => sheets.forEach((sheet) => sheet.remove())
    signal.addEventListener('abort', undo, { once: true })
    await Promise.all(sheets.map((sheet) => this.#load(sheet)))
  }

  /** The title, the stale elements out, the new ones in (minus what `loadStyles` placed), and the new page's sheets. */
  apply(): void {
    document.title = this.#incoming.title
    for (const element of this.#stale) element.remove()
    for (const element of this.#fresh.filter(notPlaced)) this.#place(element)
    dropUnlisted(this.sheets)
    bringSheets(this.sheets)
  }

  #load(sheet: Element): Promise<void> {
    return new Promise((resolve) => {
      sheet.addEventListener('load', () => resolve(), { once: true })
      sheet.addEventListener('error', () => resolve(), { once: true })
      setTimeout(resolve, STYLE_WAIT_MS)
      this.#place(sheet)
    })
  }

  #place(element: Element): void {
    document.head.append(document.adoptNode(element))
  }

  /** Not written the same in the other head: an element of this document is missing from the incoming one, and the reverse. */
  #missing(element: Element): boolean {
    const other =
      element.ownerDocument === document
        ? this.#incomingMarkup
        : this.#currentMarkup
    return !other.has(markupOf(element))
  }
}

/** How long, in ms, a new stylesheet is waited for: one that takes longer is not worth a frozen page. */
const STYLE_WAIT_MS = 3000

/** Where the new page's relative URLs start: its `<base href>`, else the URL it came from. */
function baseOf(incoming: Document, url: URL): URL {
  const base = incoming.querySelector('base[href]')?.getAttribute('href')
  return base ? new URL(base, url) : url
}

/** Each `href` and `src` under `head` that this page would read elsewhere than `base` says written whole — the `<base>`'s own against `url`, the page's address, as the browser reads it; one already pointing the same (`/pages/2`, a full URL) stays as written, and so does one that can't be parsed. */
function resolveUrls(head: HTMLHeadElement, base: URL, url: URL): void {
  for (const element of head.querySelectorAll('[href], [src]')) {
    const against = element.localName === 'base' ? url : base
    for (const name of URL_ATTRIBUTES) {
      const value = element.getAttribute(name)
      if (value === null) continue
      const meant = parsed(value, against.href)
      const here = parsed(value, document.baseURI)
      if (meant && meant.href !== here?.href)
        element.setAttribute(name, meant.href)
    }
  }
}

const URL_ATTRIBUTES = ['href', 'src']

export const TRACK = 'data-bridge-track'

/**
 * How an element is written, but for what changes between answers that
 * name the same thing: `nonce`, minted per answer, and `integrity`, which
 * a build writes and a page rendered live doesn't (a built file's name
 * already changes with its bytes); and an `href` or `src` written whole,
 * as this page reads it (one of the new head's that this page would read
 * elsewhere is written whole already).
 */
function markupOf(element: Element): string {
  const answered = ANSWER_ATTRIBUTES.some((name) => element.hasAttribute(name))
  const pointing = URL_ATTRIBUTES.some((name) => element.hasAttribute(name))
  if (!answered && !pointing) return element.outerHTML
  const copy = element.cloneNode(true) as Element
  for (const name of ANSWER_ATTRIBUTES) copy.removeAttribute(name)
  for (const name of URL_ATTRIBUTES) {
    const value = element.getAttribute(name)
    if (value === null) continue
    const url = parsed(value, document.baseURI)
    if (url) copy.setAttribute(name, url.href)
  }
  return copy.outerHTML
}

const ANSWER_ATTRIBUTES = ['nonce', 'integrity']

/** Everything in a head but its title, scripts, its `<style>` (they come as sheets, see `sheetsIn`) and a policy `<meta>`. */
function replaceable(head: HTMLHeadElement): Element[] {
  return [...head.children].filter(
    (element) =>
      !['SCRIPT', 'TITLE', 'STYLE'].includes(element.tagName) &&
      !isPolicy(element),
  )
}

function isPolicy(element: Element): boolean {
  return (
    element.tagName === 'META' &&
    element.getAttribute('http-equiv')?.toLowerCase() ===
      'content-security-policy'
  )
}

function isStylesheet(element: Element): boolean {
  return element.matches('link[rel="stylesheet"]')
}

/** Still in the incoming document: adopting an element makes it this document's. */
function notPlaced(element: Element): boolean {
  return element.ownerDocument !== document
}
