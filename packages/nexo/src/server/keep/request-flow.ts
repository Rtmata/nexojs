import type { Context } from '../../shared/http/types'
import type { Build } from './built/build'
import type { Contexts } from './contexts'
import type { KeepRouter } from './keep'
import type { StaticFolders } from './static/static-folders'

/** A request on its way: the context so far, updated when a route answers. */
interface Visit {
  ctx: Context
  /** GET for HEAD requests: they're answered by the GET route, body dropped later. */
  method: string
}

/** One step of the flow: an answer, or `null` to let the next step try. */
interface Step {
  answer(visit: Visit): Response | null | Promise<Response | null>
  /** Its answer is the flow's own for a path no route has (a 404, a 405, the trailing-slash redirect): it changed nothing. */
  readonly routeless?: true
}

/**
 * What happens to every request, in order (pattern: chain of responsibility):
 *   1. a trailing slash is redirected away (301; 308 for other methods)
 *   2. with a build, a file from its public folder (GET and HEAD only)
 *   3. the router's most specific route answers
 *   4. otherwise, without a build, a file from the static folders (GET and
 *      HEAD only; the build holds them)
 *   5. otherwise, 405 if the path exists for other methods
 *   6. otherwise, the router's 404
 * A `Response` thrown along the way is the answer; anything else thrown goes
 * to the router's error handler, with the context of the route that failed.
 */
export class RequestFlow {
  readonly #router: KeepRouter
  /** Requests whose last pass through a flow was answered by a routeless step (one set for the server, shared by every flow it makes): idempotency never records them. */
  readonly #routelessRequests: WeakSet<Request>
  readonly #steps: readonly Step[]

  constructor(
    router: KeepRouter,
    folders: StaticFolders,
    contexts: Contexts,
    build: Build | null,
    routelessRequests: WeakSet<Request>,
  ) {
    this.#router = router
    this.#routelessRequests = routelessRequests
    this.#steps = [
      new TrailingSlash(),
      ...(build ? [new BuiltStep(build)] : []),
      new RouteStep(router, contexts),
      ...(build ? [] : [new StaticStep(folders)]),
      new MethodNotAllowed(router),
      new NotFound(router),
    ]
  }

  async run(ctx: Context): Promise<Response> {
    this.#routelessRequests.delete(ctx.request) // the last pass through the flow decides: a middleware may send the same request again, past a 404, to a route
    const visit = {
      ctx,
      method: ctx.request.method === 'HEAD' ? 'GET' : ctx.request.method,
    }
    try {
      return await this.#walk(visit)
    } catch (error) {
      return this.#failed(error, visit)
    }
  }

  /** The router's not-found page for this request, in its language, whatever route the path matches: what a build writes as `404.html`. */
  async notFound(ctx: Context): Promise<Response> {
    const visit = { ctx, method: ctx.request.method }
    try {
      return await this.#router.notFoundHandler(ctx)
    } catch (error) {
      return this.#failed(error, visit)
    }
  }

  async #walk(visit: Visit): Promise<Response> {
    for (const step of this.#steps) {
      const response = await step.answer(visit)
      if (!response) continue
      if (step.routeless) this.#routelessRequests.add(visit.ctx.request)
      return response
    }
    throw new Error('keep: no step answered') // NotFound always answers
  }

  /**
   * A thrown Response is an answer, not a failure: a helper deep inside a
   * loader can `throw router.notFoundHandler(ctx)` to end the request.
   */
  #failed(error: unknown, visit: Visit): Response | Promise<Response> {
    if (error instanceof Response) return error
    const { request, url } = visit.ctx
    console.error(
      `keep: error while handling ${request.method} ${url.pathname}\n`,
      error,
    )
    return this.#router.errorHandler({ ...visit.ctx, error })
  }
}

class TrailingSlash implements Step {
  readonly routeless = true
  answer(visit: Visit): Response | null {
    const { ctx } = visit
    const { pathname } = ctx.url
    if (pathname === '/' || !pathname.endsWith('/')) return null
    const target = new URL(ctx.url)
    target.pathname = pathname.replace(/\/+$/, '') || '/'
    // 308 keeps the method and body: a POST to /x/ must not become a GET.
    return Response.redirect(target, visit.method === 'GET' ? 301 : 308)
  }
}

/** The route answers with the route's language, so an error page gets it too. */
class RouteStep implements Step {
  readonly #router: KeepRouter
  readonly #contexts: Contexts

  constructor(router: KeepRouter, contexts: Contexts) {
    this.#router = router
    this.#contexts = contexts
  }

  answer(visit: Visit): Response | Promise<Response> | null {
    const { ctx } = visit
    const found = this.#router.match(visit.method, ctx.url.pathname, ctx.lang)
    if (!found) return null
    const lang = found.route.lang ?? ctx.lang
    const link = lang === ctx.lang ? ctx.link : this.#contexts.link(lang)
    visit.ctx = { ...ctx, params: found.params, lang, link }
    return found.route.handler(visit.ctx)
  }
}

/** The build's files answer before the router: they are what the routes rendered, or files no route has. */
class BuiltStep implements Step {
  readonly #build: Build

  constructor(build: Build) {
    this.#build = build
  }

  answer({ ctx, method }: Visit): Promise<Response | null> | null {
    if (method !== 'GET') return null
    return this.#build.serve(ctx.url, ctx.request.headers)
  }
}

class StaticStep implements Step {
  readonly #folders: StaticFolders

  constructor(folders: StaticFolders) {
    this.#folders = folders
  }

  answer({ ctx, method }: Visit): Promise<Response | null> | null {
    if (method !== 'GET') return null
    return this.#folders.serve(ctx.url.pathname, ctx.request.headers)
  }
}

class MethodNotAllowed implements Step {
  readonly #router: KeepRouter
  readonly routeless = true
  constructor(router: KeepRouter) {
    this.#router = router
  }

  answer({ ctx }: Visit): Response | null {
    const allowed = new Set(this.#router.allowed(ctx.url.pathname))
    if (allowed.size === 0) return null
    if (allowed.has('GET')) allowed.add('HEAD')
    return new Response('Method Not Allowed', {
      status: 405,
      headers: { allow: [...allowed].join(', ') },
    })
  }
}

class NotFound implements Step {
  readonly #router: KeepRouter
  readonly routeless = true
  constructor(router: KeepRouter) {
    this.#router = router
  }

  answer({ ctx }: Visit): Response | Promise<Response> {
    return this.#router.notFoundHandler(ctx)
  }
}
