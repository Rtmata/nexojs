import { ending, FIXED_WAIT_MS, settled, UndoableLeave } from '../settle/settle'
import { SEGMENT_ATTRIBUTE } from '../../shared/markup/vocabulary'
import { segmentIn } from './attributes'
import { announce } from './events'
import { lives, PERSIST } from './lives'
import type { Options } from './options'

/** One segment of this page and what the response brought for it. */
export interface Swap {
  name: string
  incoming: Element
  mode: Options['swap']
}

/** A swap with the element it goes into, found as the page is when it is applied. */
interface Placed extends Swap {
  current: Element
}

/**
 * Pairs the segments of the current page with the ones a response
 * brought. Targets must be on both sides; twins (`data-bridge-twin`) come
 * along only when the response has them.
 */
export function pairAll(
  targets: string[],
  page: Document,
  mode: Options['swap'],
): Swap[] {
  const wanted = targets.map((name) => pair(name, page, mode))
  const twins = twinNames().filter((name) => !targets.includes(name))
  const extra = twins
    .map((name) => tryPair(name, page))
    .filter((swap): swap is Swap => swap !== null)
  return [...wanted, ...extra]
}

/** Segments of this page marked as twins: they refresh whenever a response carries them. */
export function twinNames(): string[] {
  const twins = document.querySelectorAll(
    `[${SEGMENT_ATTRIBUTE}][data-bridge-twin]`,
  )
  return [...new Set([...twins].map((t) => t.getAttribute(SEGMENT_ATTRIBUTE)!))]
}

function pair(name: string, page: Document, mode: Options['swap']): Swap {
  const current = segmentIn(document, name)
  const incoming = segmentIn(page, name)
  if (!current || !incoming)
    throw missing(name, current ? 'in the response' : 'in this page')
  return { name, incoming, mode }
}

function tryPair(name: string, page: Document): Swap | null {
  const current = segmentIn(document, name)
  const incoming = segmentIn(page, name)
  return current && incoming ? { name, incoming, mode: 'replace' } : null
}

function missing(name: string, where: string): Error {
  return new Error(`bridge: no segment "${name}" ${where}`)
}

/**
 * Puts the new content in, each swap into the segment as the page has it
 * now (another swap may have replaced it since the response was read).
 * A segment inside another one being swapped comes with it: its new
 * content is already inside the outer one's, so only the outermost go in.
 */
export function applySwaps(swaps: Swap[]): Element[] {
  return outermost(placed(swaps)).map(put)
}

/** One whose segment left the page meanwhile has nowhere to go. */
function placed(swaps: Swap[]): Placed[] {
  return swaps.flatMap((swap) => {
    const current = segmentIn(document, swap.name)
    return current ? [{ ...swap, current }] : []
  })
}

function outermost(swaps: Placed[]): Placed[] {
  const inside = (swap: Placed) =>
    swaps.some(
      (other) =>
        other.current !== swap.current && other.current.contains(swap.current),
    )
  return swaps.filter((swap) => !inside(swap))
}

/** The whole element, or just its children after/before the old ones. */
function put({ current, incoming, mode }: Placed): Element {
  if (mode === 'replace') return replace(current, incoming)
  const children = [...incoming.childNodes]
  if (mode === 'append') current.append(...children)
  else current.prepend(...children)
  return current
}

/** The new segment in beside the old one, the persisted elements carried over, then the old one's life ends and it goes. */
function replace(current: Element, incoming: Element): Element {
  const carry = new PersistedCarry(current, incoming)
  current.before(incoming)
  carry.move()
  lives.end(current)
  current.remove()
  carry.leaveCopies()
  return incoming
}

/**
 * An error response goes into `name`: its own segment of that name when
 * the response has one, else the response's `<main>` (or body) inside a
 * fresh copy of the current element, so the segment keeps its name.
 */
export function errorSwap(name: string, page: Document): Swap {
  const current = segmentIn(document, name)
  if (!current) throw missing(name, 'in this page')
  const incoming = segmentIn(page, name) ?? wrapped(current, mainOf(page))
  return { name, incoming, mode: 'replace' }
}

function mainOf(page: Document): Element {
  return page.querySelector('main') ?? page.body
}

/** The segment's identity (its attributes), not its loading state: the flight clears that on the element it marked. The content is copied, the response keeps its own: several targets may take it, and a landing may still need the page whole. */
function wrapped(current: Element, content: Element): Element {
  const copy = current.cloneNode(false) as Element
  copy.removeAttribute('aria-busy')
  copy.append(...content.cloneNode(true).childNodes)
  return copy
}

/** What a swap takes out of the page: replaced segments; appending and prepending take nothing. */
export function leavingOf(swaps: Swap[]): Element[] {
  return outermost(placed(swaps))
    .filter((swap) => swap.mode === 'replace')
    .map((swap) => swap.current)
}

/** Who holds an element's live leave, and what marking it changed. */
interface Held {
  owner: Leave
  marks: UndoableLeave
}

/**
 * The live leave each element is in (module state, as `latest` in
 * change.ts): a newer navigation on the same target takes it over, and
 * only its holder may bring the element back. One taken over keeps the
 * first marks, what was there before either leave.
 */
const held = new WeakMap<Element, Held>()

/**
 * One navigation's leave: `bridge:leave` on each element about
 * to go, and what its listeners hand `detail.waitUntil(promise)` — their
 * exits — is awaited. When the change is live each also gets
 * omino's leaving marks (`data-exiting`, inert, focus out) and its CSS
 * animations are awaited (at most omino's fallback wait), endless ones not. With
 * snapshots the View Transition shows the leave.
 */
export class Leave {
  private elements: Element[] = []

  async run(elements: Element[], live: boolean): Promise<void> {
    const waits: Promise<unknown>[] = []
    const waitUntil = (promise: Promise<unknown>) =>
      void waits.push(promise.catch(reportError))
    for (const element of elements)
      announce(element, 'bridge:leave', { waitUntil })
    if (live) waits.push(this.exits(elements))
    const atMost = new Promise((done) => setTimeout(done, FIXED_WAIT_MS)) // exits that never finish
    await Promise.race([Promise.all(waits), atMost])
  }

  /** The leave didn't happen (cancelled meanwhile): what it still holds comes back; what a newer leave took over stays with it. */
  stay(): void {
    for (const element of this.elements) {
      const holding = held.get(element)
      if (holding?.owner !== this) continue
      held.delete(element)
      holding.marks.undo()
    }
  }

  /** omino's leaving marks on each, and their CSS animations to the end. */
  private exits(elements: Element[]): Promise<void> {
    this.elements = elements
    for (const element of elements) this.hold(element)
    const animations = ending(elements.flatMap(animationsOf))
    return settled(animations) ?? Promise.resolve()
  }

  private hold(element: Element): void {
    const marks = held.get(element)?.marks ?? new UndoableLeave(element)
    if (!held.has(element)) marks.mark()
    held.set(element, { owner: this, marks })
  }
}

function animationsOf(element: Element): Animation[] {
  return element.getAnimations({ subtree: true })
}

/**
 * `data-bridge-persist`: the element itself takes the place of its copy in
 * what comes in, and the copy its place in what goes — a page kept as it
 * was left has it again when it comes back. In three steps around the
 * swap: made while what comes in is still out of the document (each copy
 * gives way to a marker: out of the document, a copy's iframe loads
 * nothing); `move` once both are in, with `moveBefore`, which keeps the
 * element's state (an iframe doesn't reload, an animation doesn't
 * restart, the focus stays) — where the browser has none, it is taken out
 * and put back, which resets that state; `leaveCopies` once what goes is
 * out of the document.
 */
export class PersistedCarry {
  private readonly moves: {
    persisted: Element
    copy: Element
    into: Comment
    from: Comment
  }[] = []

  constructor(current: Element, incoming: Element) {
    for (const persisted of current.querySelectorAll(`[${PERSIST}][id]`)) {
      const selector = `[id="${CSS.escape(persisted.id)}"]`
      const copy = incoming.querySelector(selector)
      if (!copy?.hasAttribute(PERSIST)) continue
      const into = new Comment()
      copy.replaceWith(into)
      const from = new Comment()
      persisted.before(from)
      this.moves.push({ persisted, copy, into, from })
    }
  }

  /** Both in the document: each element moved to its copy's place. */
  move(): void {
    for (const { persisted, into } of this.moves) {
      moveTo(into, persisted)
      into.remove()
    }
  }

  /** What went is out of the document: each copy where its element was. */
  leaveCopies(): void {
    for (const { copy, from } of this.moves) from.replaceWith(copy)
  }
}

/** `node` moved to just before `spot`, keeping its state where the browser can (`moveBefore`, both connected). */
function moveTo(spot: Node, node: Element): void {
  const parent = spot.parentNode!
  if ('moveBefore' in parent && parent.isConnected && node.isConnected)
    (parent as ParentNode & MovingParent).moveBefore(node, spot)
  else parent.insertBefore(node, spot)
}

/** `moveBefore`, which the DOM types don't list yet. */
interface MovingParent {
  moveBefore(node: Node, child: Node | null): void
}
