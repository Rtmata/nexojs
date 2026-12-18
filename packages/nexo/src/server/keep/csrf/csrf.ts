import type { Context, Handler } from '../../../shared/http/types'
import type { Middleware } from '../middleware'
import { mint } from '../random'
import { TokenCookie } from './cookie'
import {
  FetchSite,
  IssuedToken,
  OriginHeader,
  type Proof,
  type Verdict,
} from './proofs'
import { SAFE_METHODS } from '../safe-methods'

export interface CsrfOptions {
  /** Origins whose requests count as this site's: `['https://admin.museo.mx']`. */
  trusted?: readonly string[]
  /** Paths that are never judged: a path as written, or a prefix ending in `/` (`'/api/'`). */
  except?: readonly string[]
  /** A request nobody can vouch for is refused; by default it passes (curl, tests, servers). */
  strict?: boolean
}

/**
 * Is this request from here? Asked once of every request that changes
 * something (not GET, HEAD, OPTIONS), and answered by the first proof that
 * can speak: the browser's `Sec-Fetch-Site`, then its `Origin`, then a
 * token this site issued. One verdict: a request from outside gets a 403
 * before any handler runs. Every request, safe or not, gets a token in
 * `ctx.csrf.token` for its forms; a browser without one is given it in a
 * cookie with the response, only when the handler read the token (a file,
 * or a page without a form, sets no cookie: a CDN keeps no answer that
 * sets one), and never when a build rendered the page ahead of time
 * (`builtPage`): that page is the same for every visitor. keep turns this
 * on by itself:
 *
 *   keep({ router })                                      // on
 *   keep({ router, csrf: false })                        // off
 *   keep({ router, csrf: { except: ['/api/'], strict: true } })
 */
export function csrf(
  options: CsrfOptions = {},
  { builtPage }: { builtPage: (ctx: Context) => boolean },
): Middleware {
  const judge = new Judge(options)
  return (handler) => (ctx) => judge.guard(ctx, handler, builtPage(ctx))
}

/** The three proofs and the exemptions, applied to one request at a time. */
class Judge {
  readonly #proofs: readonly Proof[]
  readonly #except: readonly string[]
  readonly #whenSilent: Verdict

  constructor(options: CsrfOptions) {
    const trusted = new Set((options.trusted ?? []).map(originOf))
    this.#proofs = [
      new FetchSite(trusted),
      new OriginHeader(trusted),
      new IssuedToken(),
    ]
    this.#except = options.except ?? []
    this.#whenSilent = options.strict ? 'outside' : 'here'
  }

  async guard(
    ctx: Context,
    handler: Handler,
    builtPage: boolean,
  ): Promise<Response> {
    const token = RequestToken.for(ctx.request)
    if (await this.#refuses(ctx, token.value)) return refused()
    const response = await handler({ ...ctx, csrf: token.forHandler() })
    return builtPage ? response : token.withCookie(response)
  }

  async #refuses(ctx: Context, token: string): Promise<boolean> {
    if (SAFE_METHODS.has(ctx.request.method)) return false
    if (this.#exempt(ctx.url.pathname)) return false
    return (await this.#verdict(ctx.request, token)) === 'outside'
  }

  #exempt(pathname: string): boolean {
    return this.#except.some((path) =>
      path.endsWith('/') ? pathname.startsWith(path) : pathname === path,
    )
  }

  /** The first proof with something to say decides; silence falls to the `strict` knob. */
  async #verdict(request: Request, token: string): Promise<Verdict> {
    for (const proof of this.#proofs) {
      const verdict = await proof.judge(request, token)
      if (verdict) return verdict
    }
    return this.#whenSilent
  }
}

/**
 * The token of one request: the cookie's, or a fresh one the response
 * hands out, only if the handler read it (as Django's `get_token`).
 */
class RequestToken {
  readonly #cookie: TokenCookie
  readonly #fresh: boolean
  #wasRead = false

  private constructor(
    readonly value: string,
    cookie: TokenCookie,
    fresh: boolean,
  ) {
    this.#cookie = cookie
    this.#fresh = fresh
  }

  static for(request: Request): RequestToken {
    const cookie = TokenCookie.for(new URL(request.url))
    const brought = cookie.read(request)
    return new RequestToken(brought ?? mint(), cookie, brought === null)
  }

  /** `ctx.csrf`: reading its `token` is what asks for the cookie. */
  forHandler(): { readonly token: string } {
    const requestToken = this
    return {
      get token() {
        requestToken.#wasRead = true
        return requestToken.value
      },
    }
  }

  /**
   * The response with the cookie, when the request had none and the
   * handler read the token; next to any cookie the handler set (a copy,
   * since some responses, a redirect, come with their headers sealed).
   */
  withCookie(response: Response): Response {
    if (!this.#fresh || !this.#wasRead) return response
    const copy = new Response(response.body, response)
    copy.headers.append('set-cookie', this.#cookie.write(this.value))
    return copy
  }
}

function refused(): Response {
  return new Response('csrf: this request did not come from this site', {
    status: 403,
  })
}

/** A trusted origin as the browser would send it; anything else is a setup mistake, reported at once. */
function originOf(given: string): string {
  try {
    return new URL(given).origin
  } catch {
    throw new Error(`csrf: trusted origin "${given}" is not a URL`)
  }
}
