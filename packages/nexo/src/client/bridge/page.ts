import { STARTED, TOP } from '../../shared/bridge/vocabulary'
import { HeadMerge } from './head'
import type { Loaded } from './loader'
import { lives } from './lives'
import { useSheets, writeAdopted } from './sheets'
import type { PageKeeper, Prepared, Swapper } from './swapper'
import { Leave, PersistedCarry } from './swaps'

/** A page a whole-page swap took out: `<html>`'s attributes and the head, copied into `page`, and its body, the live node itself. */
export interface LeftPage {
  page: Document
  body: HTMLElement
}

/**
 * The response goes in as the whole page (`data-bridge-target="_top"`, or
 * the landing of a response that had no segments to swap): the head
 * merged, the root's attributes and the body replaced, nothing executed.
 * A tracked asset that changed (a deploy) means the page comes the
 * browser's way instead. Nowhere further to land: the browser is next.
 * The page that goes is handed to the keeper as it was, to come back the
 * same way, with its own body, when the visitor returns to it.
 */
export class WholePage implements Swapper {
  readonly targets = [TOP]

  segments(): string[] {
    return []
  }

  busy(): Element[] {
    return [document.documentElement]
  }

  prepare(loaded: Loaded, keeper: PageKeeper): Prepared {
    const head = new HeadMerge(loaded.page, loaded.url)
    const leave = new Leave()
    return {
      outdated: head.trackedChanged(),
      ready: (signal) => head.loadStyles(signal),
      leave: (live) => leave.run([document.body], live),
      stay: () => leave.stay(),
      apply: () => {
        const left = leftPage() // before the head and the root change
        const body = replace(loaded, head)
        leave.stay() // kept as it was before its leave: no exit marks
        keeper.keep(left)
        return [body]
      },
    }
  }

  landing(): null {
    return null
  }
}

/**
 * The new document takes over: root attributes (bridge's own mark stays);
 * the old page's life ends first, so what only it used lets go before the
 * head is merged; the head; then the body — the response's, or a kept
 * page's own, whose ended lives start anew — in beside the old one, the
 * persisted elements carried over, the old one out. The new body counts
 * as a user of the sheets its head lists, for its life.
 */
function replace(loaded: Loaded, head: HeadMerge): Element {
  takeRootAttributes(loaded.page.documentElement)
  const old = document.body
  lives.end(old)
  head.apply()
  const body = loaded.body ?? document.adoptNode(loaded.page.body)
  const carry = new PersistedCarry(old, body)
  old.before(body)
  carry.move()
  old.remove()
  carry.leaveCopies()
  lives.renew(body)
  useSheets(head.sheets, lives.of(body))
  return body
}

/** The page as it is now: `<html>`'s attributes and the head copied into a document of their own (an empty body) with the sheets adopted so far, and the body itself. */
function leftPage(): LeftPage {
  const page = document.implementation.createHTMLDocument()
  const root = page.importNode(document.documentElement, false)
  const head = page.importNode(document.head, true)
  writeAdopted(head)
  root.append(head, page.createElement('body'))
  page.replaceChild(root, page.documentElement)
  return { page, body: document.body }
}

/** `<html>`'s attributes become the new page's, all but bridge's own mark: it still runs. */
function takeRootAttributes(incoming: Element): void {
  const root = document.documentElement
  for (const { name } of [...root.attributes])
    if (name !== STARTED) root.removeAttribute(name)
  for (const { name, value } of incoming.attributes)
    root.setAttribute(name, value)
}
