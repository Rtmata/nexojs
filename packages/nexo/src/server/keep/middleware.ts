import type { Context, Handler } from '../../shared/http/types'
import type { ScriptOption } from './scripts/app-scripts'

/**
 * A middleware is a function that wraps a handler and returns a new one.
 * Nothing more: no `next`, no registry. The same middleware works for the
 * whole server (`server.use(mw)`) or for a single route (`router.get(path, mw(handler))`).
 *
 *   const timer: Middleware = (handler) => async (ctx) => {
 *     const start = Date.now()
 *     const response = await handler(ctx)
 *     console.log(`${ctx.url.pathname} ${Date.now() - start}ms`)
 *     return response
 *   }
 */
export type Middleware = (handler: Handler) => Handler

export interface Hooks {
  /** Runs once in `listen()`, before the port opens; a throw stops the server from starting. */
  onStart?: () => void | Promise<void>
  /** Runs before the handler. Return a `Response` to answer right away and skip it. */
  onRequest?: (ctx: Context) => void | Response | Promise<void | Response>
  /** Runs after the handler with its response. Return the response to send. */
  onResponse?: (
    ctx: Context,
    response: Response,
  ) => Response | Promise<Response>
  /**
   * Browser scripts the hooks bring, one or a list, served and built as
   * the app's own `scripts` are. Their `at` may be under `/_nexo/` (Nexo's
   * own, as bridge's `/_nexo/bridge.js`), which the app's own may not. The
   * page names each one with `ctx.asset(at)`.
   */
  scripts?: ScriptOption
}

/**
 * Build a middleware from named hooks — a shortcut for the common
 * "before / after" case. It is just a `Middleware`; read it to see how.
 * `onStart` and `scripts` are not part of it: the server takes those itself.
 *
 *   server.use(hooks({
 *     onRequest: (ctx) => (ctx.url.pathname === '/health' ? new Response('ok') : undefined),
 *     onResponse: (ctx, response) => { response.headers.set('x-museum', 'GR'); return response },
 *   }))
 */
export function hooks({ onRequest, onResponse }: Hooks): Middleware {
  return (handler) => async (ctx) => {
    const early = await onRequest?.(ctx)
    if (early) return early
    const response = await handler(ctx)
    return onResponse ? onResponse(ctx, response) : response
  }
}

/**
 * Wrap a handler with middlewares. The first one is the outermost:
 * `compose([a, b], h)` is `a(b(h))`.
 */
export function compose(middlewares: Middleware[], handler: Handler): Handler {
  return middlewares.reduceRight(
    (inner, middleware) => middleware(inner),
    handler,
  )
}
