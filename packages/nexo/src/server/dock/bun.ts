import { spawn } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { mkdtemp, readdir, readFile, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, relative, resolve, sep } from 'node:path'

/**
 * The Bun adapter: the only file in Nexo that talks to Bun's own APIs.
 * Everything else works with standard `Request`, `Response` and `Blob`, so
 * another runtime only needs another file like this one.
 */

/** A server listening on a port, and how to stop it. */
export interface Listening {
  url: URL
  /** Stop listening; `force` also closes the connections still open. */
  stop(force: boolean): Promise<void>
}

/**
 * `idleTimeout`: seconds a connection may send nothing before it's closed
 * (0: never). `fetch` also gets the address of the connection the request
 * came on, when Bun knows it.
 */
export function listenWithBun(
  fetch: (request: Request, socketAddress?: string) => Promise<Response>,
  port: number,
  idleTimeout: number,
): Listening {
  const server = Bun.serve({
    port,
    idleTimeout,
    fetch: (request, bun) => fetch(request, bun.requestIP(request)?.address),
  })
  return { url: server.url, stop: (force) => stopBun(server, force) }
}

/**
 * Bun closes the connections at once when forced, but that promise can stay
 * pending while a stream is still waiting for data, so only a graceful stop
 * is awaited.
 */
async function stopBun(server: Bun.Server<unknown>, force: boolean) {
  const stopped = server.stop(force)
  if (!force) await stopped
}

/**
 * A file on disk as a standard `Blob`: read lazily, streamed when sent. A
 * file inside this executable (see `compileExecutable`) carries the
 * executable's date: Bun gives embedded files none, and they changed last
 * when it was made.
 */
export function fileBlob(path: string): DiskFile {
  const file = Bun.file(path)
  if (!insideExecutable(path)) return file
  const lastModified = statSync(process.execPath).mtimeMs
  return new File([file], basename(path), { lastModified })
}

/**
 * Where a path really is, its links resolved. A file inside this
 * executable is where it says: Bun embeds no links, and node's `realpath`
 * doesn't see those files.
 */
export async function realPath(path: string): Promise<string> {
  return insideExecutable(path) ? path : realpath(path)
}

/** The folder a build has inside an executable `compileExecutable` made: Bun names an embedded folder by its own name. */
export const EMBEDDED_BUILD = 'nexo-build'

/**
 * One executable from the production entry: Bun's runtime, the entry with
 * everything it imports, and the folder `embed` (a build: `public/` and
 * `server/manifest.json`) inside it, where `builtFolder` finds it. It
 * loads no `.env` and no `bunfig.toml` when it runs: its variables and
 * settings come from whoever starts it, not from the folder it runs in.
 * Returns the executable's path (on Windows Bun adds `.exe`).
 *
 *   await compileExecutable('./src/main.ts', { outfile: 'dist/server/museum', embed: 'stage/nexo-build' })
 */
export async function compileExecutable(
  entry: string,
  options: { outfile: string; embed: string },
): Promise<string> {
  if (basename(options.embed) !== EMBEDDED_BUILD)
    throw new Error(
      `dock: compileExecutable: the folder to embed must be named ${EMBEDDED_BUILD}, so builtFolder finds it`,
    )
  const built = await Bun.build({
    entrypoints: [entry],
    target: 'bun',
    format: 'esm',
    compile: {
      outfile: options.outfile,
      assets: [options.embed],
      autoloadDotenv: false,
      autoloadBunfig: false,
    },
  })
  if (!built.success)
    throw new Error(`dock: can't compile ${entry}:\n${built.logs.join('\n')}`)
  return built.outputs[0]!.path
}

/**
 * Where the build `listen({ built: dir })` names is: inside this
 * executable when it holds one (`compileExecutable`), else `dir`.
 */
export function builtFolder(dir: string): string {
  if (!Bun.isStandaloneExecutable) return dir
  const inside = join(import.meta.dir, EMBEDDED_BUILD)
  return existsSync(join(inside, 'server', 'manifest.json')) ? inside : dir
}

/** Whether a path names a file embedded in this executable (`/$bunfs/root/…`); never outside one. */
function insideExecutable(path: string): boolean {
  if (!Bun.isStandaloneExecutable) return false
  const root = import.meta.dir
  return path === root || path.startsWith(root + sep)
}

/**
 * A picture's width and height, as it shows (a JPEG's EXIF orientation
 * applied), read from its header alone. JPEG, PNG, WebP, GIF and BMP.
 *
 *   await imageSize('public/photos/hero.jpg') // { width: 1920, height: 1080 }
 */
export async function imageSize(
  file: string,
): Promise<{ width: number; height: number }> {
  const { width, height } = await readImage(file, (image) => image.metadata())
  return { width, height }
}

/**
 * A picture made `width` pixels wide (its height keeping the proportion) and
 * encoded as a lossy WebP; never wider than the picture itself, so `width`
 * and `height` say what came out.
 *
 *   await webpAt('public/photos/hero.jpg', 480) // { width: 480, height: 270, bytes }
 */
export async function webpAt(
  file: string,
  width: number,
): Promise<{ width: number; height: number; bytes: Uint8Array }> {
  return readImage(file, async (image) => {
    const resized = image
      .resize(width, undefined, { withoutEnlargement: true })
      .webp()
    const bytes = await resized.bytes()
    return { width: resized.width, height: resized.height, bytes }
  })
}

/**
 * A blurred picture of about 32 pixels to show while the real one loads: a
 * ThumbHash drawn as a PNG, as a `data:` URL of some 400–700 bytes.
 *
 *   await imagePlaceholder('public/photos/hero.jpg') // 'data:image/png;base64,…'
 */
export async function imagePlaceholder(file: string): Promise<string> {
  return readImage(file, (image) => image.placeholder())
}

/** `Bun.file` reads a file inside this executable too; Bun's error code goes into the message, Bun's error into its cause. */
async function readImage<T>(
  file: string,
  use: (image: Bun.Image) => Promise<T>,
): Promise<T> {
  try {
    return await use(new Bun.Image(Bun.file(file)))
  } catch (error) {
    const code =
      error instanceof Error && 'code' in error
        ? String(error.code)
        : String(error)
    throw new Error(`dock: can't read the image ${file} (${code})`, {
      cause: error,
    })
  }
}

/** A file on disk as a Blob that also knows when it last changed (ms since the epoch). */
export interface DiskFile extends Blob {
  readonly lastModified: number
}

/**
 * The condition Nexo's `exports` give its `.ts` under, for the scripts
 * bundled here: they read Nexo as written, the code Bun's runtime runs,
 * never a `dist/` that may lag behind it. Bun's bundler for the browser
 * takes no `bun` condition, and that one would also pick other packages'
 * Bun-only builds.
 */
const NEXO_SOURCE = ['nexo-source']

/**
 * One browser-ready script from a TypeScript entry file and everything it
 * imports, types stripped, nothing minified: the one transformation client
 * code goes through. Bun's bundler does it in memory. `publicEnv` (the
 * `public` of windmill's `declareEnv`) is written into the script as
 * `__nexoPublicEnv`, where `declareEnv` reads it on the page.
 *
 *   await bundleForBrowser('./src/client.ts', { publicEnv: env.public })
 */
export async function bundleForBrowser(
  entry: string,
  options: { publicEnv?: Readonly<Record<string, string>> } = {},
): Promise<string> {
  const { publicEnv } = options
  const built = await Bun.build({
    entrypoints: [entry],
    target: 'browser',
    format: 'esm',
    conditions: NEXO_SOURCE,
    define: publicEnv && { __nexoPublicEnv: JSON.stringify(publicEnv) },
  })
  if (!built.success)
    throw new Error(`dock: can't bundle ${entry}:\n${built.logs.join('\n')}`)
  return built.outputs[0]!.text()
}

/**
 * The `bun` command run as a child process, as a terminal would: through
 * Node's `child_process`, so code that runs on Node (a Vite started with
 * `node`) can still bundle with Bun. Under Bun it runs this same Bun; under
 * Node, the `bun` on `PATH`. Its errors always reach this process's own
 * stderr; its other output only when `output` is `'all'`. Resolves with its
 * exit code; `signal` stops it.
 *
 *   await runBun(['build', './src/a.ts', '--outdir=dist'], { cwd, output: 'errors' })
 */
export function runBun(
  args: readonly string[],
  options: { cwd: string; output: 'all' | 'errors'; signal?: AbortSignal },
): Promise<number> {
  const bun = process.versions.bun ? process.execPath : 'bun'
  const output = options.output === 'all' ? 'inherit' : 'ignore'
  const child = spawn(bun, args, {
    cwd: options.cwd,
    signal: options.signal,
    stdio: ['ignore', output, 'inherit'],
  })
  return new Promise((done, fail) => {
    child.on('close', (code) => done(code ?? 1))
    child.on('error', (error: NodeJS.ErrnoException) => {
      if (error.name === 'AbortError') return // stopped on purpose: `close` follows
      const why =
        error.code === 'ENOENT'
          ? 'bun is not installed: install it (https://bun.sh) or put it on PATH'
          : `can't run bun (${error.code ?? error.message})`
      fail(new Error(`dock: ${why}`, { cause: error }))
    })
  })
}

/** One file a bundle made: where it goes inside the output folder, its bytes, the entry it was built from (`null` for chunks, maps and copied files), and the files it imports statically (`import … from`) and with `import()`, by their `path`. */
export interface BundledFile {
  path: string
  bytes: Uint8Array
  entry: string | null
  imports: readonly string[]
  dynamicImports: readonly string[]
}

/** How `bundleToFiles` bundles. */
export interface BundleOptions {
  target: 'browser' | 'bun'
  /**
   * Output names, in Bun's tokens: `[dir]`, `[name]`, `[hash]`, `[ext]`.
   * Chunks and files the code names (`url(./bg.png)`) take their own.
   */
  naming: { entry: string; chunk?: string; asset?: string }
  /** The folder `[dir]` counts from; the entries' common folder when unset. */
  root?: string
  minify?: boolean
  /** Code shared by several entries, or loaded with `import()`, goes in chunks of its own. */
  splitting?: boolean
  /** `'external'`: a `.map` next to each script that the script doesn't name. */
  sourcemap?: 'none' | 'external' | 'linked'
  /** Written into the bundle as `__nexoPublicEnv` (see `bundleForBrowser`). */
  publicEnv?: Readonly<Record<string, string>>
  /** Written into the bundle as `__nexoBuilt`, where windmill's service worker pieces read the list of what the build made. */
  built?: {
    readonly version: string
    readonly immutable: readonly string[]
    readonly pages: readonly string[]
  }
  /** `'esm'` (the default), or `'iife'`: one classic script, as a service worker registered without `type: 'module'` loads. */
  format?: 'esm' | 'iife'
  /** Import paths left as written: `'/*'` keeps a stylesheet's site paths (`url(/logo.svg)`). */
  external?: string[]
}

/**
 * Entry files bundled for production — scripts, stylesheets or a server —
 * as the files Bun writes for them, in memory: nothing lands next to the
 * app. Bun writes them into a temporary folder first, because the files a
 * stylesheet names (`url(./bg.png)`) are only written to disk.
 *
 *   await bundleToFiles(['./src/client.ts'], {
 *     target: 'browser',
 *     naming: { entry: '[dir]/[name]-[hash].[ext]' },
 *     minify: true,
 *   })
 */
export async function bundleToFiles(
  entries: readonly string[],
  options: BundleOptions,
): Promise<BundledFile[]> {
  const { publicEnv, built: builtList } = options
  const define: Record<string, string> = {}
  if (publicEnv) define.__nexoPublicEnv = JSON.stringify(publicEnv)
  if (builtList) define.__nexoBuilt = JSON.stringify(builtList)
  const outdir = await mkdtemp(join(tmpdir(), 'nexo-bundle-'))
  try {
    const built = await Bun.build({
      entrypoints: [...entries],
      outdir,
      target: options.target,
      conditions: NEXO_SOURCE,
      format: options.format ?? 'esm',
      root: options.root,
      minify: options.minify ?? false,
      splitting: options.splitting ?? false,
      sourcemap: options.sourcemap ?? 'none',
      naming: options.naming,
      external: options.external,
      define,
      metafile: true,
    })
    if (!built.success)
      throw new Error(
        `dock: can't bundle ${entries.join(', ')}:\n${built.logs.join('\n')}`,
      )

    // which output each entry became, and what each output imports: the metafile names outputs from the folder, entries from where Bun runs
    const entryOf = new Map<string, string>()
    const importsOf = new Map<string, { kind: string; path: string }[]>()
    const given = new Map(entries.map((entry) => [resolve(entry), entry]))
    for (const [output, { entryPoint, imports }] of Object.entries(
      built.metafile?.outputs ?? {},
    )) {
      const entry = entryPoint && given.get(resolve(entryPoint))
      if (entry) entryOf.set(join(outdir, output), entry)
      importsOf.set(
        join(outdir, output),
        imports.map((imported) => ({
          kind: imported.kind,
          path: relative(outdir, join(outdir, imported.path)),
        })),
      )
    }
    const importedAs = (path: string, kind: string) =>
      (importsOf.get(path) ?? [])
        .filter((imported) => imported.kind === kind)
        .map((imported) => imported.path)

    const written = await readdir(outdir, {
      recursive: true,
      withFileTypes: true,
    })
    return await Promise.all(
      written
        .filter((file) => file.isFile())
        .map(async (file) => {
          const path = join(file.parentPath, file.name)
          return {
            path: relative(outdir, path),
            bytes: new Uint8Array(await readFile(path)),
            entry: entryOf.get(path) ?? null,
            imports: importedAs(path, 'import-statement'),
            dynamicImports: importedAs(path, 'dynamic-import'),
          }
        }),
    )
  } finally {
    await rm(outdir, { recursive: true, force: true })
  }
}
