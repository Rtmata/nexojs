import { join } from 'node:path'
import { isNexoPath, NEXO_PREFIX } from '../../../shared/http/nexo-paths'
import type { KeepRouter } from '../keep'
import { FolderWalker } from './folder-index'
import { isFile } from './safe-folder'
import type { Mount } from './static-folders'

/**
 * The startup report on static folders: files that can never be served because a route — or another folder that
 * answers first — owns their URL, and files under Nexo's own paths, which bridge, witness or terminal answer when used. It only warns: it never stops the server.
 */
export class ShadowReport {
  readonly #router: KeepRouter
  readonly #mounts: readonly Mount[]

  constructor(router: KeepRouter, mounts: readonly Mount[]) {
    this.#router = router
    this.#mounts = mounts
  }

  async print(): Promise<void> {
    // each mount's files, read once
    const filesOf = new Map<Mount, Set<string>>()
    for (const mount of this.#mounts)
      filesOf.set(mount, new Set(await filesIn(mount)))

    // each file whose URL something else answers first
    const lines: string[] = []
    for (const mount of this.#mounts)
      for (const relative of filesOf.get(mount)!) {
        const pathname = (mount.at === '/' ? '' : mount.at) + '/' + relative
        const cause = await this.#ownerOf(pathname, mount, filesOf)
        if (cause)
          lines.push(
            `    ${join(mount.dir, relative)}  →  ${encoded(pathname)}  (${cause})`,
          )
      }
    if (lines.length > 0) console.warn(warning(lines))
  }

  /**
   * What answers this (decoded) pathname before `mount` does, if anything.
   * The router reads URLs, so it gets the encoded one.
   */
  async #ownerOf(
    pathname: string,
    mount: Mount,
    filesOf: ReadonlyMap<Mount, ReadonlySet<string>>,
  ): Promise<string | undefined> {
    if (isNexoPath(pathname))
      return `${NEXO_PREFIX} is Nexo's own: bridge, witness or terminal answer there first when used`
    const route = this.#router.match('GET', encoded(pathname))
    if (route) return `route: GET ${route.route.pattern?.path ?? '?'}`
    for (const earlier of this.#mounts.slice(0, this.#mounts.indexOf(mount))) {
      if (!earlier.covers(pathname)) continue
      const relative = earlier.relativeOf(pathname)
      // from the index, or, for an unindexed mount, from the disk itself
      const has = earlier.index.watched
        ? filesOf.get(earlier)!.has(relative)
        : await isFile(join(earlier.dir, relative))
      if (has) return `static: ${earlier.dir} at ${earlier.at}`
    }
    return undefined
  }
}

/** The URL path of a file path: `/100%.png` is served at `/100%25.png`. */
function encoded(relative: string): string {
  return relative.split('/').map(encodeURIComponent).join('/')
}

/**
 * The files the mount's index knows, or a fresh walk when it knows none.
 * An unindexed mount (`watch: false`) is not walked: its files are
 * never read as a list, so nothing is said about them.
 */
async function filesIn(mount: Mount): Promise<readonly string[]> {
  if (!mount.index.watched) return []
  if (mount.index.known.length > 0) return mount.index.known
  const walk = await new FolderWalker(mount.dir).walk()
  return walk ? [...walk.files.values()] : []
}

function warning(lines: string[]): string {
  const count =
    lines.length === 1 ? '1 static file is' : `${lines.length} static files are`
  return `⚠ keep: ${count} shadowed: what answers their URL first is in parentheses:\n${lines.join('\n')}`
}
