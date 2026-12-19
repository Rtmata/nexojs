// bun run build: writes the site to dist/public/, plain files for any
// static host. A broken link stops the build and lists what is wrong.
import { build } from '@nexoamigos/nexo/windmill'
import { server } from './app'

await build({ server, entry: './src/main.ts', out: 'dist', target: 'static' })
