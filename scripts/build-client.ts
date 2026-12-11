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
  clientModules,
  watchClient,
} from '../packages/nexo/src/server/windmill/client-build'
import { whenAskedToStop } from '../packages/nexo/src/server/windmill/stop'

const PACKAGE = resolve(import.meta.dir, '../packages/nexo')

/** Each built subpath's source, from the package's `exports`. */
export async function entries(): Promise<string[]> {
  return clientModules(PACKAGE)
}

if (import.meta.main) {
  const outdir =
    Bun.argv.find((a) => a.startsWith('--outdir='))?.slice(9) ?? 'dist'
  const code = await buildClient(PACKAGE, { outdir, output: 'all' })
  if (!Bun.argv.includes('--watch')) process.exit(code)
  await watchClient(PACKAGE, {
    outdir,
    signal: whenAskedToStop(),
    output: 'all',
    built: (code) =>
      console.log(code === 0 ? 'built' : `bun build failed (exit ${code})`),
  })
}
