import type { Context, Link } from '../../shared/http/types'
import type { KeepRouter } from './keep'

/** What `listen()`'s options change in every context; unset, development's way. */
export interface Deployed {
  /** The build's hashed URL for a path; unset, the path itself. */
  asset?: (path: string) => string
  /** The chunks the build's script imports; unset, none. */
  preloads?: (path: string) => readonly string[]
  /** The client's address as a proxy wrote it; unset, the connection's. */
  clientAddress?: (request: Request) => string | undefined
}

/** The file on disk a URL path names for a request: a static folder's, or with a build, the build's. */
export type FileOf = (path: string, request: Request) => Promise<string | null>

/**
 * Builds the context each request starts with: the request, its URL, its
 * language (from the router's `langOf`), `ctx.link`, `ctx.asset`, `ctx.preloads`,
 * `ctx.clientAddress` and `ctx.images`.
 */
export class Contexts {
  readonly #router: KeepRouter
  readonly #fileOf: FileOf
  readonly #deployed: Deployed
  readonly #asset: (path: string) => string
  readonly #preloads: (path: string) => readonly string[]

  constructor(router: KeepRouter, fileOf: FileOf, deployed: Deployed = {}) {
    this.#router = router
    this.#fileOf = fileOf
    this.#deployed = deployed
    this.#asset = deployed.asset ?? ((path) => path)
    this.#preloads = deployed.preloads ?? (() => [])
  }

  /** `socketAddress`: the address of the connection, when the server knows it. */
  forRequest(request: Request, socketAddress?: string): Context {
    const lang = this.#languageOf(request)
    const { clientAddress } = this.#deployed
    return {
      request,
      url: new URL(request.url),
      params: {},
      lang,
      link: this.link(lang),
      asset: this.#asset,
      preloads: this.#preloads,
      clientAddress: clientAddress ? clientAddress(request) : socketAddress,
      images: { fileOf: (path) => this.#fileOf(path, request) },
    }
  }

  /**
   * `ctx.link` in a language, as the router builds it (boat: the same rule
   * its routes use). Called as a method, so a router class keeps its `this`.
   */
  link(lang: string | undefined): Link {
    return this.#router.linkFor ? this.#router.linkFor(lang) : noLinks
  }

  /** A broken rule (or header) must not take the request down. */
  #languageOf(request: Request): string | undefined {
    try {
      return this.#router.langOf?.(request)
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
