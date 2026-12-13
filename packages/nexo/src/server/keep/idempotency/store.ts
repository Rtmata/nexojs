/** What keep keeps under a key: who claimed it, the request's fingerprint and, once the handler answered, its response. */
export interface Recorded {
  /** The try that claimed the key: only it may record, renew or free it. */
  owner: string
  /** Method, URL and body hashed: the same key must bring the same request. */
  fingerprint: string
  /** Null while the first request is still being answered. */
  response: RecordedResponse | null
}

export interface RecordedResponse {
  status: number
  headers: [string, string][]
  body: Uint8Array | null
}

/**
 * Where keep's idempotency keeps its recordings. One process needs nothing but memory;
 * several share one through anything with these methods (a Redis client
 * behind a small adapter). `ttl` is milliseconds from now.
 *
 * Every write but `claim` names the owner, and must change nothing when
 * the live recording under the key has another one: a try whose claim
 * ran out must not touch the claim of the try after it. With Redis, each
 * is a small script that reads the owner first, so the check and the
 * write are one step:
 *
 *   -- set; ARGV: the recording, its owner, ttl. renew: PEXPIRE KEYS[1] ARGV[3]; delete: DEL KEYS[1]
 *   local live = redis.call('GET', KEYS[1])
 *   if live and cjson.decode(live).owner == ARGV[2] then
 *     return redis.call('SET', KEYS[1], ARGV[1], 'XX', 'PX', ARGV[3])
 *   end
 */
export interface IdempotencyStore {
  /**
   * Records `key` only if no live recording has it, and says whether it
   * did. It must be one atomic step — Redis `SET key value NX PX ttl` —
   * so two tries of a request arriving together can't both win: a lookup
   * then a write leaves a gap where both see the key free.
   */
  claim(
    key: string,
    recorded: Recorded,
    ttl: number,
  ): boolean | Promise<boolean>
  get(key: string): Recorded | undefined | Promise<Recorded | undefined>
  /** Replaces the recording, for `ttl` more, only while the live one has `recorded.owner`. */
  set(key: string, recorded: Recorded, ttl: number): void | Promise<void>
  /** Gives the recording `ttl` more from now, only while the live one has `owner`: keep calls it while the handler still runs. */
  renew(key: string, owner: string, ttl: number): void | Promise<void>
  /** Frees the key, only while the live recording has `owner`. */
  delete(key: string, owner: string): void | Promise<void>
}

export interface MemoryStoreOptions {
  /**
   * The most recordings kept; 10 000 by default. Past it, the oldest
   * answered one leaves first; a claim still being answered never does
   * (there are only as many as requests running at once).
   */
  maxEntries?: number
  /** The clock, in ms; `Date.now` by default. */
  now?: () => number
}

/**
 * Recordings in memory, each gone once its time is over. Every write puts
 * its key last, so with one ttl, as keep uses, the oldest come first: the
 * dead are swept from the front on every write, up to the first live one.
 *
 *   new MemoryStore({ maxEntries: 50_000 })
 */
export class MemoryStore implements IdempotencyStore {
  private readonly entries = new Map<
    string,
    { recorded: Recorded; until: number }
  >()
  private readonly maxEntries: number
  private readonly now: () => number

  constructor(options: MemoryStoreOptions = {}) {
    this.maxEntries = options.maxEntries ?? 10_000
    this.now = options.now ?? (() => Date.now())
  }

  get(key: string): Recorded | undefined {
    const entry = this.entries.get(key)
    if (!entry) return undefined
    if (entry.until > this.now()) return entry.recorded
    this.entries.delete(key)
    return undefined
  }

  /** Atomic by being synchronous: nothing runs between the check and the write. */
  claim(key: string, recorded: Recorded, ttl: number): boolean {
    if (this.get(key)) return false
    this.write(key, recorded, ttl)
    return true
  }

  set(key: string, recorded: Recorded, ttl: number): void {
    if (this.get(key)?.owner === recorded.owner) this.write(key, recorded, ttl)
  }

  renew(key: string, owner: string, ttl: number): void {
    const live = this.get(key)
    if (live?.owner === owner) this.write(key, live, ttl)
  }

  delete(key: string, owner: string): void {
    if (this.get(key)?.owner === owner) this.entries.delete(key)
  }

  private write(key: string, recorded: Recorded, ttl: number): void {
    const now = this.now()

    // the dead, from the front: with one ttl, the first live one ends them
    for (const [old, entry] of this.entries) {
      if (entry.until > now) break
      this.entries.delete(old)
    }

    // deleted first, so the key goes last: the Map's order stays the order of expiry
    this.entries.delete(key)
    this.entries.set(key, { recorded, until: now + ttl })

    // past the cap, the oldest answered leave; claims still being answered stay
    for (const [old, entry] of this.entries) {
      if (this.entries.size <= this.maxEntries) break
      if (entry.recorded.response) this.entries.delete(old)
    }
  }
}
