/** What an element animation moves: one element, or a list of them. */
export type Targets = Element | Iterable<Element>

/**
 * The elements to animate, as an array. A selector string is refused:
 * "search from which root?" would be a hidden rule.
 */
export function listOf(targets: Targets): Element[] {
  if (typeof Element === 'undefined') {
    throw new Error(
      'theater: elements animate on the page (WAAPI), and a worker has none; in a worker, animate values (animate([0, 1], (v) => …)) and sequences of values and functions',
    )
  }
  if (targets instanceof Element) return [targets]
  if (typeof targets === 'string' || !(Symbol.iterator in Object(targets))) {
    throw new TypeError(
      'theater: animate takes an element, a list of elements, or numbers and a function (no selector strings: use querySelectorAll)',
    )
  }
  const list = [...targets]
  list.forEach(checkElement)
  return list
}

/** Each item a list gives must be an element: said here, with where it is, before anything starts. */
function checkElement(item: unknown, index: number): void {
  if (item instanceof Element) return
  const what = item === null ? 'null' : typeof item
  throw new TypeError(
    `theater: animate takes elements; item ${index} of the list is ${what}`,
  )
}
