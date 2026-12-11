import { fileURLToPath } from 'node:url'
// `.ts` written out: under a Vite that Node runs, Node loads this file itself, stripping types, and finds only the paths as written
import { clientBuildPlugin, type NexoClientPlugin } from './client-build.ts'

/**
 * A Vite plugin that keeps Nexo's client modules built for the app's Vite:
 * it adds the `nexo-built` condition, so Vite reads them from the
 * package's `dist/`, builds them when Vite starts, and in dev builds them
 * again on every change in Nexo's sources. It needs Bun to build, also
 * when Vite runs on Node.
 *
 *   // vite.config.js
 *   import { nexoClient } from '@nexoamigos/nexo/windmill/vite'
 *   export default defineConfig({ plugins: [nexoClient(), sveltekit()] })
 */
export function nexoClient(): NexoClientPlugin {
  return clientBuildPlugin(fileURLToPath(new URL('../../..', import.meta.url)))
}

export type { NexoClientPlugin }
