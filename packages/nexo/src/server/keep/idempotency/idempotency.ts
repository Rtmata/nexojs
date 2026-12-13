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
   * to another.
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
 * whether a route answers the request: a 404 or a 405 changes nothing, so
 * it is never recorded.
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
    this.scope = options.scope ?? clientOf
  }

  async answer(ctx: Context, handler: Handler): Promise<Response> {
    const key = ctx.request.headers.get(KEY_HEADER)
    if (!key || SAFE_METHODS.has(ctx.request.method) || !this.routed(ctx))
      return handler(ctx)
    const client = this.scope(ctx)
    const stored = client === null ? key : `${await digest(client)}:${key}`
    const fingerprint = await fingerprintOf(ctx.request)
    const claim = { owner: mint(), fingerprint, response: null }
    if (await this.store.claim(stored, claim, this.ttl))
      return this.first(
        { key, stored, claim, scoped: client !== null },
        ctx,
        handler,
      )
    // Another try holds the key. If it expired between claim and get, treat it as still running (409).
    return this.again((await this.store.get(stored)) ?? claim, fingerprint)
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
    { key, stored, claim, scoped }: Claimed,
    ctx: Context,
    handler: Handler,
  ): Promise<Response> {
    const { owner, fingerprint } = claim
    const started = Date.now()
    const renewal = setInterval(async () => {
      try {
        await this.store.renew(stored, owner, this.ttl)
      } catch (error) {
        console.error(
          `idempotency: can't renew the claim on key "${key}"; once its ttl ends a retry would run again\n`,
          error,
        )
      }
    }, this.ttl / 2)
    try {
      const response = await handler(ctx)
      const took = Date.now() - started
      if (took > this.ttl)
        console.warn(
          `idempotency: the answer to key "${key}" took ${took} ms, longer than ttl (${this.ttl} ms); raise ttl: a retry can come as late as the answer`,
        )

      // a server error or a stream of events is sent as it is, the key freed
      if (response.status >= 500 || isEventStream(response)) {
        await this.free(key, stored, owner)
        return response
      }

      // read and kept; one too big to keep is sent all the same, the key freed
      const { sent, kept } = await recordingOf(response)
      if (!kept) {
        console.warn(
          `idempotency: the answer to key "${key}" is too big to keep; a retry would run again`,
        )
        await this.free(key, stored, owner)
        return sent
      }
      // a key that is everyone's never hands one client's cookie to another
      if (!scoped)
        kept.headers = kept.headers.filter(
          ([name]) => name.toLowerCase() !== 'set-cookie',
        )
      // awaited inside the try, so a store failing here frees the key in the catch
      await this.store.set(
        stored,
        { owner, fingerprint, response: kept },
        this.ttl,
      )
      return sent
    } catch (error) {
      await this.free(key, stored, owner)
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
  private async free(key: string, stored: string, owner: string) {
    try {
      await this.store.delete(stored, owner)
    } catch (error) {
      console.error(
        `idempotency: can't free key "${key}"; retries get 409 until its ttl ends\n`,
        error,
      )
    }
  }
}

/** A claim this try won: the key as the client sent it, as stored, and whether a client was told apart. */
interface Claimed {
  key: string
  stored: string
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
