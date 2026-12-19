// bun run dev: http://localhost:3000, and the browser reloads when the
// server restarts. The only file that loads development tools.
import { witness } from '@nexoamigos/nexo/witness'
import { server } from './app'

server.use(witness())
server.listen(3000)
