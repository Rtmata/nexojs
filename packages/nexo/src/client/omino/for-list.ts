import type { Child } from '../../shared/omino/element'
import type { ForProps } from '../../shared/omino/for'
import { InsertedPhase, type Life } from './life'
import type { ReactiveValue, Reactivity } from './reactivity'
import type { Motions } from './motions'
import {
  markers,
  rangeFragment,
  rangeOf,
  removeRange,
  type BuildInto,
} from './region'
import { cssMove, elementsIn } from './row-moves'

/** One row: made once per key, its nodes between `first` and `last`. */
interface Row<T> {
  key: unknown
  item: ReactiveValue<T>
  index: ReactiveValue<number>
  life: Life
  first: Node
  last: Node
  /** A new row's nodes, until they're placed. */
  fresh?: DocumentFragment
}

/**
 * A keyed region: rows by key, each with its own life and its own
 * `item` and `index` signals. A new object under a key sets that row's
 * `item`; a reorder moves nodes (fewest moves: the rows already in order
 * stay); a leaving row ends. ONE path: a diff of keys, no events.
 */
export class ForList<T> {
  readonly #props: ForProps<T>
  readonly #owner: Life
  readonly #build: BuildInto
  readonly #reactivity: Reactivity
  readonly #motions: Motions
  /** The phase of the tree being built: the first rows' refs wait on it. */
  #firstPhase?: InsertedPhase

  readonly #start = document.createComment('')
  readonly #end = document.createComment('')
  #rows = new Map<unknown, Row<T>>()
  #order: Row<T>[] = []
  /** The reorder a move function still holds (it returned a promise). */
  #waiting?: () => void

  constructor(
    props: ForProps<T>,
    owner: Life,
    build: BuildInto,
    reactivity: Reactivity,
    motions: Motions,
    firstPhase?: InsertedPhase,
  ) {
    this.#props = props
    this.#owner = owner
    this.#build = build
    this.#reactivity = reactivity
    this.#motions = motions
    this.#firstPhase = firstPhase
  }

  nodes(): Node[] {
    return markers(this.#start, this.#end)
  }

  update(items: readonly T[]): void {
    this.#waiting?.() // a reorder a move still holds goes first: the rows below start from the DOM as it is
    const treePhase = this.#firstPhase // the first pass: mount releases the tree's phase, and new rows get no welcome
    this.#firstPhase = undefined
    const phase = treePhase ?? new InsertedPhase()

    // The rows: the ones kept, with their new item and index, and the new ones built.
    const next = this.#reactivity.batch(() => this.#rowsFor(items, phase))
    const fresh = next.filter((row) => row.fresh)

    // The reorder, run once: the DOM in `next`'s order, and the list's with it, unless the list ended while a move held it.
    const reorder = once(() => {
      if (this.#owner.signal.aborted) return
      this.#leave(next)
      this.#place(next)
      this.#order = next
    })

    // Once the move lets go: the reorder (if it didn't run it), then the new rows' welcome (their refs, then their entry), never between the move's measures, where a ref that scrolls or focuses would read as the others moving.
    const settle = once(() => {
      reorder()
      if (treePhase || this.#owner.signal.aborted) return
      phase.release()
      for (const row of fresh)
        this.#motions.enter(rangeOf(row), row.life.signal)
    })
    this.#waiting = settle

    // The kept rows slide; a move that throws still leaves the list in order and its new rows welcomed.
    const move = this.#props.move
    let moving: unknown
    if (move && this.#order.length > 0) {
      try {
        moving = this.#moveRows(move, next, reorder)
      } catch (error) {
        settle()
        throw error
      }
    }
    afterMove(moving, settle)
  }

  /** The kept rows slide, by CSS (`move`) or by the given function. Leaving rows are not handed over: holding them still for a slide would cancel their exit. */
  #moveRows(
    move: NonNullable<ForProps<T>['move']>,
    next: Row<T>[],
    reorder: () => void,
  ): unknown {
    const remaining = new Set(next)
    const kept = this.#order.filter((row) => remaining.has(row))
    const rows = kept.flatMap((row) => elementsIn(rangeOf(row)))
    if (typeof move === 'function') return move(rows, reorder)
    cssMove(rows, reorder)
  }

  /**
   * Every item's row: the one it had, or a new one. The new ones are built
   * first; the kept ones get their item and index only once all were, so a
   * template that throws leaves them as the DOM still shows them.
   */
  #rowsFor(items: readonly T[], phase: InsertedPhase): Row<T>[] {
    const seen = new Set<unknown>()
    const keys = items.map((item, index) => this.#keyOf(item, index, seen)) // all checked first: a duplicate builds nothing
    const built = new Set<Row<T>>()
    let rows: Row<T>[]
    try {
      rows = items.map((item, i) => {
        const kept = this.#rows.get(keys[i])
        if (kept) return kept
        const made = this.#row(keys[i], item, i, phase)
        built.add(made)
        return made
      })
    } catch (error) {
      for (const row of built) row.life.end() // a template that threw: what was built for this pass ends with it
      throw error
    }
    rows.forEach((row, i) => {
      if (built.has(row)) return
      row.item.set(items[i]!)
      row.index.set(i)
    })
    return rows
  }

  #keyOf(item: T, index: number, seen: Set<unknown>): unknown {
    const key = this.#props.key ? this.#props.key(item, index) : item
    if (seen.has(key))
      throw new Error(
        `omino: <For> has two items with the key ${String(key)}. Keys tell rows apart: give each item its own`,
      )
    seen.add(key)
    return key
  }

  #row(key: unknown, item: T, index: number, phase: InsertedPhase): Row<T> {
    const { signal } = this.#reactivity
    const life = this.#owner.child()
    const row = { key, item: signal(item), index: signal(index), life }
    let fresh: DocumentFragment
    try {
      fresh = this.#content(row.item, row.index, life, phase)
    } catch (error) {
      life.end() // a template that threw: what this row began ends with it
      throw error
    }
    return { ...row, first: fresh.firstChild!, last: fresh.lastChild!, fresh }
  }

  /** Called once, untracked; an empty row still has a place. */
  #content(
    item: ReactiveValue<T>,
    index: ReactiveValue<number>,
    life: Life,
    phase: InsertedPhase,
  ) {
    const tree = this.#reactivity.untrack(() =>
      this.#props.children(view(item), view(index)),
    )
    return rangeFragment(this.#build(tree, life, phase))
  }

  /** Rows whose key is gone play their exit, then end and leave. */
  #leave(next: Row<T>[]): void {
    const kept = new Set(next.map((row) => row.key))
    for (const row of this.#order) if (!kept.has(row.key)) this.#goes(row)
    this.#rows = new Map(next.map((row) => [row.key, row]))
  }

  #goes(row: Row<T>): void {
    const done = () => removeRange(row)
    const leaving = this.#motions.leave(rangeOf(row), row.life.signal)
    if (leaving) leaving.then(done, reportError)
    else done()
  }

  /** From the end: each row goes before the next one, unless it keeps its place. */
  #place(next: Row<T>[]): void {
    const inPlace = rowsInPlace(this.#order, next)
    let before: Node = this.#end
    for (let i = next.length - 1; i >= 0; i--) {
      const row = next[i]!
      if (!inPlace.has(row)) insert(row, before)
      before = row.first
    }
  }
}

/** The rows that keep their place: the longest run already in the old order. */
function rowsInPlace<T>(old: Row<T>[], next: Row<T>[]): Set<Row<T>> {
  const at = new Map(old.map((row, i) => [row, i]))
  const kept = next.filter((row) => at.has(row))
  const run = longestIncreasing(kept.map((row) => at.get(row)!))
  return new Set(run.map((i) => kept[i]!))
}

/** Indexes of a longest strictly increasing subsequence (patience sorting). */
function longestIncreasing(values: number[]): number[] {
  const tails: number[] = []
  const previous: number[] = []
  values.forEach((value, i) => {
    const at = firstNotBelow(tails, values, value)
    previous[i] = at > 0 ? tails[at - 1]! : -1
    tails[at] = i
  })
  return walkBack(tails, previous)
}

function firstNotBelow(
  tails: number[],
  values: number[],
  value: number,
): number {
  let low = 0
  let high = tails.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (values[tails[middle]!]! < value) low = middle + 1
    else high = middle
  }
  return low
}

function walkBack(tails: number[], previous: number[]): number[] {
  const run: number[] = []
  for (let i = tails.at(-1) ?? -1; i >= 0; i = previous[i]!) run.unshift(i)
  return run
}

/** A new row's nodes from its fragment; a kept one's, moved (`moveBefore` keeps their state). */
function insert<T>(row: Row<T>, before: Node): void {
  if (row.fresh) before.parentNode!.insertBefore(row.fresh, before)
  else for (const node of rangeOf(row)) moveNode(node, before)
  row.fresh = undefined
}

function moveNode(node: Node, before: Node): void {
  const parent = before.parentNode as ParentNode & Node
  if ('moveBefore' in parent && parent.isConnected)
    (parent as any).moveBefore(node, before)
  else parent.insertBefore(node, before)
}

/** The row's signal, read-only for the row's code. */
function view<T>(value: ReactiveValue<T>) {
  return { get: () => value.get(), peek: () => value.peek() }
}

/**
 * The reorder once the move let go of it: when what it returned settles
 * (it may call `update` later — `startViewTransition(update)`), else at
 * once. A move function that never calls it still leaves the
 * DOM in order.
 */
function afterMove(moving: unknown, settle: () => void): void {
  const held = heldBy(moving)
  if (!held) return settle()
  held.then(settle, (error: unknown) => {
    settle()
    reportError(error)
  })
}

/**
 * What holds the reorder: a promise, or a View Transition's
 * `updateCallbackDone` (`startViewTransition` returns no promise itself).
 * Read as plain values: omino imports nothing for it.
 */
function heldBy(moving: unknown): PromiseLike<unknown> | undefined {
  if (isThenable(moving)) return moving
  const done = (moving as { updateCallbackDone?: unknown } | null)
    ?.updateCallbackDone
  return isThenable(done) ? done : undefined
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return typeof (value as PromiseLike<unknown> | null)?.then === 'function'
}

/** Runs `fn` the first time only: the reorder happens once, whoever calls it. */
function once(fn: () => void): () => void {
  let done = false
  return () => {
    if (done) return
    done = true
    fn()
  }
}
