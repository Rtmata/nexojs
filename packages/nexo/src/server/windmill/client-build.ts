import { watch } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
// `.ts` written out: under a Vite that Node runs, Node loads these files itself, stripping types, and finds only the paths as written
import { runBun } from '../dock/bun.ts'

/**
 * Nexo's client modules built for an app whose bundler isn't Bun (Archive's
 * Vite): one `bun build` of every subpath marked `nexo-built` in the
 * package's `exports`, each piece a pattern matches included, with
 * `splitting` so code they share (omino's `Element`) exists once. The same
 * transform as bridge's script: target browser, ESM, nothing minified. The
 * app's Vite reads the files from `dist/` through the `nexo-built`
 * condition. Used by `nexoClient()` (`windmill/vite`) and by the repo's
 * `bun run build:client`.
 */

const CONDITION = 'nexo-built'

/**
 * Vite's own client conditions, as Vite 6 and later document them
 * (`defaultClientConditions`): a list a plugin gives replaces them, so it
 * carries them along. Nexo imports nothing from Vite.
 */
const VITE_CLIENT_CONDITIONS = ['module', 'browser', 'development|production']

type Exports = Record<string, string | Record<string, unknown>>

/**
 * Each built subpath's source, from the one list there is: `exports`. A
 * pattern (`./src/client/panel/pieces/*.ts`) stands for every file it
 * matches; its `*` may hold a `/`, as in Node's own patterns
 * (`theater/easing/back`), so the files are looked for at any depth.
 *
 *   await clientModules('packages/nexo') // ['./src/shared/boat/index.ts', …]
 */
export async function clientModules(packageDir: string): Promise<string[]> {
  const pkg = JSON.parse(
    await readFile(join(packageDir, 'package.json'), 'utf8'),
  )
  const sources = Object.values(pkg.exports as Exports)
    .filter((target) => typeof target === 'object' && CONDITION in target)
    .map((target) => (target as { default: string }).default)
  const files = await Promise.all(
    sources.map(async (source) => {
      if (!source.includes('*')) return [source]
      const [before, after] = source.split('*') as [string, string]
      const folder = join(packageDir, before)
      const found = await readdir(folder, {
        recursive: true,
        withFileTypes: true,
      })
      return found
        .filter((file) => file.isFile() && file.name.endsWith(after))
        .map(
          (file) => before + relative(folder, join(file.parentPath, file.name)),
        )
        .sort()
    }),
  )
  return files.flat()
}

/**
 * The arguments of `bun build` that turn the client modules into `outdir`,
 * their paths under `src/` kept (`src/client/boat/index.ts` →
 * `<outdir>/client/boat/index.js`). Run from the package's folder.
 */
export function clientBuildArgs(
  modules: readonly string[],
  options: { outdir: string },
): string[] {
  return [
    'build',
    ...modules,
    '--target=browser',
    '--format=esm',
    '--splitting',
    '--root=src',
    `--outdir=${options.outdir}`,
  ]
}

/**
 * The client modules built once into `outdir` (inside `packageDir`),
 * listed afresh from `exports`, so a new piece or subpath is in. Resolves
 * with `bun build`'s exit code; its errors reach this process's stderr.
 *
 *   await buildClient('packages/nexo', { outdir: 'dist' }) // 0
 */
export async function buildClient(
  packageDir: string,
  options: { outdir: string; output?: 'all' | 'errors' },
): Promise<number> {
  const modules = await clientModules(packageDir)
  return runBun(clientBuildArgs(modules, options), {
    cwd: packageDir,
    output: options.output ?? 'errors',
  })
}

/** How long a burst of changes (an editor saving several files, a branch switch) has to go quiet before one build runs, in ms. */
const QUIET_MS = 50

/**
 * Builds the client modules again on every change, watching from this
 * process (`fs.watch`, recursive) the package's `src/` and its
 * `package.json`: no child process is left behind when this one ends,
 * and each build lists the modules again. A burst of changes makes one
 * build, once it goes quiet; a change during a build makes one more after
 * it. `built` gets each build's exit code. Aborting `signal` stops
 * watching; the promise resolves once a build under way has finished.
 *
 *   const stop = new AbortController()
 *   const stopped = watchClient('packages/nexo', { outdir: 'dist', signal: stop.signal, built: (code) => … })
 */
export function watchClient(
  packageDir: string,
  options: {
    outdir: string
    signal: AbortSignal
    built: (code: number) => void
    output?: 'all' | 'errors'
  },
): Promise<void> {
  const { signal } = options
  let timer: ReturnType<typeof setTimeout> | undefined
  let building: Promise<void> | null = null
  let changedMeanwhile = false

  const run = async () => {
    if (signal.aborted) return
    if (building) {
      changedMeanwhile = true
      return
    }
    // one build, its code to `built`; one that throws (a package.json saved halfway) is said on stderr and counts as failed, and the next change tries again
    building = buildClient(packageDir, options)
      .catch((error) => {
        console.error(
          `windmill: watchClient: the client modules couldn't be built (${(error as Error)?.message ?? error}); fix it and save again`,
        )
        return 1
      })
      .then(options.built)
    try {
      await building
    } finally {
      building = null
    }
    if (changedMeanwhile) {
      changedMeanwhile = false
      later()
    }
  }
  const later = () => {
    clearTimeout(timer)
    timer = setTimeout(run, QUIET_MS)
  }

  // the sources at any depth, and package.json (watched through its folder: an editor that saves by replacing the file would end a watch on the file itself)
  const sources = watch(join(packageDir, 'src'), { recursive: true, signal })
  sources.on('change', later)
  const folder = watch(packageDir, { signal })
  folder.on('change', (_, name) => {
    if (name === 'package.json') later()
  })

  return new Promise((done) => {
    const stop = async () => {
      clearTimeout(timer)
      await building?.catch(() => {}) // a `built` that threw has been thrown already
      done()
    }
    if (signal.aborted) stop()
    else signal.addEventListener('abort', stop, { once: true })
  })
}

/** What `nexoClient()` gives: a Vite plugin, as a plain object with Vite's hook names. */
export interface NexoClientPlugin {
  name: string
  config(
    config: { resolve?: { conditions?: string[] } },
    env: { command: 'build' | 'serve' },
  ): { resolve: { conditions: string[] } }
  buildStart(): Promise<void>
  closeBundle(): Promise<void>
}

/**
 * The plugin `nexoClient()` gives, for the package in `packageDir`: it adds
 * the `nexo-built` condition to Vite's client conditions; when Vite starts
 * (dev or build) it builds the client modules into `dist/` once and waits
 * for them; in dev it then watches Nexo's sources from Vite's own process
 * (`watchClient`) and builds them again on every change, until Vite closes.
 */
export function clientBuildPlugin(packageDir: string): NexoClientPlugin {
  let command: 'build' | 'serve' = 'build'
  // Vite calls buildStart once per environment: one build is enough for all
  let started: Promise<void> | null = null
  let watching: { stop: AbortController; stopped: Promise<void> } | null = null

  async function start() {
    // build once, so Vite reads current files from its first request
    const code = await buildClient(packageDir, { outdir: 'dist' })
    if (code !== 0)
      throw new Error(
        `windmill: nexoClient: bun build failed (exit ${code}) building Nexo's client modules in ${packageDir}; its errors are above`,
      )

    // in dev, build again on every change while Vite runs; a failed build's errors are on stderr, and the next change tries again
    if (command === 'serve') {
      const stop = new AbortController()
      const stopped = watchClient(packageDir, {
        outdir: 'dist',
        signal: stop.signal,
        built: () => {},
      })
      watching = { stop, stopped }
    }
  }

  return {
    name: 'nexo-client',
    config(config, env) {
      command = env.command
      const appConditions = config.resolve?.conditions
      // the app's own list stays (Vite concatenates the plugin's to it); without one, ours replaces Vite's defaults, so they come along
      const conditions = appConditions
        ? [CONDITION]
        : [CONDITION, ...VITE_CLIENT_CONDITIONS]
      return { resolve: { conditions } }
    },
    buildStart() {
      started ??= start()
      return started
    },
    async closeBundle() {
      if (!watching) return
      watching.stop.abort()
      await watching.stopped
      watching = null
    },
  }
}
