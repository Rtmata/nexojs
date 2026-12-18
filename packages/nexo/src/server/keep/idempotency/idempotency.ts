import type { Context, Handler } from '../../../shared/http/types'
import { TokenCookie } from '../csrf/cookie'
import type { Middleware } from '../middleware'
import { hex, mint } from '../random'
import { fingerprintOf, recordingOf, replay } from './recording'
import { MemoryStore, type IdempotencyStore, type Recorded } from './store'
import { SAFE_METHODS } from '../safe-methods'
import { KEY_HEADER } from './vocabulary'

export interface IdempotencyOptions {
  /** Milliseconds a recording is kept; an hour (`60 * 60 * 1000`) by default: a retry comes within seconds, a reload within minutes. */
  ttl?: number
  /** Where recordings live; memory by default, which one process is enough for. */
  store?: IdempotencyStore
  /**
   * Whose a key is: two clients that send the same key never share an
   * answer. By default keep's csrf cookie, else the `Authorization`
   * header. With neither (`null`) the key is everyone's, and a recorded
   * `Set-Cookie` is never played again: it would hand one client's cookie
   * to another. keep hands out its csrf cookie only to a browser whose
   * page read `ctx.csrf.token`: an app that never does (it relies on
   * `Origin` alone) and sends no `Authorization` has every key shared, its
   * cookies left out of every replay — a lost login answer replayed comes
   * without its session.
   *
   *   scope: (ctx) => ctx.request.headers.get('x-user-id')
   */
  scope?: (ctx: Context) => string | null
}

/**
 * A request sent twice is answered once. A client that may have to send
 * a request again (bridge, when no response came back) puts the same
 * `Idempotency-Key` on every try; keep records the first answer under
 * it and plays it again for the rest, so a lost response never means a
 * second order. The same key with another request is refused (422), and
 * while the first is still being answered, so is a second (409). Requests
 * without the header pass as they are: nothing to turn off. `routed` says
 * whether a route answers the request: without one, the 404, 405 or 308
 * the flow answers changes nothing, so it is never recorded; an answer
 * from a hook or a middleware, with no route behind it, is.
 *
 *   keep({ router })                               // memory, an hour
 *   keep({ router, idempotency: { ttl: 24 * 60 * 60 * 1000, store: redisStore } })
 */
export function idempotency(
  options: IdempotencyOptions,
  { routed }: { routed: (ctx: Context) => boolean },
): Middleware {
  const answers = new KeyedAnswers(options, routed)
  return (handler) => (ctx) => answers.answer(ctx, handler)
}

/** What the request flow answers a path no route has: not found, method not allowed, the trailing-slash redirect. */
const UNROUTED_STATUSES = new Set([404, 405, 308])

/** The longest wait a timer takes (2^31 - 1 ms, about 24.8 days); a longer one fires at once. */
const LONGEST_TIMER_MS = 2 ** 31 - 1

/** One key at a time: looked up, refused, replayed or recorded. */
class KeyedAnswers {
  private readonly store: IdempotencyStore
  private readonly ttl: number
  private readonly scope: (ctx: Context) => string | null

  constructor(
    options: IdempotencyOptions,
    private readonly routed: (ctx: Context) => boolean,
  ) {
    this.store = options.store ?? new MemoryStore()
    this.ttl = options.ttl ?? 60 * 60 * 1000
    if (!Number.isFinite(this.ttl) || this.ttl <= 0)
      throw new Error(
        `keep: idempotency: ttl takes a number of milliseconds above 0, not ${this.ttl}`,
      )
    this.scope = options.scope ?? clientOf
  }

  async answer(ctx: Context, handler: Handler): Promise<Response> {
    const key = ctx.request.headers.get(KEY_HEADER)
    if (!key || SAFE_METHODS.has(ctx.request.method)) return handler(ctx)
    // a key with a client and one without live apart: no key a client sends can be written as another client's
    const client = this.scope(ctx)
    const storeKey =
      client === null
        ? `anonymous:${key}`
        : `scoped:${await digest(client)}:${key}`
    const fingerprint = await fingerprintOf(ctx.request)
    const claim = { owner: mint(), fingerprint, response: null }
    if (await this.store.claim(storeKey, claim, this.ttl))
      return this.first(
        { key, storeKey, claim, scoped: client !== null },
        ctx,
        handler,
      )
    // Another try holds the key. If it expired between claim and get, treat it as still running (409).
    return this.again((await this.store.get(storeKey)) ?? claim, fingerprint)
  }

  /** A key seen before: the same request gets the recording, another is a mistake, one still running must wait. */
  private again(known: Recorded, fingerprint: string): Response {
    if (known.fingerprint !== fingerprint)
      return refused(422, 'another request')
    if (!known.response)
      return refused(409, 'the first is still being answered')
    return replay(known.response)
  }

  /**
   * The handler's answer, recorded under the key, its claim renewed every
   * half ttl while the handler runs (a hung one keeps the key until the
   * process ends). A throw, a server error (5xx: a retry should run
   * again), a stream of events (it may never end) or an answer too big to
   * keep frees the key.
   */
  private async first(
    { key, storeKey, claim, scoped }: Claimed,
    ctx: Context,
    handler: Handler,
  ): Promise<Response> {
    const { owner, fingerprint } = claim
    const started = Date.now()
    const renewal = setInterval(
      async () => {
        try {
          await this.store.renew(storeKey, owner, this.ttl)
        } catch (error) {
          console.error(
            `idempotency: can't renew the claim on key "${key}"; once its ttl ends a retry would run again\n`,
            error,
          )
        }
      },
      Math.min(this.ttl / 2, LONGEST_TIMER_MS),
    )
    try {
      const response = await handler(ctx)
      const took = Date.now() - started
      if (took > this.ttl)
        console.warn(
          `idempotency: the answer to key "${key}" took ${took} ms, longer than ttl (${this.ttl} ms); raise ttl: a retry can come as late as the answer`,
        )

      // a server error, a stream of events, or what the flow answers a path no route has (nothing changed) is sent as it is, the key freed
      const unrouted =
        !this.routed(ctx) && UNROUTED_STATUSES.has(response.status)
      if (response.status >= 500 || isEventStream(response) || unrouted) {
        await this.free(key, storeKey, owner)
        return response
      }

      // read and kept; one too big to keep is sent all the same, the key freed
      const { sent, kept } = await recordingOf(response)
      if (!kept) {
        console.warn(
          `idempotency: the answer to key "${key}" is too big to keep; a retry would run again`,
        )
        await this.free(key, storeKey, owner)
        return sent
      }
      // a key that is everyone's never hands one client's cookie to another
      if (!scoped)
        kept.headers = kept.headers.filter(
          ([name]) => name.toLowerCase() !== 'set-cookie',
        )
      // awaited inside the try, so a store failing here frees the key in the catch
      await this.store.set(
        storeKey,
        { owner, fingerprint, response: kept },
        this.ttl,
      )
      return sent
    } catch (error) {
      await this.free(key, storeKey, owner)
      throw error
    } finally {
      clearInterval(renewal)
    }
  }

  /**
   * Frees the key for a retry. A store failing here is logged with the
   * key, never thrown: the error or the answer that led here is what
   * matters. The key then stays taken (409) until its ttl ends.
   */
  private async free(key: string, storeKey: string, owner: string) {
    try {
      await this.store.delete(storeKey, owner)
    } catch (error) {
      console.error(
        `idempotency: can't free key "${key}"; retries get 409 until its ttl ends\n`,
        error,
      )
    }
  }
}

/** A claim this try won: the key as the client sent it, the key in the store, and whether a client was told apart. */
interface Claimed {
  key: string
  storeKey: string
  claim: Recorded
  scoped: boolean
}

/** keep's csrf cookie, else the `Authorization` header: what tells one client from another without asking the app. */
function clientOf(ctx: Context): string | null {
  return (
    TokenCookie.for(ctx.url).read(ctx.request) ??
    ctx.request.headers.get('authorization')
  )
}

/** A client's identity as stored: hashed, so a store never holds a cookie or a credential. */
async function digest(client: string): Promise<string> {
  const bytes = new TextEncoder().encode(client)
  return hex(await crypto.subtle.digest('SHA-256', bytes))
}

function isEventStream(response: Response): boolean {
  const type = response.headers.get('content-type')?.split(';')[0]?.trim()
  return type === 'text/event-stream'
}

function refused(status: number, why: string): Response {
  return new Response(
    `idempotency: this Idempotency-Key was already used for ${why}`,
    { status },
  )
}
