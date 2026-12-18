/**
 * Nexo's client modules built for apps whose bundler isn't Bun, by hand:
 * the same build `nexoClient()` (windmill/vite) runs when an app's Vite
 * starts, from packages/nexo/src/server/windmill/client-build.ts.
 *
 *   bun run build:client                     once, into packages/nexo/dist
 *   bun run build:client --watch             again on every change, until Ctrl+C
 *   bun run build:client --outdir=<folder>   somewhere else
 */
import { resolve } from 'node:path'
import {
  buildClient,
  watchClient,
} from '../packages/nexo/src/server/windmill/client-build'
import { whenAskedToStop } from '../packages/nexo/src/server/windmill/stop'

const PACKAGE = resolve(import.meta.dir, '../packages/nexo')
const OUTDIR_FLAG = '--outdir='

const outdir =
  Bun.argv.find((a) => a.startsWith(OUTDIR_FLAG))?.slice(OUTDIR_FLAG.length) ??
  'dist'
const code = await buildClient(PACKAGE, { outdir, output: 'all' })
if (!Bun.argv.includes('--watch')) process.exit(code)
await watchClient(PACKAGE, {
  outdir,
  signal: whenAskedToStop(),
  output: 'all',
  built: (code) =>
    console.log(code === 0 ? 'built' : `bun build failed (exit ${code})`),
})
