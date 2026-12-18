import type { PathParams } from '../../shared/http/types'
import type { NotFound } from '../../shared/http/not-found'
import { Pattern } from '../../shared/boat/pattern'
import { Variants, type RouteDef } from '../../shared/boat/route'
import type { Params } from '../../shared/boat/types'
import { decodedSegments } from '../../shared/url/decode'

/** What a client route's `load` gets: no `Request` here, a signal for the latest-wins. */
export interface LoadContext<P extends Params = Params> {
  params: P
  url: URL
  signal: AbortSignal
}

/** What `page` gets besides the data. */
export interface PageContext<P extends Params = Params> {
  params: P
  url: URL
}

/** What a `failed` page gets: the error `load` threw, and a way to try again. */
export interface FailedContext<
  P extends Params = Params,
> extends PageContext<P> {
  error: unknown
  retry(): void
}

/**
 * boat's server form `{ load, page }`; `page` returns JSX here, not a
 * `Response`. `failed` is the page for a `load` that throws, this
 * route's own; without it the router's `failed(page)` answers. `D` is
 * what `load` returns, without `notFound()`: the data `page` gets.
 */
export interface ClientRoute<P extends Params = Params, D = unknown> {
  load?(ctx: LoadContext<P>): D | NotFound | PromiseLike<D | NotFound>
  page(data: D, ctx: PageContext<P>): unknown
  failed?(ctx: FailedContext<P>): unknown
}

export interface ClientMatch {
  route: ClientRoute
  params: Params
}

/**
 * Client routes: the same patterns as the server's — `:id`, `*`,
 * decoding, the most specific wins, two paths for the same URLs an error —
 * registered one call at a time, as on the server, so each page's data is
 * typed from its own `load`. The client router takes the whole object
 * (`boat({ routes })`).
 *
 *   const appRoutes = routes()
 *     .get('/', { page: () => <Shelf /> })
 *     .get('/book/:id', { load: ({ params }) => getBook(params.id), page: (book) => <Book book={book} /> })
 *   boat({ routes: appRoutes, source: navigationUrl(), reactivity: connector, signal })
 */
export class ClientRoutes {
  private readonly compiled: { pattern: Pattern; route: ClientRoute }[] = []

  /** A plain path: `.get('/book/:id', { load, page })` */
  get<Path extends `/${string}`, D = undefined>(
    path: Path,
    route: ClientRoute<PathParams<Path>, D>,
  ): this
  /** A `route()` definition, each of its paths: `.get(bookRoute, { load, page })` */
  get<R extends RouteDef<string, any>, D = undefined>(
    def: R,
    route: ClientRoute<R['params'], D>,
  ): this
  get(target: string | RouteDef<string, any>, route: ClientRoute<any, any>) {
    const patterns =
      typeof target === 'string'
        ? [new Pattern(target)]
        : Variants.of(target)
            .entries()
            .map(([, pattern]) => pattern)
    // a route() whose languages share a path is one path here: the client has no language to tell them apart
    const own = [...new Map(patterns.map((p) => [p.shape, p])).values()]
    ensureDistinct([...this.compiled.map(({ pattern }) => pattern), ...own])
    for (const pattern of own) this.compiled.push({ pattern, route })
    return this
  }

  /** The route and params for a URL, or `null`: what the client router calls on each URL. */
  readonly match = (url: URL): ClientMatch | null => best(this.compiled, url)
}

/** Start the client routes: `routes().get(path, { load, page })`. */
export function routes(): ClientRoutes {
  return new ClientRoutes()
}

/**
 * Two paths of the same shape (`/book/:id`, `/book/:slug`) would answer the
 * same URLs, and one would hide the other: an error now, in the server
 * router's words (its check needs whole routes with methods, so this
 * mirrors it over patterns).
 */
function ensureDistinct(patterns: readonly Pattern[]): void {
  const seen = new Map<string, Pattern>()
  for (const pattern of patterns) {
    const clash = seen.get(pattern.shape)
    if (clash)
      throw new Error(
        `boat: "${pattern.path}" and "${clash.path}" match exactly the same URLs. Change one of the paths`,
      )
    seen.set(pattern.shape, pattern)
  }
}

function best(
  compiled: { pattern: Pattern; route: ClientRoute }[],
  url: URL,
): ClientMatch | null {
  const parts = decodedSegments(url.pathname)
  if (!parts) return null
  let found: { pattern: Pattern; match: ClientMatch } | null = null
  for (const { pattern, route } of compiled) {
    const params = pattern.match(parts)
    if (params && (!found || pattern.compare(found.pattern) > 0))
      found = { pattern, match: { route, params } }
  }
  return found?.match ?? null
}
