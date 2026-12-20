// bun run start: http://localhost:3000 serves the build's files first, then
// the router for anything the build didn't write, to look at the build
// before publishing. Only dist/public/ is published: a page that shows here
// but isn't in it answers 404 on the static host.
import { whenAskedToStop } from '@nexoamigos/nexo/windmill'
import { server } from './app'

server.listen(3000, { built: './dist', signal: whenAskedToStop() })
