import { fileURLToPath } from 'node:url'
import { CLIENT_PATH } from '../../shared/bridge/vocabulary'
import type { Context } from '../../shared/http/types'
import { ClientScript } from '../scripts/client-script'

export { CLIENT_PATH }

/**
 * Client-side navigation by segments. The server part is small: it serves
 * the browser script at CLIENT_PATH and nothing else.
 *
 *   server.use(bridge())
 *
 * The page loads it itself — nothing is injected:
 *
 *   <script type="module" src="/_nexo/bridge.js"></script>
 *
 * The script is bundled from its TypeScript source as soon as `bridge()`
 * is called, and `listen()` waits for it through `onStart`, so a broken
 * client stops the server from starting. Then it is kept with an ETag, so
 * browsers revalidate for free.
 *
 * Under a Content Security Policy (keep's `securityHeaders`), the script itself is
 * `'self'`; the Speculation Rules it writes for `data-bridge-prefetch` on
 * links left to the browser are an inline script, which needs
 * `'inline-speculation-rules'` in `script-src` — without it the browser
 * ignores them, and only those: bridge's own prefetch is unaffected.
 *
 *   keep({ router, securityHeaders: { csp: { 'script-src': ["'self'", "'inline-speculation-rules'"] } } })
 */
export function bridge(): BridgeHooks {
  const script = new ClientScript(CLIENT_ENTRY)
  return {
    onStart: () => script.ready(),
    onRequest: (ctx) =>
      ctx.url.pathname === CLIENT_PATH ? script.handle(ctx.request) : undefined,
  }
}

/** What `bridge()` gives `server.use()`: the shape keep's hooks have, without needing keep. */
export interface BridgeHooks {
  onStart: () => Promise<void>
  onRequest: (ctx: Context) => Promise<Response> | undefined
}

// in src/, from this file in src/server/bridge/ as from its build in dist/server/bridge/: the script is bundled from its .ts, which dist/ doesn't have (scripts/package.test.ts checks it from dist/)
const CLIENT_ENTRY = fileURLToPath(
  new URL('../../../src/client/bridge/served.ts', import.meta.url),
)
