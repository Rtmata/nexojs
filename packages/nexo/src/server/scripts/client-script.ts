import { matches } from '../../shared/http/etag'
import { bundleForBrowser } from '../dock/bun'

interface Built {
  text: string
  etag: string
}

/**
 * The bundled script, built once at creation and answered with its ETag.
 * `publicEnv` goes into it as `__nexoPublicEnv` (see `bundleForBrowser`).
 *
 *   new ClientScript('./src/client.ts', { publicEnv: env.public })
 */
export class ClientScript {
  private readonly built: Promise<Built>

  constructor(
    entry: string,
    options: { publicEnv?: Readonly<Record<string, string>> } = {},
  ) {
    this.built = this.build(entry, options.publicEnv)
    // A failure surfaces in `ready()` or the first request; this only keeps it from being "unhandled" meanwhile.
    this.built.catch(() => {})
  }

  /** Resolves once the script is built; rejects with the build error. */
  async ready(): Promise<void> {
    await this.built
  }

  /** The script, or a 304 when the request's `If-None-Match` already names it. */
  async handle(request: Request): Promise<Response> {
    const { text, etag } = await this.built
    if (matches(request.headers.get('if-none-match'), etag))
      return new Response(null, { status: 304, headers: { etag } })
    return new Response(text, { headers: { ...SCRIPT_HEADERS, etag } })
  }

  private async build(
    entry: string,
    publicEnv: Readonly<Record<string, string>> | undefined,
  ): Promise<Built> {
    const text = await bundleForBrowser(entry, { publicEnv })
    return { text, etag: `"${await contentHash(text)}"` }
  }
}

/** `no-cache` means "ask again": the ETag then answers 304 while the script is the same. */
const SCRIPT_HEADERS = {
  'content-type': 'text/javascript; charset=utf-8',
  'cache-control': 'no-cache',
}

async function contentHash(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest).subarray(0, 16)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}
