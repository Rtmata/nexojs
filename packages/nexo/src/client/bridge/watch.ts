import { ATTRIBUTE_PREFIX } from '../../shared/bridge/vocabulary'
import { lives } from './lives'

/** How far ahead of the viewport "visible" starts: half a screen, so content is there before the user is. */
const MARGIN = '0px 0px 50% 0px'

/**
 * Elements that act when they come into view (`data-bridge-load="viewport"`,
 * `data-bridge-prefetch="viewport"`), or at once (`"eager"`). Each element
 * is taken once; new content is scanned as it arrives. A released element
 * counts again, but only after it has left the view: a failure never
 * retries in a loop while the element just sits there. The attribute is
 * inherited like any other, except from a candidate: what one carries is
 * its own, never its content's — a self-loading segment's `eager` fills
 * the segment, not every link that arrives inside it. An element is
 * watched while the segment it is in lives: the observer holds what it
 * watches, so a segment or a page that leaves takes its elements out of
 * it, and a kept page that comes back is scanned again.
 */
export class Watch {
  readonly #selector: string
  readonly #role: string
  readonly #act: (element: Element) => void

  readonly #taken = new WeakSet<Element>()
  /** Released elements still in view: they wait to leave it first. */
  readonly #resting = new WeakSet<Element>()
  /** What the observer watches now: a scan of content that is already watched adds nothing. */
  readonly #watching = new WeakSet<Element>()
  readonly #observer = new IntersectionObserver(
    (entries) => this.#seen(entries),
    { rootMargin: MARGIN },
  )

  constructor(
    selector: string,
    role: string,
    act: (element: Element) => void,
    signal: AbortSignal,
  ) {
    this.#selector = selector
    this.#role = role
    this.#act = act
    signal.addEventListener('abort', () => this.#observer.disconnect(), {
      once: true,
    })
  }

  scan(root: ParentNode): void {
    for (const element of candidates(root, this.#selector)) {
      if (this.#taken.has(element)) continue
      const when = this.#whenOf(element)
      if (when === 'eager') this.#take(element)
      else if (when === 'viewport') this.#observe(element)
    }
  }

  /** The element's own value, else the closest ancestor's — unless that ancestor is a candidate itself: its value is spent on it. */
  #whenOf(element: Element): string | null {
    const name = `${ATTRIBUTE_PREFIX}${this.#role}`
    const carrier = element.closest(`[${name}]`)
    if (!carrier) return null
    if (carrier !== element && carrier.matches(this.#selector)) return null
    return carrier.getAttribute(name)
  }

  /** Counted as taken already: it will not act. */
  skip(element: Element): void {
    this.#taken.add(element)
  }

  /** Taken once more, when it comes into view again. */
  release(element: Element): void {
    this.#taken.delete(element)
    this.#resting.add(element)
    this.#observe(element)
  }

  /** Watched until it is taken or its segment's life ends. */
  #observe(element: Element): void {
    if (this.#watching.has(element)) return
    const life = lives.around(element)
    if (life.aborted) return
    this.#watching.add(element)
    this.#observer.observe(element)
    const leave = () => this.#unobserve(element)
    life.addEventListener('abort', leave, { once: true })
  }

  #unobserve(element: Element): void {
    this.#watching.delete(element)
    this.#observer.unobserve(element)
  }

  #seen(entries: IntersectionObserverEntry[]): void {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) this.#resting.delete(target)
      else if (!this.#resting.has(target)) this.#take(target)
    }
  }

  #take(element: Element): void {
    this.#unobserve(element)
    if (this.#taken.has(element)) return
    this.#taken.add(element)
    this.#act(element)
  }
}

/** The root itself when it matches, plus everything matching inside it. */
export function candidates(root: ParentNode, selector: string): Element[] {
  const inside = [...root.querySelectorAll(selector)]
  const self = root instanceof Element && root.matches(selector) ? [root] : []
  return [...self, ...inside]
}
