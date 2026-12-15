import { INTERACTIVE } from './focusable'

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
  if (giveFocus(elementOfHash(hash)) || keepFocus(before)) return
  if (focusAutofocus(elements)) return
  if (lost(before)) giveFocus(elements[0])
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

/**
 * The element that had the focus is still here, or focuses the new element
 * with its id, which took its place. True when the focus is kept.
 */
export function keepFocus(before: Element | null): boolean {
  if (!before || before === document.body) return false
  if (before.isConnected) return true
  return before.id ? giveFocus(document.getElementById(before.id)) : false
}

/** The new content's `autofocus` takes the focus. */
export function focusAutofocus(elements: Element[]): boolean {
  const found = elements
    .map((e) => (e.matches('[autofocus]') ? e : e.querySelector('[autofocus]')))
    .find((e) => e !== null)
  return giveFocus(found ?? null)
}

/** The focus went with the old content: nothing has it now, or the body does. */
function lost(before: Element | null): boolean {
  return !before || !before.isConnected || before === document.body
}

/**
 * Focuses the element without scrolling; one that can't take the focus is
 * lent a `tabindex` until it lets go. True when it has the focus.
 */
export function giveFocus(element: Element | null | undefined): boolean {
  if (!(element instanceof HTMLElement)) return false
  if (element.hasAttribute('tabindex') || element.matches(INTERACTIVE)) {
    element.focus({ preventScroll: true })
    return document.activeElement === element
  }

  // A `tabindex` for now, gone with the focus; taken back at once when the
  // focus didn't come in (hidden, inert), as no blur will ever come.
  element.setAttribute('tabindex', '-1')
  const giveBack = () => element.removeAttribute('tabindex')
  element.addEventListener('blur', giveBack, { once: true })
  element.focus({ preventScroll: true })
  if (document.activeElement === element) return true
  element.removeEventListener('blur', giveBack)
  giveBack()
  return false
}
