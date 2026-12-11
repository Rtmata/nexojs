/**
 * Where a balancer or a service manager asks whether this server should
 * get traffic, and what else the app wants checked:
 *
 *   health: '/health'
 *   health: { at: '/health', check: () => database.isOpen() }
 */
export type HealthOption =
  string | { at: string; check: () => boolean | Promise<boolean> }

/**
 * The health route: 200 `ok` while listening; 503 once `stop()` began, so a
 * balancer sends no new requests while the running ones finish, and while
 * the app's `check` says false or throws. Never cached.
 */
export class Health {
  private readonly at: string
  private readonly check: () => boolean | Promise<boolean>

  constructor(option: HealthOption) {
    const { at, check } =
      typeof option === 'string' ? { at: option, check: () => true } : option
    if (typeof at !== 'string' || !at.startsWith('/') || !check)
      throw new Error(
        `keep: health takes a path ('/health') or { at, check }, not ${JSON.stringify(option)}`,
      )
    this.at = at
    this.check = check
  }

  /** The answer when the request asks for health (GET or HEAD at its path), else `null`. */
  async answer(request: Request, stopping: boolean): Promise<Response | null> {
    const { method } = request
    if (method !== 'GET' && method !== 'HEAD') return null
    if (new URL(request.url).pathname !== this.at) return null
    const healthy = !stopping && (await this.passes())
    return new Response(healthy ? 'ok' : 'unavailable', {
      status: healthy ? 200 : 503,
      headers: { 'cache-control': 'no-store' },
    })
  }

  /** The app's check; one that throws is a failed check, and said in the log. */
  private async passes(): Promise<boolean> {
    try {
      return (await this.check()) === true
    } catch (error) {
      console.error('keep: the health check threw\n', error)
      return false
    }
  }
}
