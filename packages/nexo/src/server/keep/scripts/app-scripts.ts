import { isNexoPath, NEXO_PREFIX } from '../../../shared/http/nexo-paths'
import type { Context } from '../../../shared/http/types'
import type { KeepRouter } from '../keep'
import type { StaticFolders } from '../static/static-folders'
import { samePathProblem } from '../../scripts/script-paths'
import { ClientScript } from './client-script'

/** One browser script of the app: the file it starts from, and the exact URL path it is served at. */
export interface ScriptEntry {
  entry: string
  at: string
}

export type ScriptOption = ScriptEntry | readonly ScriptEntry[]

/** One script and the path it answers at; bundled the first time it is needed. */
interface Served {
  entry: string
  at: string
  /** Brought by a hook (`server.use({ scripts })`): Nexo's own may be under `/_nexo/`. */
  isFromHook: boolean
  script: ClientScript | null
}

/**
 * The app's browser scripts and its hooks', each bundled once — when the
 * server starts, or at the first request for it — and answered before the
 * router, at exactly its path. With a build, none of this: keep serves the
 * scripts the build bundled from its public folder, and bundles nothing.
 */
export class AppScripts {
  readonly #publicEnv?: Readonly<Record<string, string>>
  readonly #served: Served[]

  /** `publicEnv`: written into every bundle as `__nexoPublicEnv` (see `bundleForBrowser`). */
  constructor(
    option: ScriptOption | undefined,
    publicEnv?: Readonly<Record<string, string>>,
  ) {
    this.#publicEnv = publicEnv
    this.#served = option === undefined ? [] : servedListOf(option, false)
  }

  /** A hook's scripts, after the app's own. */
  addFromHook(option: ScriptOption): void {
    this.#served.push(...servedListOf(option, true))
  }

  /** Each script's entry file and path, as given: what a build bundles. */
  get entries(): readonly ScriptEntry[] {
    return this.#served.map(({ entry, at }) => ({ entry, at }))
  }

  /** The script at this exact path (GET and HEAD), or nothing: the request goes on. */
  handle(ctx: Context): Promise<Response> | undefined {
    const { method } = ctx.request
    if (method !== 'GET' && method !== 'HEAD') return undefined
    const found = this.#served.find((s) => s.at === ctx.url.pathname)
    return found && this.#bundled(found).handle(ctx.request)
  }

  /** The script's bundle, started the first time it is asked for. */
  #bundled(served: Served): ClientScript {
    const publicEnv = this.#publicEnv
    return (served.script ??= new ClientScript(served.entry, { publicEnv }))
  }

  /**
   * Throws when a script's path is also written somewhere else — another
   * script, Nexo's own prefix, a route for that exact path, a static file —
   * then waits for every bundle, so a broken one stops the start.
   */
  async start(router: KeepRouter, folders: StaticFolders): Promise<void> {
    const problem = samePathProblem(this.#served)
    if (problem) throw new Error(`keep: ${problem}`)
    for (const { entry, at, isFromHook } of this.#served) {
      const what = `scripts at "${at}" (${entry})`

      // Nexo serves its own scripts and streams there: only a hook's script (bridge's) goes there.
      if (isNexoPath(at) && !isFromHook)
        throw new Error(
          `keep: ${what} is under "${NEXO_PREFIX}", which is Nexo's own; give it another path`,
        )

      // A route written for this path (it takes no params from it) would never answer; one that only
      // matches it ('/:slug', '/*') is meant to. The router reads `at` decoded: '/café.js' is written for '/caf%C3%A9.js'.
      const match = router.match('GET', at)
      if (match?.route.pattern && Object.keys(match.params).length === 0)
        throw new Error(
          `keep: ${what} and the route GET ${match.route.pattern.path} share a path; give one another path`,
        )

      // A file served at this path would never be.
      const file = await folders.locate(at)
      if (file)
        throw new Error(
          `keep: ${what} and the static file ${file} share a path; give one another path`,
        )
    }
    await Promise.all(this.#served.map((s) => this.#bundled(s).ready()))
  }
}

/** A `scripts` option, one entry or a list, as scripts not bundled yet. */
function servedListOf(option: ScriptOption, isFromHook: boolean): Served[] {
  const list: readonly ScriptEntry[] = Array.isArray(option) ? option : [option]
  return list.map((each) => servedOf(each, isFromHook))
}

/** One `scripts` entry, not bundled yet, or a clear error for anything else. */
function servedOf(given: unknown, isFromHook: boolean): Served {
  const { entry, at } = (given ?? {}) as { entry?: unknown; at?: unknown }
  // A path on this server: one that names another host ('//host/…', '/\host/…') is not.
  const url =
    typeof at === 'string' && at.startsWith('/')
      ? URL.parse(at, THIS_SERVER)
      : null
  if (
    typeof entry === 'string' &&
    typeof at === 'string' &&
    url?.origin === THIS_SERVER
  ) {
    // `at` is compared with the request's pathname, which the browser sends
    // encoded, without dot segments, a query or a hash. A trailing slash
    // (but the root's) keep redirects away for routes and static files.
    const pathToWrite = url.pathname.replace(/\/+$/, '') || '/'
    if (url.pathname !== at)
      throw new Error(
        `keep: scripts at "${at}" is not a path as the browser sends it; it sends "${url.pathname}", so write at: '${pathToWrite}'`,
      )
    if (at !== '/' && at.endsWith('/'))
      throw new Error(
        `keep: scripts at "${at}" ends in a slash; keep redirects such paths away for routes and static files, so write at: '${pathToWrite}'`,
      )
    return { entry, at, isFromHook, script: null }
  }
  throw new Error(
    `keep: scripts takes { entry, at } ({ entry: './src/client.ts', at: '/app.js' }), not ${JSON.stringify(given)}`,
  )
}

/** The base `at` is read against: a reserved name (`.invalid`) no `at` can mean by chance. */
const THIS_SERVER = 'http://nexo.invalid'
