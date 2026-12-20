import { fileURLToPath } from 'node:url'
import { packageBuildPlugin, type NexoBuildPlugin } from './package-build'

/**
 * A Vite plugin for an app that links Nexo from its source: it keeps the
 * package's `dist/`, which Vite reads, built from Nexo's sources. It
 * builds it when Vite starts, and in dev again on every change in them.
 * It needs Bun to build, also when Vite runs on Node. Nexo installed from
 * npm comes built: it needs no plugin.
 *
 *   // vite.config.js
 *   import { buildNexo } from '@nexoamigos/nexo/windmill/vite'
 *   export default defineConfig({ plugins: [buildNexo(), sveltekit()] })
 */
export function buildNexo(): NexoBuildPlugin {
  // the package's folder, three up from this file in src/server/windmill/ as from its build in dist/server/windmill/ (scripts/package.test.ts checks it from dist/)
  return packageBuildPlugin(fileURLToPath(new URL('../../..', import.meta.url)))
}

export type { NexoBuildPlugin }
