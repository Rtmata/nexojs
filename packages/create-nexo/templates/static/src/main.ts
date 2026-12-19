// bun run start: http://localhost:3000 serves dist/ as a static host
// would, to look at the build before publishing dist/public/.
import { whenAskedToStop } from '@nexoamigos/nexo/windmill'
import { server } from './app'

server.listen(3000, { built: './dist', signal: whenAskedToStop() })
