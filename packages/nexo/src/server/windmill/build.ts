import { createHash, randomBytes } from 'node:crypto'
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  stat,
} from 'node:fs/promises'
import { availableParallelism } from 'node:os'
import { dirname, extname, join, relative, resolve, sep } from 'node:path'
import { promisify } from 'node:util'
import {
  brotliCompress,
  brotliDecompress,
  constants,
  gunzip,
  gzip,
} from 'node:zlib'
import type { ImageFiles, Prerendered } from '../../shared/http/types'
import { decodedSegments } from '../../shared/url/decode'
import { bundleToFiles, compileExecutable, EMBEDDED_BUILD } from '../dock/bun'
import { HASHED_FOLDER } from '../http/built-files'
import { cacheControlOf, type CacheOption } from '../http/cache-control'
import type { PageHashes } from '../http/csp'
import { PLAIN_COOKIE, SECURE_COOKIE } from '../http/csrf-cookie'
import { compressible, contentType } from '../http/mime'
import { samePathProblem } from '../scripts/script-paths'
import {
  CLOUDFLARE_HEADER_RULES,
  hostFiles,
  type HeaderRule,
  type Host,
} from './hosts'
import { mapAtMost } from './at-most'
import { linksIn } from './links'
import { writeChanged, type Source } from './output'
import { policyInPage, type BuiltPage } from './policy'

/**
 * What the build needs from the app's server. keep's server fits as it is:
 * its `setup` describes the router, the static folders, the scripts and
 * the public env, and its `fetch` renders a page with the build's URLs as
 * `ctx.asset`. Any other object with these members works too.
 */
export interface BuildServer {
  /**
   * Answers a request as the server would, with `asset` as `ctx.asset`
   * (and `preloads` as `ctx.preloads`, `images` as `ctx.images`, when
   * given): how pages are rendered ahead of time and links checked. With
   * `notFound`, the router's not-found page in the request's language,
   * whatever route the path matches: each language's `404.html`.
   */
  fetch(
    request: Request,
    options: {
      asset: (path: string) => string
      preloads?: (path: string) => readonly string[]
      images?: ImageFiles
      notFound?: boolean
    },
  ): Promise<Response>
  readonly setup: {
    /** Lists the pages to render ahead of time and the declared redirects (boat's `router.prerendered`); without it, nothing is prerendered. */
    readonly router: { prerendered?(origin: string): Promise<Prerendered> }
    /** The static folders, longest path first, each with its cache rule. */
    readonly static: readonly {
      readonly dir: string
      readonly at: string
      readonly cache: CacheOption | undefined
    }[]
    /** The browser scripts: each entry file and the path the page names it by. */
    readonly scripts: readonly { readonly entry: string; readonly at: string }[]
    /** Written into the scripts as `__nexoPublicEnv`, as keep does in development. */
    readonly publicEnv: Readonly<Record<string, string>>
  }
}

/** How the scripts are bundled for the page. */
export interface ClientOptions {
  /** Smaller scripts, unreadable: on by default. */
  minify?: boolean
  /** Code shared by several scripts, or loaded with `import()`, goes in files of its own: on by default. */
  splitting?: boolean
  /** `'external'` (the default): a `.map` next to each script, which the script doesn't name; `'linked'` names it; `'none'` makes none. */
  sourcemap?: 'none' | 'external' | 'linked'
}

/**
 * What `build` takes: what every target takes, and an `entry` for the
 * targets that run one, `'server'` and `'binary'`.
 */
export type BuildOptions = OptionsOfEveryTarget &
  (
    | {
        /**
         * What the build makes to run on:
         * - `'server'` (the default): the entry bundled for Bun, `server/index.js`.
         * - `'binary'`: one executable, `server/<name>` (the name in the nearest
         *   `package.json` above the entry, without its scope), with `public/` and
         *   the manifest inside it; it loads no `.env`. `public/` is written too,
         *   for a CDN.
         */
        target?: 'server' | 'binary'
        /** The production entry (`'./src/main.ts'`), what `target` runs. */
        entry: string
        /** None: a server sends its own headers and redirects. */
        host?: never
      }
    | {
        /**
         * No server: `public/` is the whole site, for a static host. A link
         * only the server would answer is broken (a declared redirect too,
         * unless `host` writes it for the host).
         */
        target: 'static'
        /** None: a static site runs nothing. */
        entry?: never
        /**
         * The static host whose own files are written into `public/`: the
         * headers keep would send (its security headers and what a page's
         * `<meta>` can't carry of the policy, each static folder's cache rule,
         * a year for everything under `/_built/`), the declared redirects, and
         * each language's not-found page. Cloudflare's `_headers` and
         * `_redirects`, Netlify's, or Vercel's `vercel.json`. A host's limits
         * are checked: Cloudflare's 100 header rules and 2,000 redirects (100
         * with a param or `*`), Vercel's 2,048 redirects.
         */
        host?: Host
      }
  )

interface OptionsOfEveryTarget {
  /** The app's server: keep's, as `main.ts` and `dev.ts` use it. */
  server: BuildServer
  /** The folder the build writes, `public/` and `server/` in it: `'dist'` by default. */
  out?: string
  /**
   * Files the pages name through `ctx.asset` besides the scripts, as URL
   * paths of files in a static folder: a stylesheet is bundled and
   * minified, the files its `url()`s name get hashed names; any other file
   * gets a copy under a hashed name.
   *
   *   assets: ['/style.css', '/fonts/body.woff2']
   */
  assets?: readonly string[]
  /**
   * The site's origin (`'https://museo.mx'`): pages are rendered at it, so
   * `ctx.url` is the real one, and languages read from the host
   * (`langFrom: 'subdomain'`) need it. `'http://localhost'` by default.
   */
  origin?: string
  /** How the scripts are bundled; see `ClientOptions`. */
  client?: ClientOptions
  /**
   * The app's service worker (`'./src/service-worker.ts'`), bundled for
   * the browser at `/sw.js`: one classic script, never hashed (the page
   * registers it by that one URL) and sent with `no-cache` (keep and the
   * host's files), carrying `built`, the list of what this build made, for
   * the pieces of `windmill/service-worker`. The page registers it itself:
   *
   *   navigator.serviceWorker.register('/sw.js')
   */
  serviceWorker?: string
}

/** What a build did: the pages it rendered, the files it wrote, left as they were and removed, and the compressed copies it kept from the last build once it checked them. */
export interface BuildSummary {
  pages: number
  written: number
  unchanged: number
  removed: number
  reused: number
}

/** Text files from this size on get compressed copies, as keep compresses them; below it, one packet carries them anyway. */
const SMALLEST_COMPRESSED_BYTES = 1024

const brotli = promisify(brotliCompress)
const gzipped = promisify(gzip)
const unbrotli = promisify(brotliDecompress)
const gunzipped = promisify(gunzip)

/** The folder of the hashed files as Bun's output names it: `_built`. */
const BUILT = HASHED_FOLDER.slice(1, -1)

/** Cloudflare's limits on a `_redirects` file; Vercel's on redirects. */
const CLOUDFLARE_STATIC_REDIRECTS = 2000
const CLOUDFLARE_DYNAMIC_REDIRECTS = 100
const VERCEL_REDIRECTS = 2048

/**
 * Builds the app into `out` (`dist` by default): `public/` holds what is
 * served as it is — the pages rendered ahead of time, every static folder,
 * and under `/_built/` every file named by a hash of its bytes (the
 * scripts and their chunks, stylesheets, the copies of `assets`, image
 * variants) — and `server/` the manifest keep reads with
 * `listen(port, { built: './dist' })` and what `target` runs: the server
 * bundled for Bun, one executable, or nothing (a static site, with its
 * host's files when `host` names one).
 *
 * A page rendered ahead of time is the same for every visitor: its
 * nonces go, each built script it loads gets an `integrity`, and its
 * policy goes into a `<meta>` that names its inline scripts and styles and
 * those scripts by their hashes (so `'strict-dynamic'` works there too),
 * with an import map giving the integrity of their chunks (the app's own
 * map merged into it). A report-only policy, which a `<meta>` can't carry,
 * stays a header: the manifest keeps each page's hashes for keep to send
 * it with.
 *
 * Nothing is written when something is wrong: a page that doesn't answer
 * 200, a link nothing answers, or a page that writes the csrf token fails
 * the build listing every one. Otherwise only the files whose bytes
 * changed are written, and those no page produces any more are removed;
 * the compressed copies of a file that didn't change are kept once
 * checked against it.
 *
 *   // src/build.ts — bun run build
 *   import { build } from '@nexoamigos/nexo/windmill'
 *   import { server } from './server'
 *
 *   await build({ server, entry: './src/main.ts', assets: ['/style.css'] })
 */
export async function build(options: BuildOptions): Promise<BuildSummary> {
  // `target` and `entry` destructured together: checking one narrows the other
  const { server, target, entry, host, serviceWorker } = options
  const { router, static: folders, scripts, publicEnv } = server.setup
  const out = resolve(options.out ?? 'dist')
  const origin = new URL(options.origin ?? 'http://localhost')
  if (host !== undefined && target !== 'static')
    throw new Error(
      "windmill: build: host writes a static host's files; build with target: 'static'",
    )
  if (target !== 'static' && entry === undefined)
    throw new Error(
      "windmill: build: target 'server' and 'binary' run an entry; pass entry: './src/main.ts'",
    )
  const problem = samePathProblem(scripts)
  if (problem) throw new Error(`windmill: build: ${problem}`)
  // a folder at /_built would mix with the hashed files, and a cache rule at / would cover the pages too
  for (const folder of folders) {
    if (`${folder.at}/`.startsWith(HASHED_FOLDER))
      throw new Error(
        `windmill: build: the static folder ${folder.dir} is at ${folder.at}, where the build writes the files it names by hash; mount it at another path`,
      )
    if (folder.at === '/' && folder.cache !== undefined)
      throw new Error(
        `windmill: build: the static folder ${folder.dir} is at /, with the pages, and its cache rule would cover them too; mount it under a path, or leave its cache unset`,
      )
  }
  const client = {
    minify: true,
    splitting: true,
    sourcemap: 'external' as const,
    ...options.client,
  }

  // a folder that holds something else is never built into: removing what the build doesn't produce would delete it
  const present = await readdir(out).catch(() => [])
  const previous = await stat(join(out, 'server', 'manifest.json')).catch(
    () => null,
  )
  if (present.length > 0 && !previous)
    throw new Error(
      `windmill: build: ${out} holds files but no build; give build an empty or new folder as out`,
    )

  /** The files of `public/`, by their path in it (`css/site-5f3a9c.css`); with hosts, in each host's folder. */
  const files = new Map<string, Source>()
  /** Paths given by a static folder: a later folder with the same path is never served, as in keep. */
  const fromFolders = new Set<string>()
  /** Each path the code names (`/app.js`) → its URL in the build. */
  const assets: Record<string, string> = {}
  /** Each script's path (`/app.js`) → the chunks it imports, at any depth. */
  const preloads: Record<string, string[]> = {}
  /** Each built script's URL → the chunks it imports itself, statically or with `import()`. */
  const imported = new Map<string, string[]>()
  /** The URLs under `/_built/`, whose name changes with their content. */
  const immutable = new Set<string>()
  const add = (path: string, source: Source) => {
    if (files.has(path))
      throw new Error(
        `windmill: build: two files for /${path}; rename the static file, or the script or stylesheet that makes one there`,
      )
    files.set(path, source)
  }

  // the scripts, bundled together so they share chunks, under hashed names, with the chunks each one imports
  if (scripts.length > 0) {
    const bundled = await bundleToFiles(
      scripts.map((script) => script.entry),
      {
        target: 'browser',
        // no [dir]: Bun counts it from the entries' common folder, which a hook's script from outside the app (bridge's) widens to node_modules or the disk's own folders; the hash keeps names apart
        naming: {
          entry: `${BUILT}/[name]-[hash].[ext]`,
          chunk: `${BUILT}/chunk-[hash].[ext]`,
          asset: `${BUILT}/[name]-[hash].[ext]`,
        },
        minify: client.minify,
        splitting: client.splitting,
        sourcemap: client.sourcemap,
        publicEnv,
      },
    )
    for (const file of bundled) {
      add(file.path, { bytes: file.bytes })
      immutable.add(`/${file.path}`)
      imported.set(
        `/${file.path}`,
        [...file.imports, ...file.dynamicImports].map((path) => `/${path}`),
      )
    }
    const byPath = new Map(bundled.map((file) => [file.path, file]))
    for (const script of scripts) {
      const file = bundled.find((f) => f.entry === script.entry)!
      assets[script.at] = `/${file.path}`
      preloads[script.at] = reachedFrom(
        file.path,
        (path) => byPath.get(path)?.imports ?? [],
      ).map((path) => `/${path}`)
    }
  }

  /** The static folder and file a URL path names, as keep would serve it, or `null`. */
  const staticFile = async (path: string) => {
    for (const folder of folders) {
      const inside = insideOf(folder.at, path)
      if (inside === null) continue
      const file = resolve(folder.dir, inside)
      if (!file.startsWith(resolve(folder.dir) + sep)) continue // a `..` that leaves the folder
      if (await isFile(file)) return { folder, file }
    }
    return null
  }

  // the files the pages name through ctx.asset: stylesheets bundled by folder (their url()s hashed), any other copied under a hashed name
  const stylesheets = new Map<(typeof folders)[number], string[]>()
  for (const path of options.assets ?? []) {
    const found = await staticFile(path)
    if (!found)
      throw new Error(
        `windmill: build: assets: ${path} is in no static folder; give the URL path of a file in one ('/style.css' for public/style.css)`,
      )
    if (extname(path) === '.css') {
      const list = stylesheets.get(found.folder) ?? []
      stylesheets.set(found.folder, [...list, found.file])
      continue
    }
    const hash = createHash('sha256')
      .update(await readFile(found.file))
      .digest('hex')
      .slice(0, 8)
    const extension = extname(path)
    const stem = extension ? path.slice(0, -extension.length) : path
    const hashed = `/${BUILT}${stem}-${hash}${extension}`
    add(hashed.slice(1), { file: found.file })
    immutable.add(hashed)
    assets[path] = hashed
  }
  for (const [folder, sheets] of stylesheets) {
    const bundled = await bundleToFiles(sheets, {
      target: 'browser',
      root: folder.dir,
      naming: {
        entry: '[dir]/[name]-[hash].[ext]',
        asset: '[dir]/[name]-[hash].[ext]',
      },
      minify: client.minify,
      external: ['/*'], // url(/logo.svg) is the site's own path, not one on disk
    })
    for (const file of bundled) {
      const url = `/${BUILT}${urlIn(folder.at, file.path)}`
      add(url.slice(1), { bytes: file.bytes })
      immutable.add(url)
      if (file.entry !== null)
        assets[urlIn(folder.at, relative(folder.dir, file.entry))] = url
    }
  }

  // every static folder, at the same paths, linking its files (hidden ones aren't served, as in keep)
  const cache: Record<string, CacheOption> = {}
  for (const folder of folders) {
    if (folder.cache !== undefined)
      cache[folder.at === '/' ? '/' : `${folder.at}/`] = folder.cache
    const root = await realpath(folder.dir)
    const entries = await readdir(folder.dir, {
      recursive: true,
      withFileTypes: true,
    })
    for (const each of entries) {
      const file = join(each.parentPath, each.name)
      const inside = relative(folder.dir, file)
      const hidden = inside
        .split(sep)
        .some((part) => part.startsWith('.') && part !== '.well-known')
      if (hidden || each.isDirectory()) continue
      const real = await realpath(file).catch(() => null)
      if (!real || !real.startsWith(root + sep) || !(await isFile(real)))
        continue // a link that leaves the folder, or to no file
      const path = urlIn(folder.at, inside).slice(1)
      if (`/${path}`.startsWith(HASHED_FOLDER))
        throw new Error(
          `windmill: build: the static folder ${folder.dir} has /${path}, under /_built/, where the build writes the files it names by hash; move it`,
        )
      if (fromFolders.has(path)) continue
      add(path, { file: real })
      fromFolders.add(path)
    }
  }

  // every page boat lists and each language's not-found page, rendered by the server with the build's URLs
  const asset = (path: string) => {
    if (Object.hasOwn(assets, path)) return assets[path]!
    throw new Error(
      `windmill: ctx.asset: ${path} is not in the build; list it in build({ assets }), or check it is a script's \`at\``,
    )
  }
  // what image() reads and makes while a page renders: a variant several pages show is one file
  const images: ImageFiles = {
    fileOf: async (path) => (await staticFile(path))?.file ?? null,
    ship: (url, bytes) => {
      if (immutable.has(url)) return // the same name holds the same bytes
      add(url.slice(1), { bytes })
      immutable.add(url)
    },
  }
  const listed = (await router.prerendered?.(origin.href)) ?? {
    pages: [],
    notFound: [],
    redirects: [],
  }
  const problems = new Set<string>()
  const rendered: {
    url: URL
    bytes: Uint8Array
    html: string | null
    headers: Headers
  }[] = []
  // every page asked with a csrf token of the build's own in its cookie: a page that writes it would hand every visitor the same token
  const token = `windmill${randomBytes(12).toString('hex')}`
  const cookie = `${SECURE_COOKIE}=${token}; ${PLAIN_COOKIE}=${token}`
  /** The pages answered with a report-only policy (by URL), and what each names by hash. */
  const reportOnly = new Map<string, PageHashes>()
  /** The built scripts as a page names them: their integrity, the hash a policy names them by too, and their chunks. */
  const integrities = new Map<string, string>()
  const integrityOf = (src: string): string | null => {
    const source = src.startsWith(HASHED_FOLDER)
      ? files.get(src.slice(1))
      : null
    if (!source || !('bytes' in source) || !src.endsWith('.js')) return null
    let integrity = integrities.get(src)
    if (integrity === undefined) {
      integrity = `sha256-${createHash('sha256').update(source.bytes).digest('base64')}`
      integrities.set(src, integrity)
    }
    return integrity
  }
  const chunksOf = (src: string) =>
    reachedFrom(src, (url) => imported.get(url) ?? [])
  const render = async (
    url: string,
    expected: 200 | 404,
    pageLabel: string,
  ) => {
    const request = new Request(url, { headers: { cookie } })
    const response = await server.fetch(request, {
      asset,
      preloads: (path) => preloads[path] ?? [],
      images,
      notFound: expected === 404,
    })
    if (response.status !== expected) {
      await response.body?.cancel()
      problems.add(`${pageLabel} answered ${response.status}`)
      return
    }
    const bytes = new Uint8Array(await response.arrayBuffer())
    const text = new TextDecoder().decode(bytes)
    if (text.includes(token))
      problems.add(
        `${pageLabel} writes the csrf token, which every visitor of a page built ahead of time would share; render that route live, or rely on the Origin check`,
      )
    const headers = new Headers(response.headers)
    const isHtml = headers.get('content-type')?.startsWith('text/html')
    if (!isHtml) {
      rendered.push({ url: new URL(url), bytes, html: null, headers })
      return
    }
    // the same page for every visitor: no nonce, its built scripts with their integrity, its policy in a <meta>, the header keeping only what a <meta> can't (an import map of the app's it can't read is a mistake in the page)
    let page: BuiltPage
    try {
      page = policyInPage(
        text,
        {
          enforced: headers.get('content-security-policy'),
          reportOnly: headers.get('content-security-policy-report-only'),
        },
        { integrityOf, chunksOf },
      )
    } catch (error) {
      problems.add(`${pageLabel} ${(error as Error).message}`)
      return
    }
    if (page.header === null) headers.delete('content-security-policy')
    else headers.set('content-security-policy', page.header)
    // a report-only policy can't go in a <meta>: keep sends it as a header with the page's hashes, kept in the manifest
    if (headers.has('content-security-policy-report-only')) {
      headers.delete('content-security-policy-report-only')
      if (expected === 200) reportOnly.set(url, page.reportOnlyHashes)
    }
    rendered.push({
      url: new URL(url),
      bytes: new TextEncoder().encode(page.html),
      html: page.html,
      headers,
    })
  }
  for (const page of listed.pages)
    await render(page.url, 200, `page ${page.url} (route ${page.route})`)
  for (const page of listed.notFound)
    await render(page.url, 404, `the not-found page at ${page.url}`)

  // with pages at several hosts (the language in the host), each host gets a folder of its own
  const hostnames = new Set(rendered.map(({ url }) => url.hostname))
  const hostFolders =
    hostnames.size > 1 ||
    (hostnames.size === 1 && !hostnames.has(origin.hostname))
      ? [...hostnames].sort()
      : null
  /** Where each page goes in `public/`: `<path>.html`, `/` as index.html; not HTML, at its path. */
  const pageFiles = new Map<(typeof rendered)[number], string>()
  const pageWrittenTo = new Map<string, URL>() // file in public/ → the page already written there
  for (const page of rendered) {
    const segments = decodedSegments(page.url.pathname) ?? []
    const path = segments.join('/')
    const name =
      page.html === null ? path : path === '' ? 'index.html' : `${path}.html`
    if (name === '' || segments.includes('')) {
      problems.add(`page ${page.url} has no file name`)
      continue
    }
    const file = hostFolders ? `${page.url.hostname}/${name}` : name
    const otherPage = pageWrittenTo.get(file)
    if (otherPage) {
      problems.add(
        `page ${page.url} would be written as ${file}, as page ${otherPage} is; change one of their paths`,
      )
      continue
    }
    pageWrittenTo.set(file, page.url)
    pageFiles.set(page, file)
  }

  // every internal link of every page answers: a page or a file of the build, else the server
  const built = new Set(
    hostFolders
      ? [
          ...hostFolders.flatMap((hostname) =>
            [...files.keys()].map((p) => `${hostname}/${p}`),
          ),
        ]
      : files.keys(),
  )
  for (const name of pageFiles.values()) built.add(name)
  if (serviceWorker !== undefined && hostFolders)
    problems.add(
      `the pages live at several hosts (${hostFolders.join(', ')}), and one service worker can't list each host's own; build without serviceWorker`,
    )
  if (serviceWorker !== undefined && files.has('sw.js'))
    problems.add(
      'a static folder has /sw.js, where the build writes serviceWorker; remove yours, or give it to build as serviceWorker',
    )
  const scriptPaths = new Set(scripts.map((script) => script.at))
  const answers = new Map<string, Promise<number>>()
  for (const page of rendered) {
    if (page.html === null) continue
    for (const written of linksIn(page.html)) {
      const url = URL.parse(written, page.url)
      const internal =
        url !== null &&
        url.protocol === origin.protocol &&
        (url.host === origin.host ||
          (hostFolders?.includes(url.hostname) ?? false))
      if (!internal) continue
      const segments = decodedSegments(url.pathname)
      if (segments && !segments.includes('')) {
        const path = segments.join('/')
        const prefix = hostFolders ? `${url.hostname}/` : ''
        const names = path === '' ? ['index.html'] : [path, `${path}.html`]
        if (names.some((name) => built.has(prefix + name))) continue
      }
      if (scriptPaths.has(url.pathname)) {
        problems.add(
          `${page.url} links ${written}, a script's path in development only; write ctx.asset('${url.pathname}')`,
        )
        continue
      }
      if (target === 'static') {
        // a host writes the declared redirects into its own rules
        const redirected = listed.redirects.some(
          (redirect) =>
            redirect.to !== null && segments && redirect.matches(segments),
        )
        if (host !== undefined && redirected) continue
        problems.add(
          `${page.url} links ${written}, which no page or file of the build holds: a static site has no server to answer it`,
        )
        continue
      }
      const key = url.origin + url.pathname
      let status = answers.get(key)
      if (!status) {
        const head = new Request(key, { method: 'HEAD' })
        status = server.fetch(head, { asset }).then((r) => r.status)
        answers.set(key, status)
      }
      const code = await status
      if (code === 404 || code === 410 || code >= 500)
        problems.add(
          `${page.url} links ${written}, which nothing answers (${code})`,
        )
    }
  }

  // the static host's own files: the headers every page answered with alike (keep's security headers, what a <meta> can't carry of the policy), the cache rules, the redirects, each language's 404
  let hostOutput = new Map<string, string>()
  if (host !== undefined) {
    if (reportOnly.size > 0)
      problems.add(
        "the pages have a report-only policy, which travels as a header with each page's own hashes: a static host's files would need a rule per page, past what hosts read; build with target 'server', or drop reportOnly",
      )
    const shared = [...(rendered[0]?.headers ?? [])].filter(
      ([name, value]) =>
        !OF_ONE_ANSWER.has(name) &&
        rendered.every((page) => page.headers.get(name) === value),
    )
    const aYear = cacheControlOf('immutable')!
    const headers: HeaderRule[] = [
      { path: '/*', headers: shared },
      { path: `${HASHED_FOLDER}*`, headers: [['cache-control', aYear]] },
    ]
    const folderRules = Object.entries(cache).sort(
      ([a], [b]) => a.length - b.length,
    )
    for (const [prefix, rule] of folderRules) {
      const value = cacheControlOf(rule)
      if (value !== null)
        headers.push({
          path: `${prefix}*`,
          headers: [['cache-control', value]],
        })
    }
    // a new worker must reach the browser at once, whatever a folder's rule says
    if (serviceWorker !== undefined)
      headers.push({ path: '/sw.js', headers: [['cache-control', 'no-cache']] })
    if (host === 'cloudflare' && headers.length > CLOUDFLARE_HEADER_RULES)
      problems.add(
        `Cloudflare reads ${CLOUDFLARE_HEADER_RULES} header rules and these need ${headers.length}; keep fewer static folders with a cache rule`,
      )
    const redirects = listed.redirects.flatMap(({ from, to, status }) => {
      if (to !== null) return [{ from, to, status }]
      problems.add(
        `the redirect from ${from} is worked out by a function, which a static host can't run; redirect to a path or a route()`,
      )
      return []
    })
    const dynamic = redirects.filter(({ from }) => /\/(:|\*)/.test(from))
    const fixed = redirects.length - dynamic.length
    if (
      host === 'cloudflare' &&
      (fixed > CLOUDFLARE_STATIC_REDIRECTS ||
        dynamic.length > CLOUDFLARE_DYNAMIC_REDIRECTS)
    )
      problems.add(
        `Cloudflare reads ${CLOUDFLARE_STATIC_REDIRECTS} redirects without a param or * and ${CLOUDFLARE_DYNAMIC_REDIRECTS} with one, and these are ${fixed} and ${dynamic.length}; redirect fewer paths, or with a pattern`,
      )
    if (host === 'vercel' && redirects.length > VERCEL_REDIRECTS)
      problems.add(
        `Vercel reads ${VERCEL_REDIRECTS} redirects and these are ${redirects.length}; redirect fewer paths, or with a pattern`,
      )
    const notFound = listed.notFound
      .filter(({ lang }) => lang !== undefined)
      .map(({ url }) => new URL(url).pathname.slice(0, -'/404'.length))
    if (hostFolders)
      problems.add(
        `the pages live at several hosts (${hostFolders.join(', ')}), a site each: publish each host's folder with its host's files written by hand`,
      )
    hostOutput = hostFiles(host, { headers, redirects, notFound })
    for (const name of hostOutput.keys())
      if (files.has(name))
        problems.add(
          `a static folder has /${name}, which the build writes for ${host}; remove yours, or build without host`,
        )
  }

  if (problems.size > 0)
    throw new Error(
      `windmill: build: ${problems.size} problem${problems.size === 1 ? '' : 's'}; nothing was written:\n${[...problems].map((p) => `  - ${p}`).join('\n')}`,
    )

  // with target 'server', the default, the entry bundled for Bun: what production runs (bun dist/server/index.js)
  const serverFiles =
    target === undefined || target === 'server'
      ? await bundleToFiles([entry], {
          target: 'bun',
          naming: {
            entry: 'index.[ext]',
            chunk: 'chunk-[hash].[ext]',
            asset: '[name]-[hash].[ext]',
          },
        })
      : []

  // everything public in its place, the pages included, with hosts once per host
  const publicFiles = new Map<string, Source>()
  for (const [path, source] of files)
    for (const hostname of hostFolders ?? [null])
      publicFiles.set(hostname ? `${hostname}/${path}` : path, source)
  for (const [page, name] of pageFiles)
    publicFiles.set(name, { bytes: page.bytes })

  // a hash of the whole build: the bytes the build made, and the size and date of each file it links
  const versionHash = createHash('sha256')
  for (const [path, source] of [...publicFiles].sort(([a], [b]) =>
    a < b ? -1 : 1,
  )) {
    versionHash.update(`${path}\0`)
    if ('bytes' in source) versionHash.update(source.bytes)
    else {
      const { size, mtimeMs } = await stat(source.file)
      versionHash.update(`${size}:${mtimeMs}`)
    }
  }
  const version = versionHash.digest('hex').slice(0, 16)
  /** A page as the manifest names it: its path, or with hosts its whole URL (keep reads it by host and path). */
  const pageKey = (url: string) => {
    const parsed = new URL(url)
    return hostFolders ? parsed.href : parsed.pathname
  }
  const pages = listed.pages.map(({ url }) => pageKey(url))

  // the app's service worker at /sw.js, one classic script carrying the list of what the build made (the version covers everything but the worker itself)
  if (serviceWorker !== undefined) {
    const bundled = await bundleToFiles([serviceWorker], {
      target: 'browser',
      format: 'iife',
      naming: { entry: 'sw.[ext]' },
      minify: client.minify,
      sourcemap: client.sourcemap,
      publicEnv,
      built: {
        version,
        immutable: [...immutable].filter((url) => !url.endsWith('.map')).sort(),
        pages,
      },
    })
    for (const file of bundled)
      publicFiles.set(file.path, { bytes: file.bytes })
  }

  // text over 1 KB compressed ahead of time, brotli at its best and gzip, next to each file: keep sends the one the browser takes
  const toCompress = new Map<Source, string>() // a file at several hosts is compressed once: by its first path
  for (const [path, source] of publicFiles)
    if (compressible(contentType(path)) && !toCompress.has(source))
      toCompress.set(source, path)
  // a few at a time, on zlib's threads: all at once, a site of 12,000 pages held every encoder's memory together (3.7 GB)
  const made = await mapAtMost(
    [...toCompress],
    availableParallelism(),
    async ([source, path]) => {
      const bytes =
        'bytes' in source ? source.bytes : await readFile(source.file)
      if (bytes.length < SMALLEST_COMPRESSED_BYTES) return null

      // the last build's copies, kept only when both decompress to these very bytes: a build cut short may have left a new file beside old copies
      const last = join(out, 'public', path)
      const kept = await Promise.all([
        readFile(`${last}.br`),
        readFile(`${last}.gz`),
      ]).catch(() => null)
      if (kept) {
        const same = await Promise.all([unbrotli(kept[0]), gunzipped(kept[1])])
          .then(([br, gz]) => br.equals(bytes) && gz.equals(bytes))
          .catch(() => false)
        if (same)
          return {
            br: new Uint8Array(kept[0]),
            gz: new Uint8Array(kept[1]),
            reused: true,
          }
      }

      const quality = { [constants.BROTLI_PARAM_QUALITY]: 11 }
      const [br, gz] = await Promise.all([
        brotli(bytes, { params: quality }),
        gzipped(bytes, { level: 9 }),
      ])
      return { br: new Uint8Array(br), gz: new Uint8Array(gz), reused: false }
    },
  )
  const copies = new Map(
    [...toCompress.keys()].map((source, at) => [source, made[at]]),
  )
  const compressed = new Map<string, Source>()
  let reused = 0
  for (const [path, source] of publicFiles) {
    const copy = copies.get(source)
    if (!copy) continue
    compressed.set(`${path}.br`, { bytes: copy.br })
    compressed.set(`${path}.gz`, { bytes: copy.gz })
    if (copy.reused) reused += 2
  }

  // the manifest keep reads, last, so a build cut short never names files it didn't write
  const manifest = {
    version,
    assets,
    preloads,
    cache,
    pages,
    reportOnly: Object.fromEntries(
      [...reportOnly].map(([url, hashes]) => [pageKey(url), hashes]),
    ),
    hosts: hostFolders,
    serviceWorker: serviceWorker === undefined ? null : '/sw.js',
  }
  const output = new Map<string, Source>()
  for (const [path, source] of [...publicFiles, ...compressed])
    output.set(join('public', path), source)
  for (const file of serverFiles)
    output.set(join('server', file.path), { bytes: file.bytes })
  output.set(join('server', 'manifest.json'), {
    bytes: new TextEncoder().encode(`${JSON.stringify(manifest, null, 2)}\n`),
  })
  for (const [name, text] of hostOutput)
    output.set(join('public', name), { bytes: new TextEncoder().encode(text) })

  let stage: string | null = null
  try {
    // with target 'binary', one executable with public/ and the manifest inside: staged beside out (linked, not copied), compiled there, then linked into server/
    if (target === 'binary') {
      await mkdir(dirname(out), { recursive: true })
      stage = await mkdtemp(join(dirname(out), '.windmill-'))
      const embedded = join(stage, EMBEDDED_BUILD)
      await writeChanged(embedded, output)
      const executable = await compileExecutable(entry, {
        outfile: join(stage, await packageName(entry)),
        embed: embedded,
      })
      output.set(join('server', relative(stage, executable)), {
        file: executable,
      })
    }
    const { written, unchanged, removed } = await writeChanged(out, output)
    console.log(
      `windmill: built ${pages.length} pages into ${out}: ${written} files written, ${unchanged} unchanged, ${removed} removed; ${reused} compressed copies reused (verified)`,
    )
    return { pages: pages.length, written, unchanged, removed, reused }
  } finally {
    if (stage) await rm(stage, { recursive: true, force: true })
  }
}

/** Every file reached from `start` by following `next` (the files one imports), at any depth, `start` itself not among them. */
function reachedFrom(
  start: string,
  next: (file: string) => readonly string[],
): string[] {
  const reached = new Set<string>()
  const reach = (file: string) => {
    for (const imported of next(file))
      if (!reached.has(imported)) {
        reached.add(imported)
        reach(imported)
      }
  }
  reach(start)
  return [...reached]
}

/** The name in the nearest package.json above a file, without its scope (`@museo/site` → `site`); `server` when there is none. */
async function packageName(file: string): Promise<string> {
  for (let dir = dirname(resolve(file)); ; dir = dirname(dir)) {
    const text = await readFile(join(dir, 'package.json'), 'utf8').catch(
      () => null,
    )
    const name = text === null ? undefined : JSON.parse(text).name
    if (typeof name === 'string') return name.split('/').pop()!
    if (dirname(dir) === dir) return 'server'
  }
}

/** The path inside a folder served at `at` for a URL path, or `null` when the folder doesn't hold it: `('/media', '/media/a.png')` → `'a.png'`. */
function insideOf(at: string, path: string): string | null {
  if (at === '/') return path.slice(1)
  return path.startsWith(`${at}/`) ? path.slice(at.length + 1) : null
}

/** The URL path of a file inside a folder served at `at`: `('/media', 'a.png')` → `'/media/a.png'`. */
function urlIn(at: string, inside: string): string {
  const path = inside.split(sep).join('/')
  return at === '/' ? `/${path}` : `${at}/${path}`
}

/** Headers that describe one answer, not the site: never written into a static host's rules. */
const OF_ONE_ANSWER = new Set([
  'accept-ranges',
  'cache-control',
  'content-encoding',
  'content-length',
  'content-type',
  'date',
  'etag',
  'last-modified',
  'location',
  'set-cookie',
  'vary',
])

async function isFile(path: string): Promise<boolean> {
  return (await stat(path).catch(() => null))?.isFile() ?? false
}
