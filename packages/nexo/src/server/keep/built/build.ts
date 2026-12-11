import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  acceptedEncoding,
  compressible,
  ENCODINGS,
  type Encoding,
} from '../compression'
import { contentType } from '../mime'
import { FileResponse, type EncodedCopy } from '../static/file-response'
import {
  cacheControlOf,
  ensureCacheOption,
  type CacheOption,
} from '../static/freshness'
import { SafeFile } from '../static/safe-file'
import { filePathOf } from '../static/static-folders'

/** `dist/server/manifest.json`: what the build wrote, as keep reads it. */
interface Manifest {
  /** A hash of the whole build. */
  version: string
  /** Each path the code names (`ctx.asset('/app.js')`) → its hashed URL (`/app-5f3a9c.js`). */
  assets: Record<string, string>
  /** URLs whose names change with their content: browsers keep them for a year. */
  immutable: string[]
  /** A static folder's URL prefix (ending in `/`) → its own cache rule. */
  cache: Record<string, CacheOption>
  /** The prerendered pages' URLs. */
  pages: string[]
  /** With pages that differ by host, one folder per host: `public/<host>/`. */
  hosts: string[] | null
}

/** The name of each coding's copy next to the file: `app.js.br`, `app.js.gz`. */
const COPY_SUFFIXES: Record<Encoding, string> = { br: 'br', gzip: 'gz' }

/**
 * A build of the app as keep serves it (`listen(port, { built })`): the
 * files of `<built>/public` and the hashed URLs of `ctx.asset`, both from
 * `<built>/server/manifest.json`.
 *
 * Files are asked of the disk on every request, never indexed: a build may
 * hold tens of thousands of them, and they don't change while it runs.
 *
 *   const build = await Build.read('./dist')
 *   await build.serve(ctx.url, ctx.request.headers) // a Response, or null
 *   build.asset('/app.js')                          // '/app-5f3a9c.js'
 */
export class Build {
  private readonly immutable: ReadonlySet<string>
  /** Longest prefix first, so `/media/covers/` wins over `/media/`. */
  private readonly cache: readonly (readonly [string, CacheOption])[]
  /** The public folder; with `hosts`, one per host instead. */
  private readonly folder: SafeFile
  private readonly hostFolders: ReadonlyMap<string, SafeFile> | null

  private constructor(
    dir: string,
    private readonly manifest: Manifest,
  ) {
    const publicDir = join(dir, 'public')
    this.immutable = new Set(manifest.immutable)
    this.cache = Object.entries(manifest.cache).sort(
      ([a], [b]) => b.length - a.length,
    )
    this.folder = new SafeFile(publicDir)
    this.hostFolders =
      manifest.hosts &&
      new Map(manifest.hosts.map((h) => [h, new SafeFile(join(publicDir, h))]))
  }

  /** The build in `dir`; throws, saying to run the build, when its manifest is missing or isn't one. */
  static async read(dir: string): Promise<Build> {
    const path = join(dir, 'server', 'manifest.json')
    const text = await readFile(path, 'utf8').catch(() => null)
    if (text === null)
      throw new Error(
        `keep: built: no build manifest at ${path}; run the build first (bun run build)`,
      )
    const manifest = parsed(text)
    if (!isManifest(manifest))
      throw new Error(
        `keep: built: ${path} is not a build manifest; run the build again`,
      )
    return new Build(dir, manifest)
  }

  /**
   * The hashed URL of a path the code names. A path the build doesn't know
   * throws: in production a missing file is a bug to see, not a 404 to find.
   */
  asset(path: string): string {
    if (Object.hasOwn(this.manifest.assets, path))
      return this.manifest.assets[path]!
    throw new Error(
      `keep: ctx.asset: ${path} is not in the build; check it is a script's \`at\`, a stylesheet or a file in a static folder, then run the build again`,
    )
  }

  /**
   * The file for a request's URL (the public one, behind a proxy), or
   * `null` to let the router answer. `headers` are the request's: the
   * conditionals, `Range` and `Accept-Encoding`.
   */
  async serve(url: URL, headers: Headers): Promise<Response | null> {
    const folder = this.hostFolders
      ? this.hostFolders.get(url.hostname)
      : this.folder
    const pathname = filePathOf(url.pathname)
    if (!folder || pathname === null) return null

    // the file the path names, else its page: `/en` → en.html, `/` → index.html
    const relative = pathname.slice(1)
    const names =
      pathname === '/' ? ['index.html'] : [relative, `${relative}.html`]
    let found: { name: string; target: string } | null = null
    for (const name of names) {
      const target = await folder.locate(name)
      if (target) {
        found = { name, target }
        break
      }
    }
    if (!found) return null

    // its precompressed copies, for text: the browser's pick, unless it asks for a range (only of the file itself)
    const copies: EncodedCopy[] = []
    if (compressible(contentType(found.target)))
      for (const encoding of ENCODINGS) {
        const copyName = `${found.name}.${COPY_SUFFIXES[encoding]}`
        const path = await folder.locate(copyName)
        if (path) copies.push({ encoding, path })
      }
    const wanted = headers.has('range')
      ? null
      : acceptedEncoding(
          headers.get('accept-encoding'),
          copies.map((c) => c.encoding),
        )
    const copy = copies.find((c) => c.encoding === wanted) ?? null

    const cacheControl = cacheControlOf(this.cacheFor(pathname))
    const vary = copies.length > 0
    return new FileResponse(found.target, cacheControl, { copy, vary }).answer(
      headers,
    )
  }

  /** A URL path's rule: hashed files a year, a static folder's own rule, else ask every time. */
  private cacheFor(pathname: string): CacheOption | undefined {
    if (this.immutable.has(pathname)) return 'immutable'
    return this.cache.find(([prefix]) => pathname.startsWith(prefix))?.[1]
  }
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** Whether a value has every field of the manifest, of the right kind. */
function isManifest(value: any): value is Manifest {
  const strings = (list: unknown) =>
    Array.isArray(list) && list.every((each) => typeof each === 'string')
  const record = (object: unknown, each: (value: unknown) => boolean) =>
    typeof object === 'object' &&
    object !== null &&
    !Array.isArray(object) &&
    Object.values(object).every(each)
  const isCacheOption = (rule: unknown) => {
    try {
      return ensureCacheOption(rule) !== undefined
    } catch {
      return false
    }
  }
  return (
    typeof value?.version === 'string' &&
    record(value.assets, (url) => typeof url === 'string') &&
    strings(value.immutable) &&
    record(value.cache, isCacheOption) &&
    strings(value.pages) &&
    (value.hosts === null || strings(value.hosts))
  )
}
