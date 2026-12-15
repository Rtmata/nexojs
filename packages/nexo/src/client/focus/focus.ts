/**
 * Where the focus goes once new content is in, as every Nexo module that
 * changes the page does it, so a screen reader hears the change and Tab
 * goes on from there. Internal: bridge (after a swap) and boat (after a
 * navigation) share it; it is not a public path. Nothing here scrolls:
 * each module scrolls first, then calls this.
 */

/**
 * Unpoly's chain: the element a `#hash` names; else the focused element,
 * kept when one with the same id is in the new content (a search field
 * while its results refresh); else the new content's `autofocus`; else,
 * only when the focus was lost with the old content, the new element
 * itself. A whole page's "element itself" is the body: the document's
 * start, as after a native navigation.
 *
 *   focusArrived({ elements: [document.body], before, hash: url.hash })
 */
export function focusArrived({
  elements,
  before,
  hash,
}: {
  /** What is new; the first one takes the focus when it was lost. */
  elements: Element[]
  /** What had the focus before the change. */
  before: Element | null
  hash: string
}): void {
  if (give(elementOfHash(hash)) || keptFocus(before)) return
  if (focusAutofocus(elements)) return
  if (lost(before)) give(elements[0])
}

/** The element a `#hash` names, percent-decoded when it can be (`#100%` can't: then as written). */
export function elementOfHash(hash: string): Element | null {
  const id = hash.slice(1)
  if (!id) return null
  try {
    return document.getElementById(decodeURIComponent(id))
  } catch {
    return document.getElementById(id)
  }
}

/** The element that had the focus is still here, or one with its id took its place. */
export function keptFocus(before: Element | null): boolean {
  if (!before || before === document.body) return false
  if (before.isConnected) return true
  return before.id ? give(document.getElementById(before.id)) : false
}

/** The new content's `autofocus` takes the focus. */
export function focusAutofocus(elements: Element[]): boolean {
  const found = elements
    .map((e) => (e.matches('[autofocus]') ? e : e.querySelector('[autofocus]')))
    .find((e) => e !== null)
  return give(found ?? null)
}

/** The focus went with the old content: nothing has it now, or the body does. */
function lost(before: Element | null): boolean {
  return !before || !before.isConnected || before === document.body
}

/** Focus without scrolling; an element that can't take it is made able to, until it lets go. */
export function give(element: Element | null | undefined): boolean {
  if (!(element instanceof HTMLElement)) return false
  if (!element.hasAttribute('tabindex') && !focusable(element)) lend(element)
  element.focus({ preventScroll: true })
  return document.activeElement === element
}

/** A `tabindex` for now, gone with the focus. */
function lend(element: HTMLElement): void {
  element.setAttribute('tabindex', '-1')
  const giveBack = () => element.removeAttribute('tabindex')
  element.addEventListener('blur', giveBack, { once: true })
}

/**
 * What takes focus without a tabindex: tabbable's candidates, as panel's
 * library lists them (`panel/library/focusable.ts`; modules don't import
 * each other, so each keeps the same list).
 */
const FOCUSABLE = [
  'input:not([type=hidden])',
  'select',
  'textarea',
  'a[href]',
  'area[href]',
  'button',
  '[tabindex]',
  'audio[controls]',
  'video[controls]',
  '[contenteditable=""]',
  '[contenteditable="true" i]',
  '[contenteditable="plaintext-only" i]',
  'details > summary:first-of-type',
  'details:not(:has(> summary))',
].join(', ')

function focusable(element: HTMLElement): boolean {
  return element.matches(FOCUSABLE)
}
