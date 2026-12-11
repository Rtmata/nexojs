import type { Context, Link } from '../../shared/http/types'
import type { KeepRouter } from './keep'

/** What `listen()`'s options change in every context; unset, development's way. */
export interface Deployed {
  /** The build's hashed URL for a path; unset, the path itself. */
  asset?: (path: string) => string
  /** The client's address as a proxy wrote it; unset, the connection's. */
  clientAddress?: (request: Request) => string | undefined
}

/**
 * Builds the context each request starts with: the request, its URL, its
 * language (from the router's `langOf`), `ctx.link`, `ctx.asset` and
 * `ctx.clientAddress`.
 */
export class Contexts {
  private readonly asset: (path: string) => string

  constructor(
    private readonly router: KeepRouter,
    private readonly deployed: Deployed = {},
  ) {
    this.asset = deployed.asset ?? ((path) => path)
  }

  /** `socketAddress`: the address of the connection, when the server knows it. */
  forRequest(request: Request, socketAddress?: string): Context {
    const lang = this.languageOf(request)
    const { clientAddress } = this.deployed
    return {
      request,
      url: new URL(request.url),
      params: {},
      lang,
      link: this.link(lang),
      asset: this.asset,
      clientAddress: clientAddress ? clientAddress(request) : socketAddress,
    }
  }

  /**
   * `ctx.link` in a language, as the router builds it (boat: the same rule
   * its routes use). Called as a method, so a router class keeps its `this`.
   */
  link(lang: string | undefined): Link {
    return this.router.linkFor ? this.router.linkFor(lang) : noLinks
  }

  /** A broken rule (or header) must not take the request down. */
  private languageOf(request: Request): string | undefined {
    try {
      return this.router.langOf?.(request)
    } catch (error) {
      console.error('keep: could not read the request language\n', error)
      return undefined
    }
  }
}

const noLinks = (() => {
  throw new Error(
    'keep: ctx.link needs a router that can build links, like boat()',
  )
}) as Link
