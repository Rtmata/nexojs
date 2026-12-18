import { ending, ENTERING, settled } from '../settle/settle'
import { speedAt } from '../settle/speed'
import { announce } from './events'

/** Which way the visitor went: ahead (a link), back, or replacing where they are. */
export type Direction = 'forward' | 'back' | 'replace'

/** A return through history: back or forward. */
export type ReturnDirection = Exclude<Direction, 'replace'>

/** What `data-bridge-transition` says: snapshots or not, and the types. */
export interface TransitionSays {
  /** `true` on, `false` off, `null` when nothing says (the arriving page may). */
  snapshots: boolean | null
  types: string[]
}

/**
 * Reads `data-bridge-transition`: absent says nothing,
 * `"false"` turns snapshots off, anything else turns them on and its words
 * are the types (a bare attribute: no types).
 */
export function transitionSays(value: string | null): TransitionSays {
  if (value === null) return { snapshots: null, types: [] }
  if (value.trim() === 'false') return { snapshots: false, types: [] }
  return { snapshots: true, types: value.split(/\s+/).filter(Boolean) }
}

/**
 * The trigger's word first; if it says nothing, the arriving page's
 * `<html>` (a route declares its own entrance). Types join.
 */
export function joined(
  trigger: TransitionSays,
  arriving: TransitionSays,
): TransitionSays {
  const snapshots = trigger.snapshots ?? arriving.snapshots ?? false
  const types = [...new Set([...trigger.types, ...arriving.types])]
  return { snapshots, types: snapshots ? types : [] }
}

/** What `bridge:transition` carries: a plain value, so bridge imports nobody. */
export interface ChangeDetail {
  /** The View Transition, with snapshots; `null` when the change is live. */
  transition: ViewTransition | null
  types: string[]
  direction: Direction
  from: URL
  to: URL
}

const DIRECTION = 'data-bridge-direction'
const TYPES = 'data-bridge-types'

/** The change under way: its marks on `<html>` belong to the latest one. */
let latest: object | null = null

/**
 * One change of view (the view manager): the current view leaves, the
 * next enters, and while it happens `<html>` says which way and which
 * types — for CSS, in every browser. Live by default (omino's marks on
 * the new elements); snapshots when asked (a View Transition, its
 * types where the browser has them).
 */
export class ViewChange {
  readonly #trigger: Element
  readonly #says: TransitionSays
  readonly #detail: Omit<ChangeDetail, 'transition' | 'types'>

  readonly #token = {}

  constructor(
    trigger: Element,
    says: TransitionSays,
    detail: Omit<ChangeDetail, 'transition' | 'types'>,
  ) {
    this.#trigger = trigger
    this.#says = says
    this.#detail = detail
  }

  get snapshots(): boolean {
    return this.#says.snapshots === true && 'startViewTransition' in document
  }

  /**
   * Before the leave: `<html>` says which way, so CSS can choose the exit
   * (`html[data-bridge-direction=back] [data-exiting]`), and a live change
   * is announced — the trigger may leave with the old content. Snapshots
   * are announced once their View Transition exists.
   */
  begin(): void {
    this.#mark()
    if (!this.snapshots) this.#announce(null)
  }

  /** The swap, shown the way this change says; the new elements as soon as they are in. */
  async run(swap: () => Element[] | null): Promise<Element[] | null> {
    if (this.snapshots) return this.#withSnapshots(swap)
    const elements = this.#swapped(swap)
    void this.#enter(elements ?? [])
    return elements
  }

  /** A live swap; one that throws leaves no marks behind, nothing will enter to clear them. */
  #swapped(swap: () => Element[] | null): Element[] | null {
    try {
      const elements = swap()
      this.#mark() // a whole-page swap copies the new <html>'s attributes over
      return elements
    } catch (error) {
      this.abandon()
      throw error
    }
  }

  async #withSnapshots(
    swap: () => Element[] | null,
  ): Promise<Element[] | null> {
    let elements: Element[] | null = null
    const transition = this.#start(() => {
      elements = swap()
      this.#mark() // a whole-page swap copies the new <html>'s attributes over
    })
    this.#announce(transition)
    this.#follow(transition)
    await transition.updateCallbackDone
    return elements
  }

  /** At the page's speed once it runs; its marks cleared when it ends. */
  #follow(transition: ViewTransition): void {
    transition.ready.then(atPageSpeed, () => {})
    const abandon = () => this.abandon()
    transition.finished.then(abandon, abandon)
  }

  /** With its types where the browser takes them (else `<html>` carries them anyway). */
  #start(update: () => void): ViewTransition {
    const typed =
      typeof ViewTransition !== 'undefined' &&
      'types' in ViewTransition.prototype
    if (!typed) return document.startViewTransition(update)
    const types = [this.#detail.direction, ...this.#says.types] // the direction is a type too
    return document.startViewTransition({ update, types })
  }

  /** The new elements are marked until their entry animations end. */
  async #enter(elements: Element[]): Promise<void> {
    for (const el of elements) el.setAttribute(ENTERING, '')
    const animations = elements.flatMap((el) =>
      el.getAnimations({ subtree: true }),
    )
    await settled(ending(animations))
    for (const el of elements) el.removeAttribute(ENTERING)
    this.abandon()
  }

  #announce(transition: ViewTransition | null): void {
    const detail = { ...this.#detail, transition, types: this.#says.types }
    announce(this.#trigger, 'bridge:transition', detail)
  }

  #mark(): void {
    latest = this.#token
    const root = document.documentElement
    root.setAttribute(DIRECTION, this.#detail.direction)
    root.setAttribute(TYPES, this.#says.types.join(' '))
  }

  /**
   * Its marks go: it ended, or it won't happen (cancelled during its
   * leave). Only the latest change clears them: a newer one may be under way.
   */
  abandon(): void {
    if (latest !== this.#token) return
    document.documentElement.removeAttribute(DIRECTION)
    document.documentElement.removeAttribute(TYPES)
    latest = null
  }
}

/**
 * Snapshots run at the page's speed: bridge reads the CSS property
 * as theater does (`settle/speed`) — it imports no theater — and sets
 * each View Transition animation's rate once they exist.
 */
function atPageSpeed(): void {
  const speed = speedAt(document.documentElement, 'bridge')
  if (speed === 1) return
  for (const animation of document.getAnimations()) {
    const pseudo = (animation.effect as KeyframeEffect | null)?.pseudoElement
    if (pseudo?.startsWith('::view-transition')) animation.playbackRate = speed
  }
}
