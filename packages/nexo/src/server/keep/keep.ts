import type {
  Context,
  ErrorHandler,
  Handler,
  ImageFiles,
  Link,
  Params,
  Prerendered,
} from '../../shared/http/types'
import { listenWithBun, type Listening } from '../dock/bun'
import {
  clientAddressOf,
  publicRequest,
  type Behind,
  type ClientAddressOption,
} from './behind'
import { Build } from './built/build'
import { compressed } from './compression'
import { Contexts, type FileOf } from './contexts'
import { Health, type HealthOption } from './health'
import { notModified } from './not-modified'
import {
  securityHeaders,
  type SecurityHeadersOptions,
} from './security-headers'
import { idempotency, type IdempotencyOptions } from './idempotency'
import { FunctionRouter } from './function-router'
import { csrf, type CsrfOptions } from './csrf'
import { compose, hooks, type Hooks, type Middleware } from './middleware'
import { RequestFlow } from './request-flow'
import {
  AppScripts,
  type ScriptEntry,
  type ScriptOption,
} from './scripts/app-scripts'
import { ShadowReport } from './static/shadow-report'
import { StaticFolders, type StaticOption } from './static/static-folders'
import type { CacheOption } from '../http/cache-control'
import type { PageHashes } from '../http/csp'

type Startup = NonNullable<Hooks['onStart']>

export type { StaticMount, StaticOption } from './static/static-folders'
export type { ScriptEntry, ScriptOption } from './scripts/app-scripts'

/**
 * What keep needs from a router. A `boat()` router fits as it is; any other
 * object with these members works too.
 */
export interface KeepRouter {
  /**
   * The route that answers a method and pathname, with its params, or `null`.
   * `lang` is the request's language when `langOf` knows it.
   */
  match(
    method: string,
    pathname: string,
    lang?: string,
  ): {
    route: { handler: Handler; pattern?: { path: string }; lang?: string }
    params: Params
  } | null
  /** The methods that have a route for this pathname (for 405 responses). */
  allowed(pathname: string): readonly string[]
  readonly notFoundHandler: Handler
  readonly errorHandler: ErrorHandler
  /**
   * Optional: `ctx.link` for a language, so every context can build links
   * (404 and error pages too). The router owns the rule; keep only asks.
   */
  linkFor?(lang: string | undefined): Link<any>
  /** Optional: the language of a request, given to `match` and to every context. */
  langOf?(request: Request): string | undefined
  /** Optional: throws when the router's setup can't work; run before listening. */
  check?(): void
  /**
   * Optional: the pages a build renders ahead of time (boat lists the
   * routes marked `prerender`). keep never calls it: it reaches windmill's
   * build through `server.setup.router`.
   */
  prerendered?(origin: string): Promise<Prerendered>
}

/** How a server is set up, as windmill's build reads it (`server.setup`). Reading it changes nothing. */
export interface ServerSetup {
  /** The router keep answers with (a function given as router is wrapped in one). */
  readonly router: KeepRouter
  /** The static folders, longest path first, as keep serves them, each with its cache rule. */
  readonly static: readonly {
    readonly dir: string
    readonly at: string
    readonly cache: CacheOption | undefined
  }[]
  /** The browser scripts, the hooks' too (`use()`): each entry file and the path it answers at. */
  readonly scripts: readonly ScriptEntry[]
  /** What the scripts carry as `__nexoPublicEnv`: `env.public`, or nothing. */
  readonly publicEnv: Readonly<Record<string, string>>
}

/** What `fetch()` may change in the answer: how windmill's build renders a page ahead of time. */
export interface FetchOptions {
  /**
   * What `ctx.asset` answers: windmill's build passes its hashed URLs, so a
   * page rendered ahead of time names the files it ships with.
   */
  asset?: (path: string) => string
  /** What `ctx.preloads` answers: the build passes the chunks each of its scripts imports. */
  preloads?: (path: string) => readonly string[]
  /**
   * What `ctx.images` is: windmill's build passes its own, which takes the
   * variants `image()` makes, so the build writes them.
   */
  images?: ImageFiles
  /**
   * Answer with the router's not-found page, in the request's language,
   * whatever route the path matches: how the build writes each language's
   * `404.html`, even with a route for every path (`/*`).
   */
  notFound?: boolean
}

export interface KeepOptions {
  /**
   * Who answers requests: usually `boat()`, any object meeting `KeepRouter`,
   * or — with no router at all — one function `(request) => Response`.
   * keep still adds middlewares, the trailing-slash redirect and error
   * safety around a function.
   */
  router: KeepRouter | ((request: Request) => Response | Promise<Response>)
  /**
   * Files served when no route matches (GET and HEAD). A folder is served
   * from the site root (`'./public'`: `public/logo.png` → `/logo.png`); give
   * `{ dir, at }` to serve one under a path, or a list of both. Routes always
   * win; files hidden by a route are reported when the server starts.
   *
   *   static: ['./public', { dir: './data/covers', at: '/covers' }]
   */
  static?: StaticOption
  /**
   * The app's browser scripts: each entry file is bundled when keep is
   * created (types stripped, imports bundled, not minified) and served at
   * exactly `at`, with an ETag; give a list for several. A script that can't
   * be bundled stops `listen()`. The page writes its own
   * `<script type="module" src="/app.js">` — nothing is injected.
   *
   *   scripts: { entry: './src/client.ts', at: '/app.js' }
   *
   * Scripts answer before the router. A path also written elsewhere stops
   * `listen()`: another script, under `/_nexo/`, a route for exactly that
   * path, or a static file there. A route that only matches it (`/:slug`,
   * `/*`) is not one: the script answers first.
   */
  scripts?: ScriptOption
  /**
   * Milliseconds a connection may stay silent before it's closed: two
   * minutes (`2 * 60 * 1000`) by default, up to 255 seconds (Bun's limit,
   * rounded up to whole seconds); 0 never closes. A stream (server-sent
   * events) sending a heartbeat more often than this stays open.
   */
  idleTimeout?: number
  /**
   * Whether requests that change something must come from this site (see
   * `csrf`): on by default, `false` turns it off, an object tunes it.
   */
  csrf?: false | CsrfOptions
  /**
   * The headers every response carries to tell the browser what it may do
   * with it (see `securityHeaders`): on by default, `false` turns them off, an
   * object tunes them or adds a Content Security Policy.
   */
  securityHeaders?: false | SecurityHeadersOptions
  /**
   * A request sent twice with the same `Idempotency-Key` is answered once
   * (see `idempotency`): on by default, `false` turns it off (a proxy that
   * already does it), an object tunes how long, where and whose answers are kept.
   */
  idempotency?: false | IdempotencyOptions
  /**
   * The app's environment, as windmill's `declareEnv` returns it: its
   * public values go into every script keep bundles, as `__nexoPublicEnv`,
   * where `declareEnv` reads them on the page. Only `public` is read.
   *
   *   keep({ router, env, scripts: { entry: './src/client.ts', at: '/app.js' } })
   */
  env?: { readonly public: Readonly<Record<string, string>> }
}

/** How `listen()` serves. All optional: `built`, `behind`, `clientAddress` and `health` are for production. */
export interface ListenOptions {
  /** Aborting it stops the server, as `stop()` does; windmill's `whenAskedToStop()` aborts on SIGTERM and Ctrl+C. */
  signal?: AbortSignal
  /**
   * The folder windmill's build wrote (`'./dist'`). Its `public` files answer
   * before the router: hashed ones kept a year, pages asked again each
   * time, `/x` from `x.html`, a precompressed copy when the browser takes
   * it. `ctx.asset` gives the hashed URLs. Nothing is bundled and the
   * `static` folders aren't served: the build holds them. A missing
   * manifest stops `listen()`.
   *
   *   server.listen(3000, { built: './dist', signal: whenAskedToStop() })
   */
  built?: string
  /**
   * The proxy in front, and where the public URL comes from (see `Behind`):
   * `ctx.url` is that URL, and over https the csrf cookie gets `__Host-` and
   * HSTS is sent. Without it, X-Forwarded-* headers are ignored.
   *
   *   behind: { origin: 'https://museo.mx' }
   */
  behind?: Behind
  /**
   * The header a proxy writes the client's address in, and which entry to
   * believe, counted from the right (see `ClientAddressOption`). Without
   * it, `ctx.clientAddress` is the address of the connection.
   *
   *   clientAddress: { header: 'x-forwarded-for', depth: 1 }
   */
  clientAddress?: ClientAddressOption
  /**
   * A path answered before everything else, for a balancer (see
   * `HealthOption`): 200 `ok` while listening, 503 once `stop()` began or
   * while `check` fails.
   *
   *   health: { at: '/health', check: () => database.isOpen() }
   */
  health?: HealthOption
}

export interface StopOptions {
  /** How long requests in progress may take to finish, in ms (default 5000). */
  grace?: number
}

export interface Server {
  /**
   * Wrap every request with a middleware, or with `{ onRequest, onResponse }`
   * hooks. The first one added is the outermost. Hooks may also bring an
   * `onStart`, run by `listen()` before the port opens, and `scripts`,
   * served and built as the app's own.
   */
  use(middleware: Middleware | Hooks): Server
  /** Answer a single request. Needs no network: handy for tests, and how a build renders a page (see `FetchOptions`). */
  fetch(request: Request, options?: FetchOptions): Promise<Response>
  /** How it is set up, for windmill's build: the router, the static folders, the scripts, the public env. */
  readonly setup: ServerSetup
  /** Check the setup, then start listening on a port (`0` picks a free one: see `url`); see `ListenOptions`. */
  listen(port?: number, options?: ListenOptions): Promise<Server>
  /** Where the server listens, once it does; null before `listen()` and after `stop()`. */
  readonly url: URL | null
  /**
   * Stop listening: no new requests, and those in progress get `grace` ms
   * (5000 by default) to finish before their connections are closed, so an
   * endless stream (server-sent events) never keeps the server up.
   */
  stop(options?: StopOptions): Promise<void>
}

/**
 * Create a server.
 *
 *   keep({ router: boat(), static: './public' }).listen(3000)
 *   keep({ router: (request) => new Response('hi') }).listen(3000)
 *
 * `router` is usually `boat()`, but keep only needs the few members of
 * `KeepRouter`, so it works with any router — or none, with a function.
 * What happens to each request is described in `RequestFlow`.
 *
 * Text answers are compressed for browsers that take it (see
 * `compressed`). In production, `listen(port, { built: './dist' })` serves
 * the build, and `behind` tells keep about the proxy in front of it.
 */
export function keep(options: KeepOptions): Server {
  return new KeepServer(options)
}

/**
 * What `listen()`'s options set, made whole at once: development's way
 * until a `listen()` takes its options, and again after `stop()` or a
 * `listen()` that failed. It is replaced whole, never changed in part;
 * a request reads it at several steps, so one that runs across a
 * replacement (a `listen()` reading the build, a `stop()` past its grace)
 * may meet both.
 */
interface ListenSetup {
  readonly build: Build | null
  readonly health: Health | null
  /** The request as the browser sent it to the public site (see `behind`). */
  readonly toPublic: (request: Request) => Request
  readonly contexts: Contexts
  readonly flow: RequestFlow
}

/**
 * The server (pattern: facade): middlewares around the request flow
 * (security headers outermost so every answer gets them, then csrf, unless
 * turned off; then idempotency, unless turned off; then the app's scripts),
 * the static folders, and listening.
 */
class KeepServer implements Server {
  readonly #router: KeepRouter
  readonly #folders: StaticFolders
  readonly #scripts: AppScripts
  /** Development's way until a `listen()` takes its options. */
  #listenSetup: ListenSetup
  /** From the moment `stop()` begins: health answers 503. */
  #stopping = false
  readonly #middlewares: Middleware[] = []
  /** What `listen()` runs first, in the order added. */
  readonly #startups: Startup[] = []
  /** The middlewares composed around the flow, rebuilt only after `use()`. */
  #chain: Handler | null = null
  /** The same middlewares around the router's not-found page alone (`fetch(request, { notFound: true })`). */
  #notFoundChain: Handler | null = null
  /** The requests whose last pass through the flow got its own 404, 405 or trailing-slash redirect (no route has their path; a pass that reaches a route clears the mark): by the request, so a middleware that copies the answer changes nothing. */
  readonly #routelessRequests = new WeakSet<Request>()
  #running: Listening | null = null
  /** While `listen()` prepares: a second call fails, and `stop()` waits for it. */
  #starting: Promise<Listening> | null = null
  readonly #idleTimeout: number
  /** Ends the listener on `listen()`'s signal, if one was given. */
  #unwatch: AbortController | null = null
  readonly setup: ServerSetup

  constructor(options: KeepOptions) {
    const { router } = options
    this.#router =
      typeof router === 'function' ? new FunctionRouter(router) : router
    this.#folders = new StaticFolders(options.static)
    this.#listenSetup = this.#developmentSetup()
    this.#idleTimeout = bunSeconds(options.idleTimeout ?? 2 * 60 * 1000)
    // a page the build rendered is the same for every visitor: its policy is in its own <meta>, and it hands out no csrf cookie
    const builtPage = (ctx: Context) =>
      this.#listenSetup.build?.isPage(ctx.request.method, ctx.url) ?? false
    const builtHashes = (ctx: Context) =>
      this.#listenSetup.build?.reportOnlyHashes(ctx.url) ?? null
    // the flow answered with its own 404, 405 or trailing-slash redirect, for a path no route has: a hook's or a route's answer is another
    const answeredRouteless = (ctx: Context) =>
      this.#routelessRequests.has(ctx.request)
    this.#middlewares.push(
      ...safeguards(options, { builtPage, builtHashes, answeredRouteless }),
    )
    const scripts = new AppScripts(options.scripts, options.env?.public)
    this.#scripts = scripts
    this.setup = Object.freeze({
      router: this.#router,
      static: this.#folders.mounts.map(({ dir, at, cache }) => ({
        dir,
        at,
        cache,
      })),
      // read when asked: a hook's scripts come with use(), after keep()
      get scripts() {
        return scripts.entries
      },
      publicEnv: options.env?.public ?? {},
    })
    // with a build, its public folder serves the scripts it bundled: nothing to bundle here
    this.#useHooks({
      onStart: () =>
        this.#listenSetup.build
          ? undefined
          : scripts.start(this.#router, this.#folders),
      onRequest: (ctx) =>
        this.#listenSetup.build ? undefined : scripts.handle(ctx),
    })
  }

  get url(): URL | null {
    return this.#running?.url ?? null
  }

  use(middleware: Middleware | Hooks): this {
    if (typeof middleware === 'function') this.#middlewares.push(middleware)
    else this.#useHooks(middleware)
    this.#chain = null
    this.#notFoundChain = null
    return this
  }

  #useHooks(added: Hooks): void {
    this.#middlewares.push(hooks(added))
    if (added.onStart) this.#startups.push(added.onStart)
    if (added.scripts) this.#scripts.addFromHook(added.scripts)
  }

  fetch(request: Request, options: FetchOptions = {}): Promise<Response> {
    return this.#answer(request, undefined, options)
  }

  /**
   * One request, from the network (with the address of its connection) or
   * from `fetch()` (maybe with the build's options): health first, then the
   * middlewares and the flow on the public URL.
   */
  async #answer(
    request: Request,
    socketAddress?: string,
    given: FetchOptions = {},
  ): Promise<Response> {
    const { health, toPublic } = this.#listenSetup
    let response = await health?.answer(request, this.#stopping)
    if (!response) {
      const answered = await this.#throughMiddlewares(
        toPublic(request),
        socketAddress,
        given,
      )
      // a 304 when the request's If-None-Match names the answer's ETag (see `notModified`), else the answer compressed
      const unchanged = notModified(request, answered)
      if (unchanged) await answered.body?.cancel() // so a stream's cleanup runs (timers, files)
      response = unchanged ?? compressed(request, answered)
    }
    if (request.method !== 'HEAD') return response
    await response.body?.cancel() // so a stream's cleanup runs (timers, files)
    return new Response(null, {
      status: response.status,
      headers: response.headers,
    })
  }

  async listen(port = 3000, options: ListenOptions = {}): Promise<this> {
    // the router's setup can work, and nothing listens yet
    this.#router.check?.()
    if (this.#running || this.#starting)
      throw new Error(
        'keep: this server is already listening (or starting); call stop() before listening again',
      )
    this.#stopping = false // before anything awaits: a stop() called meanwhile must stay said
    this.#starting = this.#start(port, options)
    try {
      this.#running = await this.#starting
      this.#stopsWith(options.signal)
      return this
    } finally {
      this.#starting = null
    }
  }

  /** The `{ signal }` rule: aborting stops the server, as `stop()` does. The listener goes with `stop()`: a later abort must not stop the next `listen()`. */
  #stopsWith(signal?: AbortSignal): void {
    if (signal?.aborted) return this.#stopOnAbort()
    this.#unwatch = new AbortController()
    const options = { once: true, signal: this.#unwatch.signal }
    signal?.addEventListener('abort', () => this.#stopOnAbort(), options)
  }

  /** Nobody awaits a stop an abort asked for: its failure is reported, not dropped. */
  #stopOnAbort(): void {
    this.stop().catch((error) =>
      console.error('keep: stopping on abort failed\n', error),
    )
  }

  /** Take the options, run the start hooks, index the folders (not with a build), then listen. A failure (port taken…) leaves nothing watched, and the server as in development. */
  async #start(port: number, options: ListenOptions): Promise<Listening> {
    try {
      // what the options change in every request: all checked before any is taken, set whole before the start hooks, which ask whether there is a build
      const toPublic = publicRequest(options.behind)
      const health =
        options.health === undefined ? null : new Health(options.health)
      const readAddress =
        options.clientAddress && clientAddressOf(options.clientAddress)
      const build =
        options.built === undefined ? null : await Build.read(options.built)
      const fileOf: FileOf = build
        ? (path, request) => build.locate(path, new URL(request.url).hostname)
        : (path) => this.#folders.locate(path)
      const contexts = new Contexts(this.#router, fileOf, {
        asset: build ? (path) => build.asset(path) : undefined,
        preloads: build ? (path) => build.preloads(path) : undefined,
        clientAddress: readAddress,
      })
      const flow = new RequestFlow(
        this.#router,
        this.#folders,
        contexts,
        build,
        this.#routelessRequests,
      )
      this.#listenSetup = { build, health, toPublic, contexts, flow }

      // the onStart hooks, in the order added; one that throws stops the start. Before the folders: the scripts' hook reads their mounts
      for (const startup of this.#startups) await startup()

      // without a build, check and index the static folders, and report what they can't serve
      if (!build) {
        await this.#folders.ensureExist()
        await this.#folders.start()
        await new ShadowReport(this.#router, this.#folders.mounts).print()
      }

      const running = listenWithBun(
        (request, socketAddress) => this.#answer(request, socketAddress),
        port,
        this.#idleTimeout,
      )
      console.log(`keep: listening on ${running.url}`)
      return running
    } catch (error) {
      this.#folders.stop()
      this.#listenSetup = this.#developmentSetup()
      throw error
    }
  }

  /** No build, no health check, the request as it came: how the server answers without `listen()`'s options. */
  #developmentSetup(): ListenSetup {
    const contexts = new Contexts(this.#router, (path) =>
      this.#folders.locate(path),
    )
    const flow = new RequestFlow(
      this.#router,
      this.#folders,
      contexts,
      null,
      this.#routelessRequests,
    )
    return { build: null, health: null, toPublic: (r) => r, contexts, flow }
  }

  async stop({ grace = 5000 }: StopOptions = {}): Promise<void> {
    this.#stopping = true // health says so at once, while the running requests finish
    await this.#starting?.catch(() => null) // a listen() under way finishes first
    this.#unwatch?.abort()
    this.#folders.stop()
    const running = this.#running
    const setupAtStop = this.#listenSetup
    this.#running = null
    if (running && !(await settlesWithin(running.stop(false), grace)))
      await running.stop(true)
    // the requests are over: as before listen(), unless a listen() came meanwhile and set its own
    if (this.#listenSetup === setupAtStop)
      this.#listenSetup = this.#developmentSetup()
  }

  /**
   * The middlewares and the flow, with the last line of defense: a
   * Response thrown by a middleware or hook is still an answer; anything
   * else becomes a plain 500.
   */
  async #throughMiddlewares(
    request: Request,
    socketAddress?: string,
    given: FetchOptions = {},
  ): Promise<Response> {
    try {
      const ctx = this.#listenSetup.contexts.forRequest(request, socketAddress)
      const handler = given.notFound ? this.#notFoundHandler() : this.#handler()
      return await handler({
        ...ctx,
        asset: given.asset ?? ctx.asset,
        preloads: given.preloads ?? ctx.preloads,
        images: given.images ?? ctx.images,
      })
    } catch (error) {
      if (error instanceof Response) return error
      console.error(
        'keep: a middleware or the error handler itself threw\n',
        error,
      )
      return new Response('Internal Server Error', { status: 500 })
    }
  }

  #handler(): Handler {
    return (this.#chain ??= compose(this.#middlewares, (ctx) =>
      this.#listenSetup.flow.run(ctx),
    ))
  }

  #notFoundHandler(): Handler {
    return (this.#notFoundChain ??= compose(this.#middlewares, (ctx) =>
      this.#listenSetup.flow.notFound(ctx),
    ))
  }
}

/**
 * Whether `promise` resolves within `ms`: a rejection counts as not done,
 * so the caller can still force its way. The timer never outlives it.
 */
async function settlesWithin(promise: Promise<unknown>, ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const over = new Promise<false>((done) => {
    timer = setTimeout(done, ms, false)
  })
  const done = promise.then(
    () => true,
    () => false,
  )
  const settled = await Promise.race([done, over])
  clearTimeout(timer) // neither branch can throw: both are caught above
  return settled
}

/** Bun's longest idle timeout, in seconds. */
const BUN_IDLE_LIMIT = 255

/** Nexo times are milliseconds; Bun counts whole seconds. */
function bunSeconds(ms: number): number {
  const seconds = Math.ceil(ms / 1000)
  // NaN fails the first test, Infinity the second.
  if (ms >= 0 && seconds <= BUN_IDLE_LIMIT) return seconds
  throw new RangeError(
    `keep: idleTimeout is in milliseconds, from 0 to ${BUN_IDLE_LIMIT * 1000} (Bun's limit), got ${ms}`,
  )
}

/**
 * keep's own middlewares, outermost first, each unless turned off with
 * `false`. `builtPage` says which requests a build's page answers,
 * `builtHashes` what such a page names by hash under a report-only
 * policy, `answeredRouteless` whether the flow answered a request with
 * its own answer for a path no route has.
 */
function safeguards(
  options: KeepOptions,
  {
    builtPage,
    builtHashes,
    answeredRouteless,
  }: {
    builtPage: (ctx: Context) => boolean
    builtHashes: (ctx: Context) => PageHashes | null
    answeredRouteless: (ctx: Context) => boolean
  },
): Middleware[] {
  return [
    ...(options.securityHeaders === false
      ? []
      : [
          securityHeaders(options.securityHeaders, {
            builtPage,
            builtHashes,
          }),
        ]),
    ...(options.csrf === false ? [] : [csrf(options.csrf, { builtPage })]),
    ...(options.idempotency === false
      ? []
      : [idempotency(options.idempotency ?? {}, { answeredRouteless })]),
  ]
}
