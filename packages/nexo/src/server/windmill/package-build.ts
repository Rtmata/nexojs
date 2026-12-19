import { watch } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { runBun } from '../dock/bun'

/**
 * Nexo built for everything that isn't Bun (Node, Vite, other bundlers):
 * one `bun build` of every subpath in the package's `exports`, each piece
 * a pattern matches included, with `splitting` so code they share
 * (omino's `Element`) exists once. ESM, nothing minified. Each subpath's
 * `bun` condition is its `.ts`; `default` is the `.js` built here, in
 * `dist/` (`types`, the `.d.ts` beside it, comes from TypeScript: the
 * repo's `scripts/build.ts`). Used by `nexoClient()` (`windmill/vite`) and
 * by the repo's `bun run build`.
 */

/**
 * A subpath in `exports`: its source, under `nexo-source` (what Nexo's own
 * bundles for the browser read) and `bun` (what Bun's runtime reads), and
 * its build in `dist/` for the rest.
 */
export type ExportTarget = {
  'nexo-source': string
  bun: string
  types: string
  default: string
}

/**
 * Each subpath's source, from the one list there is: `exports`. A pattern
 * (`./src/client/panel/pieces/*.ts`) stands for every file it matches;
 * its `*` may hold a `/`, as in Node's own patterns
 * (`theater/easing/back`), so the files are looked for at any depth.
 *
 *   await packageModules('packages/nexo') // ['./src/shared/boat/index.ts', …]
 */
export async function packageModules(packageDir: string): Promise<string[]> {
  const pkg = JSON.parse(
    await readFile(join(packageDir, 'package.json'), 'utf8'),
  )
  const sources = Object.values(
    pkg.exports as Record<string, ExportTarget>,
  ).map((target) => target.bun)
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
 * The arguments of `bun build` that turn the modules into `outdir`, their
 * paths under `src/` kept (`src/client/boat/index.ts` →
 * `<outdir>/client/boat/index.js`). Run from the package's folder. Target
 * `node`, not `browser`: the server modules import Node's built-ins, and
 * for the client modules both targets write the same code.
 */
export function packageBuildArgs(
  modules: readonly string[],
  options: { outdir: string },
): string[] {
  return [
    'build',
    ...modules,
    '--target=node',
    '--format=esm',
    '--splitting',
    '--root=src',
    `--outdir=${options.outdir}`,
  ]
}

/**
 * The modules built once into `outdir` (inside `packageDir`), listed
 * afresh from `exports`, so a new piece or subpath is in. Resolves with
 * `bun build`'s exit code; its errors reach this process's stderr.
 *
 *   await buildPackage('packages/nexo', { outdir: 'dist' }) // 0
 */
export async function buildPackage(
  packageDir: string,
  options: { outdir: string; output?: 'all' | 'errors' },
): Promise<number> {
  const modules = await packageModules(packageDir)
  return runBun(packageBuildArgs(modules, options), {
    cwd: packageDir,
    output: options.output ?? 'errors',
  })
}

/** How long a burst of changes (an editor saving several files, a branch switch) has to go quiet before one build runs, in ms. */
const QUIET_MS = 50

/**
 * Builds the modules again on every change, watching from this
 * process (`fs.watch`, recursive) the package's `src/` and its
 * `package.json`: no child process is left behind when this one ends,
 * and each build lists the modules again. A burst of changes makes one
 * build, once it goes quiet; a change during a build makes one more after
 * it. `built` gets each build's exit code. Aborting `signal` stops
 * watching; the promise resolves once a build under way has finished.
 *
 *   const stop = new AbortController()
 *   const stopped = watchPackage('packages/nexo', { outdir: 'dist', signal: stop.signal, built: (code) => … })
 */
export function watchPackage(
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
    building = buildPackage(packageDir, options)
      .catch((error) => {
        console.error(
          `windmill: watchPackage: Nexo's modules couldn't be built (${(error as Error)?.message ?? error}); fix it and save again`,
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
  config(config: unknown, env: { command: 'build' | 'serve' }): void
  buildStart(): Promise<void>
  closeBundle(): Promise<void>
}

/**
 * The plugin `nexoClient()` gives, for the package in `packageDir`: when
 * Vite starts (dev or build) it builds the modules into `dist/` once and
 * waits for them; in dev it then watches Nexo's sources from Vite's own
 * process (`watchPackage`) and builds them again on every change, until
 * Vite closes. Vite reads `dist/` by itself: it is each subpath's
 * `default`.
 */
export function packageBuildPlugin(packageDir: string): NexoClientPlugin {
  let command: 'build' | 'serve' = 'build'
  // Vite calls buildStart once per environment: one build is enough for all
  let started: Promise<void> | null = null
  let watching: { stop: AbortController; stopped: Promise<void> } | null = null

  async function start() {
    // build once, so Vite reads current files from its first request
    const code = await buildPackage(packageDir, { outdir: 'dist' })
    if (code !== 0)
      throw new Error(
        `windmill: nexoClient: bun build failed (exit ${code}) building Nexo's modules in ${packageDir}; its errors are above`,
      )

    // in dev, build again on every change while Vite runs; a failed build's errors are on stderr, and the next change tries again
    if (command === 'serve') {
      const stop = new AbortController()
      const stopped = watchPackage(packageDir, {
        outdir: 'dist',
        signal: stop.signal,
        built: () => {},
      })
      watching = { stop, stopped }
    }
  }

  return {
    name: 'nexo-client',
    config(_, env) {
      command = env.command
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
