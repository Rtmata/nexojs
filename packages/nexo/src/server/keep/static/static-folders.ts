import { decodedSegments } from '../../../shared/url/decode'
import { FolderIndex, isFolder } from './folder-index'
import type { CacheOption } from '../../http/cache-control'
import { ensureCacheOption } from './freshness'
import { SafeFolder } from './safe-folder'

/** A folder, the URL path it's served under, and how long browsers may keep its files. */
export interface StaticMount {
  dir: string
  at: string
  /** Unset: ask every time (a 304 when unchanged). `'immutable'` for content-hashed names. See `CacheOption`. */
  cache?: CacheOption
  /** `false` for a folder whose files never change while the server runs: no index, no watcher, every request asks the disk — a must above tens of thousands of files. The shadow report skips it. */
  watch?: boolean
}

export type StaticOption =
  string | StaticMount | readonly (string | StaticMount)[]

/** One static folder served under a URL path, with the index of its files. */
export class Mount {
  /** Normalized: '/', or '/covers' (no trailing slash). */
  readonly at: string
  readonly index: FolderIndex
  private warned = false
  private readonly files: SafeFolder

  constructor(
    readonly dir: string,
    at: string,
    /** How long browsers may keep its files; a build carries it over. */
    readonly cache?: CacheOption,
    watch = true,
  ) {
    this.at = '/' + at.replace(/^\/+|\/+$/g, '')
    this.index = new FolderIndex(dir, watch)
    this.files = new SafeFolder(dir, cache)
  }

  /** Whether this mount's path holds the pathname. */
  covers(pathname: string): boolean {
    return (
      this.at === '/' ||
      pathname === this.at ||
      pathname.startsWith(this.at + '/')
    )
  }

  /** The pathname inside the folder: '/covers/nes.png' → 'nes.png'. */
  relativeOf(pathname: string): string {
    return pathname.slice(this.at === '/' ? 1 : this.at.length + 1)
  }

  /**
   * The file for a (decoded) pathname, or `null`. A file the index knows is
   * missing skips the disk; any other is checked on disk before it's served.
   */
  async serve(pathname: string, headers: Headers) {
    const relative = this.relativeOf(pathname)
    const indexed = this.index.find(relative)
    if (indexed === undefined) return null
    const response = await this.files.serve(indexed ?? relative, headers) // null: the index can't tell, ask the disk
    if (!response && !this.index.watched) await this.stillThere()
    return response
  }

  /** The file on disk for a (decoded) pathname, or `null`: checked on disk, never outside the folder. */
  locate(pathname: string): Promise<string | null> {
    return this.files.locate(this.relativeOf(pathname))
  }

  /** A miss on an unindexed folder: the folder itself may be gone or unreadable; said once. */
  private async stillThere(): Promise<void> {
    if (this.warned || (await isFolder(this.dir))) return
    this.warned = true
    console.warn(
      `keep: ${this.dir} (static at ${this.at}) can't be read any more: every request there is a 404`,
    )
  }
}

/**
 * Every static folder, longest path first, so `/covers` answers before `/`.
 * Folders sharing a path answer in the order they were given.
 */
export class StaticFolders {
  readonly mounts: readonly Mount[]

  constructor(option: StaticOption | undefined) {
    const list =
      option === undefined ? [] : Array.isArray(option) ? option : [option]
    this.mounts = list.map(mountOf).sort((a, b) => b.at.length - a.at.length)
  }

  /** The first file any folder has for this URL path, or `null`; `headers` are the request's. */
  async serve(urlPath: string, headers: Headers) {
    const pathname = filePathOf(urlPath)
    if (pathname === null) return null
    for (const mount of this.mounts.filter((m) => m.covers(pathname))) {
      const file = await mount.serve(pathname, headers)
      if (file) return file
    }
    return null
  }

  /** The file on disk the first folder holding this URL path has, or `null`: what windmill's `image()` reads (`ctx.images`). */
  async locate(urlPath: string): Promise<string | null> {
    const pathname = filePathOf(urlPath)
    if (pathname === null) return null
    for (const mount of this.mounts.filter((m) => m.covers(pathname))) {
      const file = await mount.locate(pathname)
      if (file) return file
    }
    return null
  }

  /** Throws for a folder that doesn't exist: a typo must not start a server of 404s. */
  async ensureExist(): Promise<void> {
    for (const mount of this.mounts) {
      if (await isFolder(mount.dir)) continue
      throw new Error(
        `keep: static folder "${mount.dir}" does not exist. Create it, or fix the path`,
      )
    }
  }

  /** While listening, files are known from memory, not asked for on disk. */
  async start(): Promise<void> {
    await Promise.all(this.mounts.map((m) => m.index.start()))
  }

  stop(): void {
    for (const mount of this.mounts) mount.index.stop()
  }
}

/**
 * The decoded pathname a file could have, read like the router reads it
 * (see `decodedSegments`). No file is named '' (`/covers//nes.png`), so
 * such a path is no file, with or without the index.
 */
export function filePathOf(urlPath: string): string | null {
  const parts = decodedSegments(urlPath)
  if (!parts || parts.includes('')) return null
  return '/' + parts.join('/')
}

/** `watch` is on unless told `false`; anything else is a mistake. */
function ensureWatch(watch: unknown): boolean {
  if (watch === undefined || typeof watch === 'boolean') return watch ?? true
  throw new Error(
    `keep: static watch takes true or false, not ${JSON.stringify(watch)}`,
  )
}

/** One `static` entry as a Mount, or a clear error for anything else. */
function mountOf(option: string | StaticMount): Mount {
  if (typeof option === 'string') return new Mount(option, '/')
  const { dir, at, cache, watch } = (option ?? {}) as Partial<StaticMount>
  if (typeof dir === 'string' && typeof at === 'string')
    return new Mount(dir, at, ensureCacheOption(cache), ensureWatch(watch))
  throw new Error(
    `keep: static takes a folder ('./public') or { dir, at } ({ dir: './covers', at: '/covers' }), not ${JSON.stringify(option)}`,
  )
}
