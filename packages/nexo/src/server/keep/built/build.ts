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
import { SafeFolder } from '../static/safe-folder'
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
  readonly #manifest: Manifest
  /** The prerendered pages, by `keyOf`. */
  readonly #pages: ReadonlySet<string>
  /** The pages built under a report-only policy, by `keyOf`, and what each names by hash. */
  readonly #reportOnly: ReadonlyMap<string, PageHashes>
  /** Longest prefix first, so `/media/covers/` wins over `/media/`. */
  readonly #cache: readonly (readonly [string, CacheOption])[]
  /** The public folder; with `hosts`, one per host instead. */
  readonly #folder: SafeFolder
  readonly #hostFolders: ReadonlyMap<string, SafeFolder> | null

  private constructor(dir: string, manifest: Manifest) {
    this.#manifest = manifest
    const publicDir = join(dir, 'public')
    // with hosts the manifest names pages by whole URL, else by path (read against any origin): kept by `keyOf`, as a request is looked up
    const key = (page: string) =>
      this.#keyOf(new URL(page, 'http://path.invalid'))
    this.#pages = new Set(manifest.pages.map(key))
    this.#reportOnly = new Map(
      Object.entries(manifest.reportOnly).map(([page, hashes]) => [
        key(page),
        hashes,
      ]),
    )
    this.#cache = Object.entries(manifest.cache).sort(
      ([a], [b]) => b.length - a.length,
    )
    this.#folder = new SafeFolder(publicDir)
    this.#hostFolders =
      manifest.hosts &&
      new Map(
        manifest.hosts.map((h) => [h, new SafeFolder(join(publicDir, h))]),
      )
  }

  /**
   * The build in `dir`, or the one inside this executable when it was
   * built as one (windmill's `target: 'binary'`); throws, saying to run the
   * build, when its manifest is missing or isn't one, and why it isn't.
   */
  static async read(dir: string): Promise<Build> {
    const folder = builtFolder(dir)
    const path = join(folder, 'server', 'manifest.json')
    const text = await readFile(path, 'utf8').catch((error: unknown) => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw new Error(`keep: built: can't read ${path}`, { cause: error })
    })
    if (text === null)
      throw new Error(
        `keep: built: no build manifest at ${path}; run the build first (bun run build)`,
      )
    let manifest: unknown
    try {
      manifest = JSON.parse(text)
    } catch (error) {
      throw new Error(
        `keep: built: ${path} is not a build manifest: ${(error as Error).message}; run the build again`,
        { cause: error },
      )
    }
    ensureManifest(manifest, path)
    return new Build(folder, manifest)
  }

  /**
   * The hashed URL of a path the code names. A path the build doesn't know
   * throws: in production a missing file is a bug to see, not a 404 to find.
   */
  asset(path: string): string {
    if (Object.hasOwn(this.#manifest.assets, path))
      return this.#manifest.assets[path]!
    throw new Error(
      `keep: ctx.asset: ${path} is not in the build; check it is a script's \`at\`, a stylesheet or a file in a static folder, then run the build again`,
    )
  }

  /** The chunks a script imports, from the manifest: `[]` for a script without, or a path the build doesn't know. */
  preloads(path: string): readonly string[] {
    return Object.hasOwn(this.#manifest.preloads, path)
      ? this.#manifest.preloads[path]!
      : []
  }

  /**
   * Whether a GET or HEAD request asks for a page the build rendered ahead
   * of time: the same for every visitor, its policy in its own `<meta>`.
   */
  isPage(method: string, url: URL): boolean {
    if (method !== 'GET' && method !== 'HEAD') return false
    return this.#pages.has(this.#keyOf(url))
  }

  /** What the page a URL names was built naming by hash, for its report-only header; `null` for a page built without one. */
  reportOnlyHashes(url: URL): PageHashes | null {
    return this.#reportOnly.get(this.#keyOf(url)) ?? null
  }

  /** A page's key: its path, or with hosts its host and path (`es.museo.mx/arcade`), whatever protocol, port or query the URL brings. */
  #keyOf(url: URL): string {
    return this.#manifest.hosts ? url.hostname + url.pathname : url.pathname
  }

  /** The file on disk a URL path names in the build (at a host's folder, with hosts), or `null`: what windmill's `image()` reads (`ctx.images`). */
  async locate(urlPath: string, hostname: string): Promise<string | null> {
    const folder = this.#hostFolders
      ? this.#hostFolders.get(hostname)
      : this.#folder
    const pathname = filePathOf(urlPath)
    if (!folder || pathname === null) return null
    return folder.locate(pathname.slice(1))
  }

  /**
   * The file for a request's URL (the public one, behind a proxy), a
   * redirect to a page's own path, or `null` to let the router answer. `headers` are the request's: the
   * conditionals, `Range` and `Accept-Encoding`.
   */
  async serve(url: URL, headers: Headers): Promise<Response | null> {
    const folder = this.#hostFolders
      ? this.#hostFolders.get(url.hostname)
      : this.#folder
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

    // a page answers at its own path only: asked as `/en.html`, or `/` as `/index`, it redirects there, so an old link still works and a page has one URL. Its path comes from the request's URL, encoded as the pages are keyed (`/m%C3%BAsica`), never from the decoded file name
    const pageAt =
      found.name === 'index.html' ? '/' : url.pathname.replace(/\.html$/, '')
    if (
      found.name.endsWith('.html') &&
      pageAt !== url.pathname &&
      this.#pages.has(this.#keyOf(new URL(pageAt, url)))
    )
      return new Response(null, {
        status: 308,
        headers: { location: `${pageAt}${url.search}` },
      })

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

    const cacheControl = cacheControlOf(this.#cacheFor(pathname))
    const vary = copies.length > 0
    return new FileResponse(found.target, cacheControl, { copy, vary }).answer(
      headers,
    )
  }

  /** A URL path's rule: the service worker asked every time (a new one must reach the browser at once), hashed files a year, a static folder's own rule, else ask every time. */
  #cacheFor(pathname: string): CacheOption | undefined {
    if (pathname === this.#manifest.serviceWorker) return undefined
    if (pathname.startsWith(HASHED_FOLDER)) return 'immutable'
    return this.#cache.find(([prefix]) => pathname.startsWith(prefix))?.[1]
  }
}

/** Throws, saying to run the build again and which field is wrong, unless `value` is a whole manifest. */
function ensureManifest(
  value: unknown,
  path: string,
): asserts value is Manifest {
  const problem = manifestProblem(value)
  if (problem)
    throw new Error(
      `keep: built: ${path} is not a build manifest: ${problem}; run the build again`,
    )
}

/** What is wrong with a manifest, the first field that is, or `null` when every field is there and of the right kind. */
function manifestProblem(value: unknown): string | null {
  const strings = (list: unknown) =>
    Array.isArray(list) && list.every((each) => typeof each === 'string')
  const record = (
    object: unknown,
    each: (value: unknown) => boolean,
  ): object is Record<string, unknown> =>
    isRecord(object) && Object.values(object).every(each)
  if (!isRecord(value) || typeof value.version !== 'string')
    return '`version` is not a string'
  if (!record(value.assets, (url) => typeof url === 'string'))
    return '`assets` is not an object of URLs'
  if (!record(value.preloads, strings))
    return '`preloads` is not an object of URL lists'
  if (!record(value.cache, () => true)) return '`cache` is not an object'
  for (const [prefix, rule] of Object.entries(value.cache)) {
    try {
      ensureCacheOption(rule)
    } catch (error) {
      return `the cache rule of ${prefix}: ${(error as Error).message}`
    }
  }
  if (!strings(value.pages)) return '`pages` is not a list of URLs'
  if (
    !record(
      value.reportOnly,
      (hashes) =>
        isRecord(hashes) && strings(hashes.scripts) && strings(hashes.styles),
    )
  )
    return '`reportOnly` is not an object of page hashes'
  if (value.hosts !== null && !strings(value.hosts))
    return '`hosts` is neither null nor a list of hosts'
  if (value.serviceWorker !== null && typeof value.serviceWorker !== 'string')
    return '`serviceWorker` is neither null nor a path'
  return null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
