import { join } from 'node:path'
import { isNexoPath, NEXO_PREFIX } from '../../../shared/http/nexo-paths'
import type { Context } from '../../../shared/http/types'
import type { KeepRouter } from '../keep'
import { isFile } from '../static/safe-folder'
import type { StaticFolders } from '../static/static-folders'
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
    const shared = sharedPathOf(this.#served)
    if (shared) throw new Error(`keep: ${shared}`)
    for (const { entry, at, isFromHook } of this.#served) {
      const what = `scripts at "${at}" (${entry})`

      // Nexo serves its own scripts and streams there: only a hook's script (bridge's) goes there.
      if (isNexoPath(at) && !isFromHook)
        throw new Error(
          `keep: ${what} is under "${NEXO_PREFIX}", which is Nexo's own; give it another path`,
        )

      // A route written for this path would never answer; one that only matches it ('/:slug', '/*') is meant to.
      const route = router.match('GET', at)?.route
      if (route?.pattern?.path === at)
        throw new Error(
          `keep: ${what} and the route GET ${at} share a path; give one another path`,
        )

      // A file served at this path would never be.
      for (const mount of folders.mounts) {
        if (!mount.covers(at)) continue
        const file = join(mount.dir, mount.relativeOf(at))
        if (await isFile(file))
          throw new Error(
            `keep: ${what} and the static file ${file} share a path; give one another path`,
          )
      }
    }
    await Promise.all(this.#served.map((s) => this.#bundled(s).ready()))
  }
}

/**
 * Why the scripts can't all be served when two share a path — only the
 * first would ever answer, and a page names only one — or nothing. keep's
 * start and windmill's build both refuse them with it.
 */
export function sharedPathOf(
  scripts: readonly ScriptEntry[],
): string | undefined {
  for (const [index, { entry, at }] of scripts.entries()) {
    const twin = scripts.slice(0, index).find((s) => s.at === at)
    if (twin)
      return `scripts at "${at}" (${entry}) and scripts at "${at}" (${twin.entry}) share a path; give one another path`
  }
  return undefined
}

/** A `scripts` option, one entry or a list, as scripts not bundled yet. */
function servedListOf(option: ScriptOption, isFromHook: boolean): Served[] {
  const list = Array.isArray(option) ? option : [option]
  return list.map((each) => servedOf(each, isFromHook))
}

/** One `scripts` entry, not bundled yet, or a clear error for anything else. */
function servedOf(option: ScriptEntry, isFromHook: boolean): Served {
  const { entry, at } = (option ?? {}) as Partial<ScriptEntry>
  if (typeof entry === 'string' && typeof at === 'string' && at.startsWith('/'))
    return { entry, at, isFromHook, script: null }
  throw new Error(
    `keep: scripts takes { entry, at } ({ entry: './src/client.ts', at: '/app.js' }), not ${JSON.stringify(option)}`,
  )
}
