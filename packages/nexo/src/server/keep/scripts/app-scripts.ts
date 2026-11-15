import { join } from 'node:path'
import type { Context } from '../../../shared/http/types'
import type { KeepRouter } from '../keep'
import { isFile } from '../static/safe-file'
import type { StaticFolders } from '../static/static-folders'
import { ClientScript } from './client-script'

/** One browser script of the app: the file it starts from, and the exact URL path it is served at. */
export interface ScriptEntry {
  entry: string
  at: string
}

export type ScriptOption = ScriptEntry | readonly ScriptEntry[]

/** Every path under it is Nexo's own (bridge's script, witness, terminal). */
const NEXO_PREFIX = '/_nexo/'

/** One script, ready to answer at its path. */
interface Served {
  entry: string
  at: string
  script: ClientScript
}

/**
 * The app's browser scripts, each bundled once when keep is created and
 * answered before the router, at exactly its path.
 */
export class AppScripts {
  private readonly served: readonly Served[]

  constructor(option: ScriptOption | undefined) {
    const list =
      option === undefined ? [] : Array.isArray(option) ? option : [option]
    this.served = list.map(servedOf)
  }

  /** The script at this exact path (GET and HEAD), or nothing: the request goes on. */
  handle(ctx: Context): Promise<Response> | undefined {
    const { method } = ctx.request
    if (method !== 'GET' && method !== 'HEAD') return undefined
    const found = this.served.find((s) => s.at === ctx.url.pathname)
    return found?.script.handle(ctx.request)
  }

  /**
   * Throws when a script's path is also written somewhere else — another
   * script, Nexo's own prefix, a route for that exact path, a static file —
   * then waits for every bundle, so a broken one stops the start.
   */
  async start(router: KeepRouter, folders: StaticFolders): Promise<void> {
    for (const [index, { entry, at }] of this.served.entries()) {
      const what = `scripts at "${at}" (${entry})`

      // Two scripts at one path: only the first would ever answer.
      const twin = this.served.slice(0, index).find((s) => s.at === at)
      if (twin)
        throw new Error(
          `keep: ${what} and scripts at "${at}" (${twin.entry}) share a path; give one another path`,
        )

      // Nexo serves its own scripts and streams there.
      if (at.startsWith(NEXO_PREFIX) || at === NEXO_PREFIX.slice(0, -1))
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
    await Promise.all(this.served.map((s) => s.script.ready()))
  }
}

/** One `scripts` entry, its bundle started, or a clear error for anything else. */
function servedOf(option: ScriptEntry): Served {
  const { entry, at } = (option ?? {}) as Partial<ScriptEntry>
  if (typeof entry === 'string' && typeof at === 'string' && at.startsWith('/'))
    return { entry, at, script: new ClientScript(entry) }
  throw new Error(
    `keep: scripts takes { entry, at } ({ entry: './src/client.ts', at: '/app.js' }), not ${JSON.stringify(option)}`,
  )
}
