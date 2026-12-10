# windmill

What turns an app's source into what ships, and what it needs to run there. The windmill of The Witness's town turns raw material into what is carried away.

## Environment variables

```ts
// src/env.ts
import { declareEnv } from '@nexoamigos/nexo/windmill/env'

export const env = declareEnv({
  MUSEUM_DB: { required: true },
  SITE_NAME: { public: true, default: 'Gaming Reservoir' },
})
```

- Every variable the app reads is declared here and read once, when this file runs. On the server the values come from `process.env`; a `required` one that is missing throws then, naming it (`windmill: MUSEUM_DB is missing; set it before starting`), instead of failing later where it is used. `default` stands in when a variable is unset; a value that can't be missing is typed `string`, any other `string | undefined`.
- Only variables marked `public` reach the page. Pass the result to keep, `keep({ router, env })`, and the client bundle carries their values; on the page, reading a private one throws (`windmill: MUSEUM_DB is server-only; mark it public to use it on the page`). Never mark a secret public: the page's source shows it.
- `env.public` is what the page's bundle carries: the public variables and their values.
- In development Bun loads `.env` by itself. A compiled binary does not: give it its variables from the service that runs it (systemd's `EnvironmentFile`, Docker's `--env-file`).
- Import it from `@nexoamigos/nexo/windmill/env`, which the page can import too; `@nexoamigos/nexo/windmill` is the server's.

## Stopping

```ts
// src/main.ts
import { whenAskedToStop } from '@nexoamigos/nexo/windmill'

server.listen(3000, { signal: whenAskedToStop() })
```

`whenAskedToStop()` gives a signal aborted when the process is asked to stop: SIGTERM, what systemd and Docker send, or SIGINT, Ctrl+C. keep then stops taking new requests and lets the running ones finish (`stop({ grace })`). Asked a second time while stopping, the process exits at once (143 for SIGTERM, 130 for SIGINT, as shells count them). Combine it with a signal of your own with `AbortSignal.any([whenAskedToStop(), mine])`.
