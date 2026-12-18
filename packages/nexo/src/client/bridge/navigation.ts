import { samePage } from '../../shared/bridge/segment-url'
import { ATTRIBUTE_PREFIX } from '../../shared/bridge/vocabulary'
import { SEGMENT_ATTRIBUTE } from '../../shared/markup/vocabulary'
import { joined, transitionSays, ViewChange, type Direction } from './change'
import { announce } from './events'
import { lives } from './lives'
import type { Again, Fallback } from './fallback'
import { elementOfHash } from '../focus/focus'
import { FocusMove } from './focus'
import type { HistoryKeeper } from './history'
import type { Flight, Inflight } from './inflight'
import type { Loaded, Loader, Wanted } from './loader'
import type { Options } from './options'
import type { Prepared, Swapper } from './swapper'

/** How a navigation ended: the content went in; bridge stopped (a cancelled event, a request a later one took over); or the page was left as it was or to the browser. */
export type Outcome = 'swapped' | 'cancelled' | 'left'

/** What every navigation shares: the cache behind the loader, the requests in flight, the history. */
export interface Session {
  loader: Loader
  inflight: Inflight
  history: HistoryKeeper
}

/** What one navigation is made of, by name. */
export interface NavigationParts {
  /** What carries the events and the active mark: the link, the form, the lazy element, `<html>` for a return. */
  trigger: Element
  wanted: Omit<Wanted, 'segments'>
  swapper: Swapper
  options: Options
  session: Session
  /** What happens when it can't finish (see `Fallback`). */
  fallback: Fallback
  /** The `{ signal }` rule: a visit from a script can be cancelled by its caller. */
  signal?: AbortSignal
}

/**
 * One navigation, from a link, a form, lazy content or history: announce,
 * fetch (through the cache), swap the way the `Swapper` says (by segments
 * or the whole page), record, scroll, announce again. A request that got
 * no response goes to the `Fallback`, which may send it again; a response
 * that can't be swapped — refused by the swapper, or a swap that broke —
 * lands where the swapper says, and is never sent again.
 *
 *   new Navigation({ trigger: link, wanted, swapper, options, session, fallback }).run()
 */
export class Navigation {
  readonly #parts: NavigationParts

  /** How many requests each target had seen start when this one started (its own counted): what a later request is told apart from. */
  #startedAtStart: ReadonlyMap<string, number> = new Map()
  #outcome: Outcome = 'cancelled'

  constructor(parts: NavigationParts) {
    this.#parts = parts
  }

  async run(): Promise<Outcome> {
    const { trigger, wanted, swapper } = this.#parts
    const detail = {
      url: wanted.url,
      method: wanted.method,
      targets: swapper.targets,
    }
    const announced = () => announce(trigger, 'bridge:fetch', detail)
    // The second `stopped`: a bridge:fetch listener aborted it: nothing starts, nothing else is cancelled
    if (this.#stopped || !announced() || this.#stopped) return 'cancelled'
    await this.#fly(this.#start())
    return this.#outcome
  }

  /** The page already in hand (a landing that came whole, a kept page going back in): no request, the rest the same. */
  async arrive(loaded: Loaded): Promise<Outcome> {
    if (this.#stopped) return 'cancelled'
    const flight = this.#start()
    try {
      await this.#show(loaded, flight)
      return this.#outcome
    } finally {
      flight.end()
    }
  }

  /** A caller that aborted before the start: nothing starts, so no other navigation on the targets is cancelled for it. */
  get #stopped(): boolean {
    return this.#parts.signal?.aborted === true
  }

  #start(): Flight {
    const { swapper, trigger, session, signal } = this.#parts
    const { targets } = swapper
    const flight = session.inflight.start(targets, trigger, swapper.busy())
    this.#startedAtStart = session.inflight.counts()
    flight.cancelsWith(signal)
    return flight
  }

  /** The request, then the response put in. No response: the fallback may send it again. An aborted one ends quietly, its successor took over — even when its response still arrives. */
  async #fly(flight: Flight): Promise<void> {
    try {
      let loaded: Loaded
      try {
        loaded = await this.#load(flight)
      } catch (error) {
        if (flight.aborted) return
        flight.end() // before a retry starts its own, so none is cancelled
        this.#outcome = await this.#parts.fallback.retry(
          error,
          this.#onceMore(),
        )
        return
      }
      if (!flight.aborted) await this.#show(loaded, flight)
    } finally {
      flight.end()
    }
  }

  #load(flight: Flight): Promise<Loaded> {
    const { swapper, session, wanted } = this.#parts
    const segments = swapper.segments()
    return session.loader.load({ ...wanted, segments }, flight.signal)
  }

  /** The response put in; one that can't be — the swapper refuses it, or the swap breaks — lands where the swapper says, as a navigation of its own once this one's flight is over. A response came, so nothing is sent again. */
  async #show(loaded: Loaded, flight: Flight): Promise<void> {
    try {
      const prepared = this.#parts.swapper.prepare(
        loaded,
        this.#parts.session.history,
      )
      await this.#take(loaded, prepared, flight)
    } catch (error) {
      if (flight.aborted) return
      flight.end()
      this.#outcome = await this.#land(loaded, error)
      return
    }
    this.#followUp(loaded)
  }

  /**
   * The response swapped in: `bridge:fail` first for an error answer (it
   * still goes in unless cancelled), `bridge:swap` before, `bridge:swapped`
   * on each new element after.
   */
  async #take(
    loaded: Loaded,
    prepared: Prepared,
    flight: Flight,
  ): Promise<void> {
    const { trigger, swapper, fallback } = this.#parts
    if (prepared.outdated) {
      this.#outcome = 'left'
      return fallback.outdated(this.#destination(loaded.url))
    }
    const detail = { ...loaded, targets: swapper.targets }
    if (loaded.status >= 400 && !announce(trigger, 'bridge:fail', detail))
      return
    await this.#swap(loaded, prepared, flight)
  }

  /** A flight cancelled while the swap waited (for stylesheets, for the transition's capture) swaps nothing: its successor took over. */
  async #swap(
    loaded: Loaded,
    prepared: Prepared,
    flight: Flight,
  ): Promise<void> {
    const swap = () => prepared.apply()
    const detail = { ...loaded, targets: this.#parts.swapper.targets, swap }
    if (!announce(this.#parts.trigger, 'bridge:swap', detail)) return
    if (!(await ready(prepared, flight))) return
    await this.#change(loaded, prepared, flight)
  }

  /**
   * The change of view: marked and announced, the leave, then the swap —
   * unless the flight is cancelled meanwhile, and then what left comes
   * back; and what left comes back too when the swap breaks. It waits for
   * the DOM update, not the animation: history, scroll and
   * `bridge:swapped` follow the swap, not the end of the crossfade. The
   * flight is over once the content is in, before anyone hears of it: a
   * listener's own navigation (an eager segment that arrived, a `reload`)
   * then finds nothing running here to wait on or cancel.
   */
  async #change(
    loaded: Loaded,
    prepared: Prepared,
    flight: Flight,
  ): Promise<void> {
    const change = this.#changeFor(loaded)
    const before = { scrollY, focused: document.activeElement } // before a live leave moves the focus out, and before new content can shorten the page
    change.begin()
    await prepared.leave(!change.snapshots)
    if (flight.aborted) return stayed(prepared, change)
    let elements: Element[] | null
    try {
      elements = await change.run(() => swapUnlessCancelled(prepared, flight))
    } catch (error) {
      stayed(prepared, change)
      throw error
    }
    flight.end()
    if (!elements) return
    this.#outcome = 'swapped'
    this.#done(loaded, elements, before)
  }

  /** The change of view: the trigger's word, else the arriving page's `<html>`. */
  #changeFor(loaded: Loaded): ViewChange {
    const root = loaded.page.documentElement
    const arriving = root.getAttribute(`${ATTRIBUTE_PREFIX}transition`)
    const says = joined(
      this.#parts.options.transition,
      transitionSays(arriving),
    )
    const where = { from: new URL(location.href), to: loaded.url }
    return new ViewChange(this.#parts.trigger, says, {
      direction: this.#direction(),
      ...where,
    })
  }

  /** A return says back or forward; else a replace replaces, anything else goes forward. */
  #direction(): Direction {
    const { direction, history } = this.#parts.options
    return direction ?? (history === 'replace' ? 'replace' : 'forward')
  }

  /** Scrolled, focused, titled and recorded (the entry starts where the page is now, with the page's title) and `bridge:swapped` on each new element: the trigger may have left with the old content. `before`: the scroll and the focus as they were. */
  #done(
    loaded: Loaded,
    elements: Element[],
    before: { scrollY: number; focused: Element | null },
  ): void {
    const arrived = this.#destination(loaded.url)
    this.#scroll(elements, arrived.hash)
    new FocusMove(this.#parts.options.focus, arrived.hash).after(
      elements,
      before.focused,
    )
    this.#retitle(loaded.page.title)
    // the content is in: a pushState past the browser's limit (Firefox and Safari throw) is reported, the new content still comes to life, and the page is not asked for again
    try {
      this.#record(arrived, before.scrollY)
    } catch (error) {
      reportError(error)
    }
    for (const element of elements) swapped(element, arrived)
  }

  /** A change of page — recorded, or a return to an entry — takes the title the response brought (segments come with their page's `<title>`); none leaves it. */
  #retitle(title: string): void {
    const { history, direction } = this.#parts.options
    if ((history || direction) && title) document.title = title
  }

  #record(arrived: URL, scrollBefore: number): void {
    const { options, swapper, session } = this.#parts
    session.history.record(
      arrived,
      options.history,
      swapper.targets,
      scrollBefore,
    )
  }

  /** The page the response came from, with the `#hash` the link named: fetch never sends it, the browser keeps it. */
  #destination(url: URL): URL {
    const arrived = new URL(url)
    arrived.hash = this.#parts.wanted.url.hash
    return arrived
  }

  /** The `#hash` wins, as it does for the browser; else the option. */
  #scroll(elements: Element[], hash: string): void {
    const anchor = elementOfHash(hash)
    if (anchor) return anchor.scrollIntoView()
    const { scroll } = this.#parts.options
    // a new page starts at the top at once, as the browser's own navigation, whatever the page's scroll-behavior
    if (scroll === 'top') scrollTo({ top: 0, behavior: 'instant' })
    if (scroll === 'target') elements[0]?.scrollIntoView()
  }

  /**
   * Nothing to swap: the fallback decides, with the landing (if any) as
   * the other way in. A whole page in hand (the server ignored the
   * segments) goes in as it is; a fragment means the page it points at is
   * fetched whole, by GET. Nothing is resent either way.
   */
  #land(loaded: Loaded, error: unknown): Promise<Outcome> {
    const landing = this.#parts.swapper.landing()
    const own = this.#parts.options.history ?? 'push'
    const again: Again | null = landing
      ? (history = own) => this.#landAnotherWay(landing, loaded, history)
      : null
    return this.#parts.fallback.land(loaded, error, again)
  }

  /** The page the response pointed at, brought another way: whole as it came, or fetched whole. */
  #landAnotherWay(
    swapper: Swapper,
    loaded: Loaded,
    history: 'push' | 'replace',
  ): Promise<Outcome> {
    const next = this.#landingNavigation(swapper, loaded.url, history)
    return loaded.whole ? next.arrive(loaded) : next.run()
  }

  /** The landing navigation: a new page, so an entry and the top; a GET, with the fallback of one. */
  #landingNavigation(
    swapper: Swapper,
    url: URL,
    history: 'push' | 'replace',
  ): Navigation {
    const options: Options = { ...this.#parts.options, history, scroll: 'top' }
    const wanted = { url: this.#destination(url), method: 'GET' }
    const fallback = this.#parts.fallback.landing(wanted)
    return new Navigation({
      ...this.#parts,
      wanted,
      swapper,
      options,
      fallback,
    })
  }

  /** A stale page shown going back: when a newer one arrives, the visitor is still there and nothing else was asked for these targets meanwhile (a click on the restored content stands), it is shown as a navigation of its own. */
  #followUp(loaded: Loaded): void {
    void loaded.revalidated?.then((changed) => {
      const { session, swapper, wanted } = this.#parts
      const here = samePage(new URL(location.href), loaded.url)
      const untouched = !session.inflight.startedSince(
        this.#startedAtStart,
        swapper.targets,
      )
      if (changed && here && untouched)
        void new Navigation({
          ...this.#parts,
          wanted: { ...wanted, stale: false },
        }).run()
    })
  }

  /** The same request once more, same key, and not a third time: null when it has no key or may not. */
  #onceMore(): (() => Promise<Outcome>) | null {
    const { wanted, options } = this.#parts
    if (!wanted.key || !options.retry) return null
    const next = new Navigation({
      ...this.#parts,
      options: { ...options, retry: false },
    })
    return () => next.run()
  }
}

/** Whether the swap may go on once what it waits for is in: not for a flight cancelled before or meanwhile. */
async function ready(prepared: Prepared, flight: Flight): Promise<boolean> {
  if (flight.aborted) return false
  await prepared.ready(flight.signal)
  return !flight.aborted
}

/** With the new element's lifetime: aborted when bridge takes it out. */
function swapped(element: Element, url: URL): void {
  const name = element.getAttribute(SEGMENT_ATTRIBUTE)
  announce(element, 'bridge:swapped', { url, name, signal: lives.of(element) })
}

/** A change cancelled during its leave, or one whose swap broke: what left comes back, the marks on `<html>` go. */
function stayed(prepared: Prepared, change: ViewChange): void {
  prepared.stay()
  change.abandon()
}

/** The swap, unless the flight was cancelled since the leave: then what left comes back, and nothing is swapped. */
function swapUnlessCancelled(
  prepared: Prepared,
  flight: Flight,
): Element[] | null {
  if (!flight.aborted) return prepared.apply()
  prepared.stay()
  return null
}
