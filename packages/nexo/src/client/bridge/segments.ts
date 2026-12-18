import { namedStylesIn } from '../sheets/named-sheets'
import { segmentIn } from './attributes'
import { lives } from './lives'
import type { Loaded } from './loader'
import type { Options } from './options'
import { WholePage } from './page'
import { bringSheets, useSheets } from './sheets'
import {
  applySwaps,
  errorSwap,
  Leave,
  leavingOf,
  pairAll,
  twinNames,
  type Swap,
} from './swaps'
import type { Prepared, Swapper } from './swapper'

/**
 * The response goes in by segments: the targets, plus the twins. A
 * response without the segments is read by its status: an error page
 * (≥ 400) stays in context, its `<main>` goes into the target (or the
 * `data-bridge-fail` segment); a successful page means the server took
 * the visitor elsewhere (a redirect after a form), so it lands as the
 * whole page, with its URL.
 */
export class BySegments implements Swapper {
  readonly #options: Options

  constructor(
    readonly targets: string[],
    options: Options,
  ) {
    this.#options = options
  }

  /** Twins ride along in the request, so one response refreshes them too. */
  segments(): string[] {
    return [...new Set([...this.targets, ...twinNames()])]
  }

  /** The targets, plus the segment named by `data-bridge-busy`. */
  busy(): Element[] {
    const { busy } = this.#options
    const names = busy ? [...this.targets, busy] : this.targets
    return names
      .map((name) => segmentIn(document, name))
      .filter((element): element is Element => element !== null)
  }

  /** A fragment brings no head to compare, so it is never outdated. */
  prepare(loaded: Loaded): Prepared {
    const swaps = this.#swapsFor(loaded)
    const leaving = () => leavingOf(swaps)
    const leave = new Leave()
    return {
      outdated: false,
      ready: async () => {},
      leave: (live) => leave.run(leaving(), live),
      stay: () => leave.stay(),
      apply: () => {
        // the sheets first, so the new markup never shows unstyled
        const sheets = namedStylesIn(loaded.page)
        bringSheets(sheets)
        // held through the swap: a component in the old content that ends must not take a sheet the new content uses
        const duringSwap = new AbortController()
        useSheets(sheets, duringSwap.signal)
        try {
          const elements = applySwaps(swaps)
          for (const element of elements) useSheets(sheets, lives.of(element))
          return elements
        } finally {
          duringSwap.abort()
        }
      },
    }
  }

  /** What goes where: the targets, or the failure segment for an error. */
  #swapsFor(loaded: Loaded): Swap[] {
    return loaded.status < 400
      ? pairAll(this.targets, loaded.page, this.#options.swap)
      : this.#errorSwaps(loaded.page)
  }

  landing(): Swapper {
    return new WholePage()
  }

  #errorSwaps(page: Document): Swap[] {
    const into = this.#options.fail ? [this.#options.fail] : this.targets
    return into.map((name) => errorSwap(name, page))
  }
}
