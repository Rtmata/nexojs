/**
 * Nexo built for everything that isn't Bun, into the package's `dist/`:
 * the `.js` of every subpath (the same build `buildNexo()`, windmill/vite,
 * runs when an app's Vite starts, from
 * packages/nexo/src/server/windmill/package-build.ts) and the `.d.ts`
 * beside it, from TypeScript. The folder is emptied first, so no file of an
 * earlier build is left to be packed. `prepack` runs it.
 *
 *   bun run build                     once, into packages/nexo/dist
 *   bun run build --watch             again on every change, until Ctrl+C
 *   bun run build --outdir=<folder>   somewhere else
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import {
  buildPackage,
  watchPackage,
} from '../packages/nexo/src/server/windmill/package-build'
import { whenAskedToStop } from '../packages/nexo/src/server/windmill/stop'

const REPO = resolve(import.meta.dir, '..')
const PACKAGE = join(REPO, 'packages/nexo')
const TSC = join(REPO, 'node_modules/.bin/tsc')
const OUTDIR_FLAG = '--outdir='

// relative to the package, where bun build and tsc run; absoluteOutdir is the same folder from anywhere
const outdir =
  Bun.argv.find((a) => a.startsWith(OUTDIR_FLAG))?.slice(OUTDIR_FLAG.length) ??
  'dist'
const absoluteOutdir = resolve(PACKAGE, outdir)

/** Whether `path` is `folder` or somewhere inside it. */
function isWithin(folder: string, path: string): boolean {
  const way = relative(folder, path)
  return way !== '..' && !way.startsWith(`..${sep}`) && !isAbsolute(way)
}

/** A relative import in a `.d.ts`: `from './x'`, `import('./x')`, `import('..')`. */
const RELATIVE_IMPORT =
  /(\bfrom\s+|\bimport\s*\(\s*)(['"])(\.\.?(?:\/[^'"]*)?)\2/g

/**
 * A `.d.ts`'s relative imports with the extension Node's resolution
 * (`moduleResolution: nodenext`) asks for: `./x` → `./x.js`, a folder
 * `./x` or `..` → `./x/index.js` or `../index.js`. tsc writes them as the
 * source does, without one. Comment lines (a JSDoc example) stay as they
 * are.
 */
function withJsExtensions(declarations: string, folder: string): string {
  return declarations
    .split('\n')
    .map((line) => {
      if (/^\s*(\*|\/\/|\/\*)/.test(line)) return line
      return line.replace(RELATIVE_IMPORT, (whole, before, quote, path) => {
        const target = resolve(folder, path)
        const onlyFolder = path === '.' || path === '..'
        if (!onlyFolder && existsSync(`${target}.d.ts`))
          return `${before}${quote}${path}.js${quote}`
        if (existsSync(join(target, 'index.d.ts')))
          return `${before}${quote}${path}/index.js${quote}`
        return whole // a path with its extension already
      })
    })
    .join('\n')
}

/** The `.d.ts` of every source file into `outdir`, imports Node resolves; says whether TypeScript emitted them without errors. */
function buildTypes(): boolean {
  const tsc = Bun.spawnSync(
    [TSC, '-p', 'tsconfig.build.json', '--outDir', outdir],
    { cwd: PACKAGE, stdout: 'inherit', stderr: 'inherit' },
  )
  for (const path of new Bun.Glob('**/*.d.ts').scanSync(absoluteOutdir)) {
    const file = join(absoluteOutdir, path)
    const declarations = readFileSync(file, 'utf8')
    writeFileSync(file, withJsExtensions(declarations, dirname(file)))
  }
  return tsc.exitCode === 0
}

/** After each `bun build`: the `.d.ts` if it built, and what came of both, said. Says whether both did. */
function afterBuild(code: number): boolean {
  if (code !== 0) {
    console.log(`bun build failed (exit ${code})`)
    return false
  }
  const typed = buildTypes()
  console.log(typed ? 'built' : 'built; tsc found errors (above)')
  return typed
}

// emptied first, so in the repository only packages/nexo/dist or a folder in it (a mistyped --outdir can't take src/ or .git), and never a folder holding the repository
if (
  isWithin(absoluteOutdir, REPO) ||
  (isWithin(REPO, absoluteOutdir) &&
    !isWithin(join(PACKAGE, 'dist'), absoluteOutdir))
)
  throw new Error(
    `build: --outdir=${outdir} won't be emptied: in the repository only packages/nexo/dist or a folder in it is`,
  )
rmSync(absoluteOutdir, { recursive: true, force: true })

const built = afterBuild(await buildPackage(PACKAGE, { outdir, output: 'all' }))
// with --watch, a first build that fails is one more failed build: the next change tries again
if (!Bun.argv.includes('--watch')) process.exit(built ? 0 : 1)

await watchPackage(PACKAGE, {
  outdir,
  signal: whenAskedToStop(),
  output: 'all',
  built: afterBuild,
})
