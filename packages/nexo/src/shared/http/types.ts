import type { NotFound } from './not-found'
/**
 * Internal, not a public module: the contract every server piece shares —
 * what a request handler receives and returns, and what a declared route
 * looks like to the type checker. boat, keep and witness all build on it
 * without depending on each other; boat re-exports it as public API.
 */

/**
 * Everything a handler receives. A plain object: nothing is computed lazily,
 * nothing is hidden behind getters.
 */
export interface Context<P extends Params = Params, L extends string = string> {
  /** The standard Web `Request`, untouched. */
  request: Request
  /** `request.url`, parsed once. */
  url: URL
  /** Values captured by `:name` segments (and `*` for a trailing wildcard). */
  params: P
  /**
   * The language of the request: the route variant that matched (`'es'`
   * when `/es/consola/:id` answered), else what `boat({ langFrom })` read
   * from the request. Undefined when neither knows.
   */
  lang?: L
  /** Build a link to a named route, in this request's language by default. */
  link: Link<L>
  /**
   * The URL to write for a script, stylesheet or file the page names: the
   * path itself in development; with keep's `listen(port, { built })`, the
   * build's hashed URL, which browsers keep for a year.
   *
   *   <script type="module" src={ctx.asset('/app.js')}></script>
   *   // '/app.js' in development, '/_built/client-5f3a9c.js' in production (from ./src/client.ts)
   */
  asset: (path: string) => string
  /**
   * The chunks a script imports, for the page to ask for them at once
   * with `<link rel="modulepreload">` instead of one after another as the
   * script finds them: with keep's `listen(port, { built })`, the build's
   * hashed URLs, at any depth; in development none (`[]`), as the script
   * is one file there.
   *
   *   {ctx.preloads('/app.js').map((url) => <link rel="modulepreload" href={url} />)}
   */
  preloads: (path: string) => readonly string[]
  /**
   * The address of the client that sent the request: the connection's, or
   * with keep's `listen(port, { clientAddress })` the one a proxy wrote in
   * a header. Absent when neither is known (`server.fetch()` in a test).
   */
  clientAddress?: string
  /**
   * What keep's `csrf` gives every request: the token a form puts in its
   * `_csrf` field so the server knows the submission came from here.
   * Reading it is what gives a new visitor the cookie that carries it.
   * Absent only when it is off (`keep({ csrf: false })`).
   */
  csrf?: { token: string }
  /**
   * What keep's `securityHeaders` gives every request: a nonce for the page's own
   * inline scripts and styles under its Content Security Policy
   * (`<script nonce={ctx.nonce}>`). Absent only when they are off. A page
   * windmill's build renders ahead of time loses its nonces: its policy,
   * in a `<meta>`, names each inline script and style by its hash.
   */
  nonce?: string
  /**
   * Where windmill's `image()` finds a picture's file, and, while the build
   * renders the pages, where it puts the variants it makes. keep gives it
   * (its static folders; with `listen(port, { built })`, the build's);
   * absent in a context made by hand.
   */
  images?: ImageFiles
}

/** What windmill's `image()` needs from the request: see `Context.images`. */
export interface ImageFiles {
  /** The file on disk a URL path names (`'/photos/hero.jpg'`), or `null` when there is none. */
  fileOf(path: string): Promise<string | null>
  /**
   * Only while windmill's build renders the pages: takes each file `image()`
   * makes, to write it into the build at its URL, kept a year.
   */
  ship?(url: string, bytes: Uint8Array): void
}

/** The context of a route declared per language: `lang` is always there. */
export type LocalizedContext<
  P extends Params = Params,
  L extends string = string,
> = Context<P, L> & { lang: L }

/** The context an error handler receives: the request context plus what was thrown. */
export interface ErrorContext extends Context {
  error: unknown
}

export type Params = Record<string, string>

/** Values accepted when building a link: numbers are written as text. */
export type LinkParams = Record<string, string | number>

/**
 * A route handler always returns a standard `Response` it builds itself.
 * Throwing a `Response` ends the request with it too.
 */
export type Handler<P extends Params = Params, C = Context<P>> = (
  ctx: C,
) => Response | Promise<Response>

export type ErrorHandler = (ctx: ErrorContext) => Response | Promise<Response>

/**
 * A route split in two: `load` gets the data, `page` turns it into a
 * `Response`. A `Response` returned (or thrown) by `load` ends the request
 * there and `page` never runs — that's how a loader says 404 or redirects.
 * A page with nothing to load leaves `load` out, and `page` takes the
 * context alone: `{ page: (ctx) => …, prerender: true }`.
 */
export type PageRoute<D, C> = LoadedPage<D, C> | PlainPage<C>

/** A page route with `load`: `page(data, ctx)`. */
export interface LoadedPage<D, C> {
  load(ctx: C): D | Response | NotFound | Promise<D | Response | NotFound>
  page(data: D, ctx: C): Response | Promise<Response>
  /**
   * The build renders this page ahead of time, in every language the route
   * has: `true` for a path without params, or the params of each page,
   * computed by code (a database, files, an API). See `Prerender`.
   */
  prerender?: Prerender<
    C extends { params: infer P extends Params } ? P : Params
  >
}

/** A page route with nothing to load: `page(ctx)`. */
export interface PlainPage<C> {
  load?: never
  page(ctx: C): Response | Promise<Response>
  /** As a loaded page's: see `LoadedPage.prerender`. */
  prerender?: Prerender<
    C extends { params: infer P extends Params } ? P : Params
  >
}

/**
 * How a route says the build renders it ahead of time: `true`, or a
 * function giving the params of each page.
 *
 *   prerender: true
 *   prerender: { params: () => games.map((game) => ({ id: game.id })) }
 */
export type Prerender<P extends Params = Params> =
  true | { params: () => readonly P[] | Promise<readonly P[]> }

/**
 * What a router lists for a build (boat's `router.prerendered(origin)`):
 * the pages to render ahead of time, and the URLs where each language's
 * not-found page is asked for. Full URLs: when the language lives in the
 * host, the host tells the pages apart.
 */
export interface Prerendered {
  readonly pages: readonly PrerenderedPage[]
  readonly notFound: readonly NotFoundPage[]
  /** The redirects the router declares, for a static host's own rules. */
  readonly redirects: readonly PrerenderedRedirect[]
}

/** One page to render ahead of time: the route's name (or path), its language, its full URL. */
export interface PrerenderedPage {
  readonly route: string
  readonly lang: string | undefined
  readonly url: string
}

/**
 * A declared redirect as a static host writes it: paths in the router's
 * own syntax (`/consolas/:id`, `/old/*`; a `*` in the target is what the
 * source's took), each language of the source to its own target. `to` is
 * null when a function works the target out per request: no static host
 * can run it.
 */
export interface PrerenderedRedirect {
  readonly from: string
  readonly to: string | null
  readonly status: 301 | 302 | 303 | 307 | 308
  /**
   * Whether `from` takes a path's decoded segments, by the router's own
   * rule, so a build reads a redirect exactly as the router does:
   *
   *   redirect.matches(decodedSegments('/old/pong/info')!)   // from '/old/:id/info' → true
   */
  matches(segments: readonly string[]): boolean
}

/** Where the not-found page of a language (or of none) is asked for. */
export interface NotFoundPage {
  readonly lang: string | undefined
  readonly url: string
}

/** Either form a route accepts. */
export type RouteHandler<P extends Params, C = Context<P>, D = any> =
  Handler<P, C> | PageRoute<D, C>

/**
 * Build the URL of a named route or of a `route()` definition. With a
 * language, a `route()`'s params are checked against that language's path;
 * without one (the current language), against what every path takes.
 */
export interface Link<L extends string = string> {
  <R extends RouteDef<string, any>, const Lang extends L>(
    route: R,
    params: ParamsIn<R['paths'], Lang> | undefined,
    lang: Lang,
  ): `/${string}`
  <R extends RouteDef<string, any>>(
    route: R,
    params?: ParamsForAll<R['paths']>,
  ): `/${string}`
  (name: string, params?: LinkParams, lang?: L): `/${string}`
}

/** The params a link must give to fit every path of a route. */
type ParamsForAll<Paths extends RoutePaths> = Intersection<
  ParamsIn<Paths, LanguagesOf<Paths>>
>

type Intersection<U> = (U extends unknown ? (u: U) => void : never) extends (
  i: infer I,
) => void
  ? I
  : never

/** The HTTP methods a route can be registered for. `HEAD` is answered from `GET`. */
export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

/**
 * Turns a path literal into the type of its params, so `params.id` is known
 * at compile time:
 *
 *   PathParams<'/consola/:id/juegos/*'>  →  { id: string; '*': string }
 *
 * Types only — this never exists at runtime.
 */
export type PathParams<Path extends string> =
  Path extends `${infer Head}/${infer Tail}`
    ? SegmentParam<Head> & PathParams<Tail>
    : SegmentParam<Path>

type SegmentParam<Segment extends string> = Segment extends `:${infer Name}`
  ? { [K in Name]: string }
  : Segment extends '*'
    ? { '*': string }
    : {}

/** One path, or one path per language. */
export type RoutePaths = string | Readonly<Record<string, string>>

/** The params a route's paths capture, typed from the path text. */
export type ParamsOf<Paths extends RoutePaths> = Paths extends string
  ? PathParams<Paths>
  : PathParams<Paths[keyof Paths] & string>

/** The languages a route is declared in (`never` for a single path). */
export type LanguagesOf<Paths extends RoutePaths> = Paths extends string
  ? never
  : keyof Paths & string

/** The params of the path in one language (of the path, for a single one). */
export type ParamsIn<
  Paths extends RoutePaths,
  Lang extends string,
> = Paths extends string
  ? PathParams<Paths>
  : PathParams<Paths[Lang & keyof Paths] & string>

/** `href` asks for params only when the path has some, and for a language only when there are several. */
type HrefArgs<P, L extends string> = [L] extends [never]
  ? {} extends P
    ? [params?: P]
    : [params: P]
  : {} extends P
    ? [params: P | undefined, lang: L]
    : [params: P, lang: L]

/**
 * A route declared on its own, so links to it are checked by the editor and
 * any file can build them without the router:
 *
 *   export const consoleRoute = route('console', {
 *     es: '/es/consola/:id',
 *     en: '/en/console/:id',
 *   })
 *
 *   consoleRoute.href({ id: 'nes' }, 'es')   // '/es/consola/nes'
 *   router.get(consoleRoute, handler)        // registered like any route
 *
 * It's a plain object: `href` only fills in the paths written here.
 */
export interface RouteDef<N extends string, Paths extends RoutePaths> {
  readonly name: N
  readonly paths: Paths
  /** Types only: the params `href` expects. */
  readonly params: ParamsOf<Paths>
  /** The params checked against the path of the language given: `:slug` in 'es', `:id` in 'en'. */
  href<const Lang extends LanguagesOf<Paths>>(
    ...args: HrefArgs<ParamsIn<Paths, Lang>, Lang>
  ): `/${string}` // every path starts with "/": boat refuses one that doesn't
}
