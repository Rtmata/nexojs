// bun run build: writes dist/, the server and what it serves.
import { build } from '@nexoamigos/nexo/windmill'
import { server } from './app'

await build({ server, entry: './src/main.ts', out: 'dist' })
