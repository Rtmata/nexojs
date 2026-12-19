/**
 * Nexo built for everything that isn't Bun, into the package's `dist/`:
 * the `.js` of every subpath (the same build `nexoClient()`, windmill/vite,
 * runs when an app's Vite starts, from
 * packages/nexo/src/server/windmill/package-build.ts) and the `.d.ts`
 * beside it, from TypeScript. The folder is emptied first, so no file of an
 * earlier build is left to be packed. `prepack` runs it.
 *
 *   bun run build                     once, into packages/nexo/dist
 *   bun run build --watch             again on every change, until Ctrl+C
 *   bun run build --outdir=<folder>   somewhere else
 */
import { rmSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import {
  buildPackage,
  watchPackage,
} from '../packages/nexo/src/server/windmill/package-build'
import { whenAskedToStop } from '../packages/nexo/src/server/windmill/stop'

const PACKAGE = resolve(import.meta.dir, '../packages/nexo')
const TSC = resolve(import.meta.dir, '../node_modules/.bin/tsc')
const OUTDIR_FLAG = '--outdir='

const outdir =
  Bun.argv.find((a) => a.startsWith(OUTDIR_FLAG))?.slice(OUTDIR_FLAG.length) ??
  'dist'

/** The `.d.ts` of every source file into `outdir`; says whether TypeScript emitted them without errors. */
function buildTypes(): boolean {
  const tsc = Bun.spawnSync(
    [TSC, '-p', 'tsconfig.build.json', '--outDir', outdir],
    { cwd: PACKAGE, stdout: 'inherit', stderr: 'inherit' },
  )
  return tsc.exitCode === 0
}

// a fresh folder; never the package itself or a folder holding it
const out = resolve(PACKAGE, outdir)
if (!relative(out, PACKAGE).startsWith('..'))
  throw new Error(`build: --outdir=${outdir} would empty the package itself`)
rmSync(out, { recursive: true, force: true })

const code = await buildPackage(PACKAGE, { outdir, output: 'all' })
if (code !== 0) process.exit(code)
if (!buildTypes()) process.exit(1)
if (!Bun.argv.includes('--watch')) process.exit(0)

await watchPackage(PACKAGE, {
  outdir,
  signal: whenAskedToStop(),
  output: 'all',
  built: (code) => {
    if (code !== 0) return console.log(`bun build failed (exit ${code})`)
    console.log(buildTypes() ? 'built' : 'built; tsc found errors (above)')
  },
})
