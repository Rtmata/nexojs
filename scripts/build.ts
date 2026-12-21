/**
 * Nexo built for everything that isn't Bun, into the package's `dist/`:
 * the `.js` of every subpath (the same build `buildNexo()`, windmill/vite,
 * runs when an app's Vite starts, from
 * packages/nexo/src/server/windmill/package-build.ts) and the `.d.ts`
 * beside it, from TypeScript. An earlier build in the folder is emptied
 * first, so none of its files is left to be packed. `prepack` runs it.
 *
 *   bun run build                     once, into packages/nexo/dist
 *   bun run build --watch             again on every change, until Ctrl+C
 *   bun run build --outdir=<folder>   somewhere else: a new or empty folder, or an earlier build
 */
import {
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import {
  buildPackage,
  watchPackage,
} from '../packages/nexo/src/server/windmill/package-build'
import { whenAskedToStop } from '../packages/nexo/src/server/windmill/stop'

const PACKAGE = resolve(import.meta.dir, '../packages/nexo')
const TSC = resolve(import.meta.dir, '../node_modules/.bin/tsc')
const OUTDIR_FLAG = '--outdir='

// relative to the package, where bun build and tsc run; absoluteOutdir is the same folder from anywhere
const outdir =
  Bun.argv.find((a) => a.startsWith(OUTDIR_FLAG))?.slice(OUTDIR_FLAG.length) ??
  'dist'
const absoluteOutdir = resolve(PACKAGE, outdir)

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

/** After each `bun build`: when it succeeded, writes the `.d.ts` with tsc and prints how both went. Returns whether both succeeded. */
function afterBuild(code: number): boolean {
  if (code !== 0) {
    console.log(`bun build failed (exit ${code})`)
    return false
  }

  // the .d.ts of every source file, from tsc, their imports as Node's resolution (nodenext) asks for them
  const tsc = Bun.spawnSync(
    [TSC, '-p', 'tsconfig.build.json', '--outDir', outdir],
    { cwd: PACKAGE, stdout: 'inherit', stderr: 'inherit' },
  )
  for (const path of new Bun.Glob('**/*.d.ts').scanSync(absoluteOutdir)) {
    const file = join(absoluteOutdir, path)
    const declarations = readFileSync(file, 'utf8')
    writeFileSync(file, withJsExtensions(declarations, dirname(file)))
  }

  const typed = tsc.exitCode === 0
  console.log(typed ? 'built' : 'built; tsc found errors (above)')
  return typed
}

// emptied when it is packages/nexo/dist or holds an earlier build (keep's module, which every build writes); any other folder with files is refused, so a mistyped --outdir deletes nothing
const mayEmpty =
  absoluteOutdir === join(PACKAGE, 'dist') ||
  existsSync(join(absoluteOutdir, 'server', 'keep', 'index.js'))
if (mayEmpty) rmSync(absoluteOutdir, { recursive: true, force: true })
else if (existsSync(absoluteOutdir) && readdirSync(absoluteOutdir).length > 0)
  throw new Error(
    `build: --outdir=${outdir} holds files but no build; give a new or empty folder, or one an earlier build wrote`,
  )

const built = afterBuild(await buildPackage(PACKAGE, { outdir, output: 'all' }))
// with --watch, a first build that fails is one more failed build: the next change tries again
if (!Bun.argv.includes('--watch')) process.exit(built ? 0 : 1)

await watchPackage(PACKAGE, {
  outdir,
  signal: whenAskedToStop(),
  output: 'all',
  built: afterBuild,
})
