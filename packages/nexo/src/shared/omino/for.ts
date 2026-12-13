import type { Child } from './element'
import { readerOf, type ReadableLike } from './hole'

/** What `For` lists: a `Readable` of an array, a function, or a `SignalArray`. */
export type ForEach<T> =
  ReadableLike<readonly T[]> | (() => readonly T[]) | Iterable<T>

export interface ForProps<T> {
  each: ForEach<T>
  /**
   * What makes two items the same row. The item itself by default (Solid
   * `For`); `(_, i) => i` lists by position (Solid `Index`).
   */
  key?: (item: T, index: number) => unknown
  /**
   * Reordered rows slide to their new place. `move` lets CSS do it
   * (`[data-moving] { transition: translate 0.3s }`); a function gets the
   * rows' elements and the reorder to run (theater's `moves(…)`), so it
   * picks the moment: measure, `update()`, animate. If it returns a
   * promise or a View Transition (`startViewTransition(update)` calls it
   * later), the list waits for it; then, or at once, if `update` wasn't
   * called the list runs it. Rows read their new `item` and `index` from
   * the start, also while a move holds them in their old places. omino
   * imports nothing for it: the function is a plain value.
   */
  move?: boolean | ((rows: Element[], update: () => void) => unknown)
  /** Called once per row, untracked; `item` and `index` change in place. */
  children: (item: ReadableLike<T>, index: ReadableLike<number>) => Child
  if?: unknown
  slot?: string
}

/**
 * A keyed list:
 *
 *   <For each={books} key={(book) => book.id}>
 *     {(book, index) => <li>{() => book.get().title}</li>}
 *   </For>
 *
 * Each row is made once per key. In the browser a new object under the same
 * key updates that row's `item`, a reorder moves its nodes, a row that leaves
 * ends. On the server the list is read once.
 */
export class For<T> {
  constructor(readonly props: ForProps<T>) {}

  /** The server's way: every item once, as fixed values. */
  template(): Child {
    return readEach(this.props.each)().map((item, index) =>
      this.props.children(fixed(item), fixed(index)),
    )
  }
}

/**
 * How to read `each` again: an iterable through a copy, a hole as is. The
 * iterable is asked first: a Map (or Headers, URLSearchParams) has a
 * `get(key)` of its own, which would read as a hole's.
 */
export function readEach<T>(each: ForEach<T>): () => readonly T[] {
  if (isIterable(each)) return () => [...each]
  return readerOf(each)
}

/** A signal holding an array is no iterable itself, and a `SignalArray` has no `get`. */
function isIterable<T>(each: ForEach<T>): each is Iterable<T> {
  return typeof each === 'object' && each !== null && Symbol.iterator in each
}

function fixed<T>(value: T): ReadableLike<T> {
  return { get: () => value }
}
