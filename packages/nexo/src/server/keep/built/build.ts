import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { builtFolder } from '../../dock/bun'
import { compressible, contentType } from '../../http/mime'
import { acceptedEncoding, ENCODINGS, type Encoding } from '../compression'
import { FileResponse, type EncodedCopy } from '../static/file-response'
import { HASHED_FOLDER, HOST_FILES } from '../../http/built-files'
import { cacheControlOf, type CacheOption } from '../../http/cache-control'
import type { PageHashes } from '../../http/csp'
import { ensureCacheOption } from '../static/freshness'
import { SafeFile } from '../static/safe-file'
import { filePathOf } from '../static/static-folders'

/** `dist/server/manifest.json`: what the build wrote, as keep reads it. */
interface Manifest {
  /** A hash of the whole build. */
  version: string
  /** Each path the code names (`ctx.asset('/app.js')`) → its hashed URL (`/_built/client-5f3a9c.js`). */
  assets: Record<string, string>
  /** Each script's path (`/app.js`) → the chunks it imports, at any depth, for the page's `<link rel="modulepreload">`. */
  preloads: Record<string, string[]>
  /** A static folder's URL prefix (ending in `/`) → its own cache rule. */
  cache: Record<string, CacheOption>
  /** The prerendered pages' URLs. */
  pages: string[]
  /** The pages built under a report-only policy (by the same keys as `pages`), and what each names by hash: its header is written with them. */
  reportOnly: Record<string, PageHashes>
  /** With pages that differ by host, one folder per host: `public/<host>/`. */
  hosts: string[] | null
  /** The app's service worker (`/sw.js`), always sent with `no-cache`; `null` without one. */
  serviceWorker: string | null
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
 * Every file under `/_built/` is named by a hash of its bytes, so
 * browsers keep it a year; a static host's own files (`_headers`,
 * `_redirects`, `vercel.json`) are never served.
 *
 *   const build = await Build.read('./dist')
 *   await build.serve(ctx.url, ctx.request.headers) // a Response, or null
 *   build.asset('/app.js')                          // '/_built/client-5f3a9c.js'
 */
export class Build {
  /** The prerendered pages: their paths, or with hosts their host and path. */
  private readonly pages: ReadonlySet<string>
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
    this.pages = new Set(
      manifest.hosts
        ? manifest.pages.map((page) => hostAndPath(new URL(page)))
        : manifest.pages,
    )
    this.cache = Object.entries(manifest.cache).sort(
      ([a], [b]) => b.length - a.length,
    )
    this.folder = new SafeFile(publicDir)
    this.hostFolders =
      manifest.hosts &&
      new Map(manifest.hosts.map((h) => [h, new SafeFile(join(publicDir, h))]))
  }

  /**
   * The build in `dir`, or the one inside this executable when it was
   * built as one (windmill's `target: 'binary'`); throws, saying to run the
   * build, when its manifest is missing or isn't one.
   */
  static async read(given: string): Promise<Build> {
    const dir = builtFolder(given)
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

  /** The chunks a script imports, from the manifest: `[]` for a script without, or a path the build doesn't know. */
  preloads(path: string): readonly string[] {
    return Object.hasOwn(this.manifest.preloads, path)
      ? this.manifest.preloads[path]!
      : []
  }

  /**
   * Whether a GET or HEAD request asks for a page the build rendered ahead
   * of time: the same for every visitor, its policy in its own `<meta>`.
   */
  isPage(method: string, url: URL): boolean {
    if (method !== 'GET' && method !== 'HEAD') return false
    return this.pages.has(this.manifest.hosts ? hostAndPath(url) : url.pathname)
  }

  /** What the page a URL names was built naming by hash, for its report-only header; `null` for a page built without one. */
  reportOnlyHashes(url: URL): PageHashes | null {
    const key = this.manifest.hosts ? url.href : url.pathname
    return Object.hasOwn(this.manifest.reportOnly, key)
      ? this.manifest.reportOnly[key]!
      : null
  }

  /** The file on disk a URL path names in the build (at a host's folder, with hosts), or `null`: what windmill's `image()` reads (`ctx.images`). */
  async locate(urlPath: string, hostname: string): Promise<string | null> {
    const folder = this.hostFolders
      ? this.hostFolders.get(hostname)
      : this.folder
    const pathname = filePathOf(urlPath)
    if (!folder || pathname === null) return null
    return folder.locate(pathname.slice(1))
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

    // the file the path names, else its page: `/en` → en.html, `/` → index.html; a static host's own files are its, not the site's
    const relative = pathname.slice(1)
    if (HOST_FILES.has(relative)) return null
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

  /** A URL path's rule: the service worker asked every time (a new one must reach the browser at once), hashed files a year, a static folder's own rule, else ask every time. */
  private cacheFor(pathname: string): CacheOption | undefined {
    if (pathname === this.manifest.serviceWorker) return undefined
    if (pathname.startsWith(HASHED_FOLDER)) return 'immutable'
    return this.cache.find(([prefix]) => pathname.startsWith(prefix))?.[1]
  }
}

/** A page's key with hosts: `es.museo.mx/arcade`. */
function hostAndPath(url: URL): string {
  return url.hostname + url.pathname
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
    record(value.preloads, strings) &&
    record(value.cache, isCacheOption) &&
    strings(value.pages) &&
    record(
      value.reportOnly,
      (hashes: any) => strings(hashes?.scripts) && strings(hashes?.styles),
    ) &&
    (value.hosts === null || strings(value.hosts)) &&
    (value.serviceWorker === null || typeof value.serviceWorker === 'string')
  )
}
