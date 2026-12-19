// Production: `bun run build` bundles this file into dist/server/index.js,
// which `bun run start` runs; it serves the build and stops cleanly when
// the system asks it to.
import { whenAskedToStop } from '@nexoamigos/nexo/windmill'
import { server } from './app'

server.listen(3000, { built: './dist', signal: whenAskedToStop() })
