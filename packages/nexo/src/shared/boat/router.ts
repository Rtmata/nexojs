import { Languages, type LangFrom } from './language'
import { Links } from './links'
import { NameBook } from './name-book'
import { isNexoPath, NEXO_PREFIX } from '../http/nexo-paths'
import { isNotFound } from '../http/not-found'
import type { Pattern } from './pattern'
import { redirect, type RedirectStatus } from './redirect'
import { isAbsolute, RedirectSource, Redirects } from './redirects'
import { Registration } from './registration'
import { isRouteDef, Variants, type RouteDef, type RoutePaths } from './route'
import { RouteTable, type Match, type Route } from './route-table'
import { prerenderedOf } from './prerendered'
import type {
  Context,
  ErrorHandler,
  Handler,
  Link,
  LoadedPage,
  LocalizedContext,
  Method,
  Params,
  PathParams,
  PlainPage,
  Prerendered,
  RouteHandler,
} from './types'

export type { Match, Route } from './route-table'

export interface BoatOptions<L extends string> {
  /**
   * The site's languages; the first one is the default. Routes declared per
   * language must have a path for each of them (or say `{ only: [...] }`).
   */
  languages: readonly L[]
  /**
   * Where each request's language comes from: `'prefix'`, `'subdomain'`,
   * `'header'`, `{ cookie: 'lang' }`, `{ query: 'lang' }`, a list of them
   * tried in order, or your own `(request) => lang`. See `LangFrom`.
   *
   * The language then picks among routes too, so with a subdomain or a
   * cookie two languages may share a path: `{ en: '/arcade', es: '/arcade' }`.
   * Requests no route answers (404s, errors) get it as `ctx.lang` as well.
   */
  langFrom?: LangFrom
}

export interface RouteOptions<L extends string> {
  /** This route exists in these languages only, on purpose. */
  only?: readonly L[]
}

/** The schemes a redirect may name without `//`. */
type Scheme = 'mailto' | 'tel' | 'sms' | 'geo' | 'data' | 'urn'

/**
 * Where a declared redirect goes: a path or a full URL, a `route()`
 * (params carry over) or a function of the request. A route's name alone
 * is not one: its `route()` is, and the editor checks it.
 */
export type RedirectTarget =
  | `/${string}` // a path, or `//host/…`
  | `${string}://${string}`
  | `${Scheme | Uppercase<Scheme> | Capitalize<Scheme>}:${string}` // schemes ignore case
  | RouteDef<string, any>
  | ((ctx: Context) => string)

type ContextFor<
  R extends RouteDef<string, any>,
  L extends string,
> = R['paths'] extends string
  ? Context<R['params'], L>
  : LocalizedContext<R['params'], L>

/** A redirect's status (301 by default), or that plus `only` for a redirect in some languages. */
export type RedirectOptions<L extends string> =
  RedirectStatus | { status?: RedirectStatus; only?: readonly L[] }

/**
 * The ways to register a route; every method (`get`, `post`…) accepts them
 * all. A page route without `load` has signatures of its own, after the
 * others: TypeScript then types `page(ctx)` from the route, where one
 * signature for both page shapes would leave `ctx` untyped.
 */
export interface Register<L extends string> {
  /** A plain path: `router.get('/consola/:id', handler)` */
  <P extends `/${string}`, D>(
    path: P,
    handler:
      | Handler<PathParams<P>, Context<PathParams<P>, L>>
      | LoadedPage<D, Context<PathParams<P>, L>>,
  ): Router<L>
  /** A `route()` definition: `router.get(consoleRoute, handler)` */
  <R extends RouteDef<string, any>, D>(
    route: R,
    handler:
      Handler<R['params'], ContextFor<R, L>> | LoadedPage<D, ContextFor<R, L>>,
    options?: RouteOptions<L>,
  ): Router<L>
  /** A plain path with a page that loads nothing: `router.get('/about', { page: (ctx) => … })` */
  <P extends `/${string}`>(
    path: P,
    handler: PlainPage<Context<PathParams<P>, L>>,
  ): Router<L>
  /** A `route()` definition with a page that loads nothing. */
  <R extends RouteDef<string, any>>(
    route: R,
    handler: PlainPage<ContextFor<R, L>>,
    options?: RouteOptions<L>,
  ): Router<L>
}

export interface Router<L extends string = string> {
  get: Register<L>
  post: Register<L>
  put: Register<L>
  patch: Register<L>
  delete: Register<L>

  /**
   * Declare a moved URL. The router knows it's a redirect, so tools can list
   * it or write it out for a static host. Params carry over to the target:
   *
   *   router.redirect('/', '/en')
   *   router.redirect('/consolas/:id', consoleRoute)              // 301 to the same id
   *   router.redirect(route('old-console', { es: '/es/consolas/:id', en: '/en/consoles/:id' }), consoleRoute)
   *
   *   router.redirect('/old/:id', (ctx) => `/new/${lookup(ctx.params.id)}`)
   *
   * For a page that only sometimes redirects, return `redirect()` from its loader.
   */
  redirect(
    from: `/${string}` | RouteDef<string, any>,
    to: RedirectTarget,
    options?: RedirectOptions<L>,
  ): Router<L>

  /**
   * Throw if anything declared can't work, e.g. a redirect to a route name
   * that was never registered. `keep` calls it when the server starts.
   */
  check(): void

  /** Replace the default 404 response. */
  notFound(handler: Handler): Router<L>
  /** Replace the default 500 response. */
  onError(handler: ErrorHandler): Router<L>

  /**
   * Find the most specific route for a method and pathname, or `null`.
   * When one URL belongs to several languages, `lang` picks among them.
   */
  match(method: string, pathname: string, lang?: string): Match | null
  /** The methods that have a route for this pathname (used for 405 responses). */
  allowed(pathname: string): Method[]

  /**
   * Build the URL of a named route: `router.href('console', { id: 'nes' }, 'es')`.
   * Throws if the name, a param or the language doesn't exist.
   */
  href: Link<L>
  /**
   * `ctx.link` for a language, as routes get it: a language asked for must
   * exist; otherwise this one, else the default, else any the route has.
   * keep uses it for requests no route answers (404s, errors).
   */
  linkFor(lang: string | undefined): Link<L>
  /**
   * The URL of the current page in every language it exists in, for a
   * language switcher or `hreflang` links. Empty for routes without languages.
   */
  alternates(ctx: { url: URL; lang?: string }): Partial<Record<L, string>>

  /**
   * The language of a request by `boat({ langFrom })`, or `undefined` when
   * there's no rule or it finds no declared language.
   */
  langOf(request: Request): L | undefined

  /**
   * What a build renders ahead of time: every page of the routes marked
   * `prerender`, in each language they have, and where each language's
   * not-found page is asked for. `origin` is the site's
   * (`'https://museo.mx'`): every URL is full, and when the language lives
   * in the host (`langFrom: 'subdomain'`) each language's pages are at
   * their own host. Reading it changes nothing; `params()` runs once per
   * route. Throws when two languages share a URL nothing in it tells apart.
   *
   *   await router.prerendered('https://museo.mx')
   *   // { pages: [{ route: 'game', lang: 'en', url: 'https://museo.mx/en/games/pong' }, …],
   *   //   notFound: [{ lang: undefined, url: 'https://museo.mx/404' }, { lang: 'en', url: 'https://museo.mx/en/404' }, …] }
   */
  prerendered(origin: string): Promise<Prerendered>

  /** The languages given to `boat()`; the first one is the default. */
  readonly languages: readonly L[]
  /** Every registered route, in registration order. */
  readonly routes: readonly Route[]
  readonly notFoundHandler: Handler
  readonly errorHandler: ErrorHandler
}

/**
 * Create a router.
 *
 *   const router = boat()
 *   router.get('/consola/:id', ({ params }) => new Response(params.id))
 *
 * Registration order never matters: the most specific route wins
 * (static > param > wildcard), and two routes that would match exactly the
 * same URLs throw right away instead of one silently shadowing the other.
 *
 * For a site in several languages, declare them and give routes a path per
 * language. Each language becomes a normal route; `ctx.lang` says which one
 * answered:
 *
 *   const router = boat({ languages: ['en', 'es'] })
 *   const consoleRoute = route('console', { en: '/en/console/:id', es: '/es/consola/:id' })
 *   router.get(consoleRoute, handler)
 *   consoleRoute.href({ id: 'nes' }, 'es')   // '/es/consola/nes'
 */
export function boat<const L extends string = string>(
  options?: BoatOptions<L>,
): Router<L> {
  return new BoatRouter(options)
}

/**
 * The router (pattern: facade). It reads each call and hands the work to
 * the pieces: `RouteTable` stores and finds routes, `NameBook` keeps names,
 * `Links` builds URLs, `Redirects` resolves declared redirects and
 * `Languages` reads a request's language.
 */
class BoatRouter<L extends string> implements Router<L> {
  readonly get = this.#register('GET')
  readonly post = this.#register('POST')
  readonly put = this.#register('PUT')
  readonly patch = this.#register('PATCH')
  readonly delete = this.#register('DELETE')
  readonly href: Link<L>

  readonly #langs: Languages<L>
  readonly #table: RouteTable
  readonly #names = new NameBook()
  readonly #links: Links<L>
  readonly #redirects: Redirects
  #notFoundAnswer: Handler = () => new Response('Not Found', { status: 404 })
  #errorAnswer: ErrorHandler = () =>
    new Response('Internal Server Error', { status: 500 })

  constructor(options?: BoatOptions<L>) {
    this.#langs = new Languages(options?.languages ?? [], options?.langFrom)
    this.#table = new RouteTable(this.#langs)
    this.#links = new Links(this.#names, this.#langs)
    this.#redirects = new Redirects(this.#names, this.#langs)
    this.href = ((target: any, params?: any, lang?: string) =>
      this.#links.href(target, params, lang)) as Link<L>
  }

  redirect(...args: unknown[]): this {
    const declared = RedirectDeclaration.read(args)
    const variants = declared.variants()
    const source = new RedirectSource(declared.label, variants)
    const resolve = this.#redirects.resolverFor(declared.to, source)
    const handler = (ctx: Context) => redirect(resolve(ctx), declared.status)
    const redirectInfo = { status: declared.status, to: declared.to }
    this.#add('GET', declared.registrationWith(handler), variants, redirectInfo)
    // a route() target: check() looks for its GET route, and the route is checked when it arrives
    if (isRouteDef(declared.to)) this.#redirects.track(source, declared.to)
    return this
  }

  check(): void {
    this.#redirects.check()
  }

  notFound(handler: Handler): this {
    this.#notFoundAnswer = handler
    return this
  }

  onError(handler: ErrorHandler): this {
    this.#errorAnswer = handler
    return this
  }

  match(method: string, pathname: string, lang?: string): Match | null {
    return this.#table.match(method, pathname, lang)
  }

  allowed(pathname: string): Method[] {
    return this.#table.allowed(pathname)
  }

  alternates(ctx: { url: URL; lang?: string }): Partial<Record<L, string>> {
    return this.#links.alternates(
      this.match('GET', ctx.url.pathname, ctx.lang),
      ctx.url,
    )
  }

  langOf(request: Request): L | undefined {
    return this.#langs.of(request)
  }

  linkFor(lang: string | undefined): Link<L> {
    return this.#links.bound(lang)
  }

  prerendered(origin: string): Promise<Prerendered> {
    return prerenderedOf(this.#table.routes, this.#langs, origin)
  }

  get languages(): readonly L[] {
    return this.#langs.list
  }

  get routes(): readonly Route[] {
    return this.#table.routes
  }

  get notFoundHandler(): Handler {
    return this.#notFoundAnswer
  }

  get errorHandler(): ErrorHandler {
    return this.#errorAnswer
  }

  #register(method: Method): Register<L> {
    return ((...args: unknown[]) => {
      const registration = Registration.read(args)
      this.#add(method, registration, registration.variants())
      return this
    }) as Register<L>
  }

  /**
   * Check the whole registration first, then store it: a failed one leaves
   * nothing behind (no route, no name).
   */
  #add(
    method: Method,
    registration: Registration,
    variants: Variants,
    redirectInfo?: Route['redirect'],
  ): void {
    // Nexo answers there itself (bridge's script, witness, terminal), before any route.
    for (const [, { path }] of variants.entries())
      if (isNexoPath(path))
        throw new Error(
          `boat: route "${path}" is under "${NEXO_PREFIX}", which is Nexo's own; give the route another path`,
        )
    // a build can list it: a GET route, given the params of each page when its path takes some
    if (registration.prerender && method !== 'GET')
      throw new Error(
        `boat: route "${registration.label}": only GET routes are prerendered; remove prerender`,
      )
    const takesParams = variants.entries().some(([, p]) => p.params.length > 0)
    if (registration.prerender === true && takesParams)
      throw new Error(
        `boat: route "${registration.label}" has params; give prerender the params of each page: { params: () => [...] }`,
      )
    // its languages: exactly the declared ones, or its { only }
    registration.ensureLanguages(variants, this.#langs)
    // no other route answers the same URLs
    const routes = variants
      .entries()
      .map(([lang, pattern]) =>
        this.#route(method, pattern, lang, registration, redirectInfo),
      )
    this.#table.ensureFree(routes)
    // its name: a known one has the same paths; a new one is reached by every redirect waiting for it
    const { name } = registration
    const newName = name !== undefined && this.#names.isNew(name, variants)
    if (newName) this.#redirects.ensureArrival(name, variants)

    // Everything checked: store the name, the method it answers, the routes.
    if (newName) this.#names.add(name, variants)
    if (name !== undefined) this.#names.addMethod(name, method)
    routes.forEach((route) => this.#table.add(route))
  }

  #route(
    method: Method,
    pattern: Pattern,
    lang: string | undefined,
    registration: Registration,
    redirectInfo: Route['redirect'],
  ): Route {
    const handler: Handler = (ctx) =>
      this.#answer(registration.handler, ctx, lang)
    const route: Route = {
      method,
      pattern,
      name: registration.name,
      lang,
      handler,
    }
    const { prerender } = registration
    if (prerender) route.prerender = prerender
    return redirectInfo ? { ...route, redirect: redirectInfo } : route
  }

  /**
   * Run a plain handler, `load` then `page(data, ctx)`, or `page(ctx)` for
   * a page with nothing to load. A route without languages keeps the
   * request's (from `langFrom`).
   */
  async #answer(
    handler: RouteHandler<Params, any>,
    ctx: Context,
    lang: string | undefined,
  ): Promise<Response> {
    const current = lang ?? ctx.lang
    const routeCtx = {
      ...ctx,
      lang: current,
      link: this.linkFor(current) as Link,
    }
    if (typeof handler === 'function') return handler(routeCtx)
    if (handler.load === undefined) return handler.page(routeCtx)
    const data = await handler.load(routeCtx)
    if (isNotFound(data)) return this.#notFoundAnswer(routeCtx)
    return data instanceof Response ? data : handler.page(data, routeCtx)
  }
}

/** One call to `router.redirect(from, to, options?)`, from a path or a route(). */
class RedirectDeclaration {
  readonly #from: `/${string}` | RouteDef<string, any>
  readonly #only: readonly string[] | undefined

  private constructor(
    from: `/${string}` | RouteDef<string, any>,
    readonly to: RedirectTarget,
    readonly status: RedirectStatus,
    only: readonly string[] | undefined,
  ) {
    this.#from = from
    this.#only = only
  }

  static read(args: readonly unknown[]): RedirectDeclaration {
    const [from, to, options] = args
    ensureSource(from)
    ensureTarget(to)
    const label = typeof from === 'string' ? from : from.name
    const { status, only } = readOptions(label, options)
    return new RedirectDeclaration(from, to, status, only)
  }

  /** The source's name, or its path. */
  get label(): string {
    const from = this.#from
    return typeof from === 'string' ? from : from.name
  }

  variants(): Variants {
    const from = this.#from
    return typeof from === 'string'
      ? new Variants(from, from)
      : Variants.of(from)
  }

  /** The route that answers the source URLs with this redirect. */
  registrationWith(handler: Handler): Registration {
    return Registration.read([this.#from, handler, { only: this.#only }])
  }
}

/** A path, or a route() — a name with paths per language goes in route() too. */
function ensureSource(
  from: unknown,
): asserts from is `/${string}` | RouteDef<string, any> {
  if (isRouteDef(from) || (typeof from === 'string' && from.startsWith('/')))
    return
  throw new Error(
    `boat: router.redirect moves a path starting with "/" or a route(); a name, or paths per language, go in route(): router.redirect(route('old', { en: '/old' }), to)`,
  )
}

/** A path, a full URL, a route() or a function: a route's bare name is refused, its route() says the same and is checked. */
function ensureTarget(to: unknown): asserts to is RedirectTarget {
  if (isTarget(to)) return
  const given =
    to === undefined
      ? 'nothing was given'
      : `${JSON.stringify(to)} is none of them (a route's name: pass its route())`
  throw new Error(
    `boat: router.redirect goes to a path, a full URL, a route() or a function; ${given}`,
  )
}

function isTarget(to: unknown): boolean {
  if (typeof to === 'function' || isRouteDef(to)) return true
  return typeof to === 'string' && (to.startsWith('/') || isAbsolute(to))
}

/**
 * A status, or `{ status, only }`; `null` or nothing means 301. Checked
 * here: a wrong one would otherwise fail on every visit, not now.
 */
function readOptions(
  label: string,
  options: unknown,
): { status: RedirectStatus; only: readonly string[] | undefined } {
  const given: { status?: unknown; only?: unknown } =
    options !== null && typeof options === 'object'
      ? options
      : { status: options ?? undefined }
  const { status = 301, only } = given
  if (!isRedirectStatus(status))
    throw new Error(
      `boat: redirect from "${label}": "${String(status)}" is no redirect status. Use 301, 302, 303, 307 or 308`,
    )
  if (only !== undefined && !isLanguageList(only))
    throw new Error(
      `boat: redirect from "${label}": { only } is a list of languages, like { only: ['es'] }`,
    )
  return { status, only }
}

function isRedirectStatus(value: unknown): value is RedirectStatus {
  return [301, 302, 303, 307, 308].includes(value as number)
}

function isLanguageList(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((l) => typeof l === 'string')
}

export type { RoutePaths }
