import { fileURLToPath } from 'node:url'
import { CLIENT_PATH } from '../../shared/bridge/vocabulary'

export { CLIENT_PATH }

/**
 * Client-side navigation by segments. The server part is small: it brings
 * the browser script, at CLIENT_PATH, to the server's own scripts.
 *
 *   server.use(bridge())
 *
 * The page loads it itself, by `ctx.asset` as any script — nothing is
 * injected:
 *
 *   <script type="module" src={ctx.asset('/_nexo/bridge.js')}></script>
 *
 * keep serves it as it serves the app's `scripts`: in development bundled
 * when the server starts, and a broken client stops it from starting; in
 * production windmill's build has it under a hashed name, which
 * `ctx.asset` gives.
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
  return { scripts: [{ entry: CLIENT_ENTRY, at: CLIENT_PATH }] }
}

/** What `bridge()` gives `server.use()`: the shape keep's hooks have, without needing keep. */
export interface BridgeHooks {
  scripts: readonly { entry: string; at: string }[]
}

// served.ts only exists in src/: dist/ has no .ts to bundle.
// Three folders up is the package root, from src/server/bridge/ and from its build in dist/server/bridge/ alike (scripts/package.test.ts checks it from dist/).
const CLIENT_ENTRY = fileURLToPath(
  new URL('../../../src/client/bridge/served.ts', import.meta.url),
)
