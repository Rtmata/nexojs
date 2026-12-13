/**
 * Where the public URL comes from when keep runs behind a proxy (Caddy,
 * nginx, a platform's balancer) that takes the browser's request on
 * `https://museo.mx` and passes it on to `http://127.0.0.1:3000`:
 *
 *   { origin: 'https://museo.mx' }                       // one public site
 *   { protocolHeader: 'x-forwarded-proto', hostHeader: 'x-forwarded-host' } // read from the proxy's headers
 *
 * One way or the other, never both; with headers, at least one. Name
 * only headers your proxy writes itself: a browser can send any of them
 * too, and keep believes what it is told to.
 */
export type Behind =
  | { origin: string; protocolHeader?: never; hostHeader?: never }
  | { origin?: never; protocolHeader: string; hostHeader?: string }
  | { origin?: never; protocolHeader?: string; hostHeader: string }

/**
 * The header a proxy writes the client's address in, and which entry is the
 * one to believe, counted from the right: each proxy appends the address it
 * got the request from, so with one proxy (depth 1) the last entry is the
 * client's, and what comes before it is whatever the client claimed.
 *
 *   { header: 'x-forwarded-for', depth: 1 }
 */
export interface ClientAddressOption {
  header: string
  depth: number
}

/**
 * The request as the browser sent it to the public site: its URL takes the
 * protocol and host `behind` says, so `ctx.url`, redirects, the csrf check
 * and its cookie, and HSTS all see `https://museo.mx` instead of
 * `http://127.0.0.1:3000`. Without `behind`, the request as it is:
 * X-Forwarded-* headers are never trusted unless said.
 *
 *   publicRequest({ origin: 'https://museo.mx' })(request).url
 */
export function publicRequest(
  behind: Behind | undefined,
): (request: Request) => Request {
  if (behind === undefined) return (request) => request
  if (behind.origin !== undefined) {
    const origin = URL.parse(behind.origin)
    if (origin?.protocol !== 'https:' && origin?.protocol !== 'http:')
      throw new Error(
        `keep: behind.origin takes the public origin ('https://museo.mx'), not ${JSON.stringify(behind.origin)}`,
      )
    return (request) => movedTo(request, origin)
  }
  const { protocolHeader, hostHeader } = behind
  return (request) => {
    const own = new URL(request.url)
    const said = (header: string | undefined) =>
      (header && request.headers.get(header)?.trim()) || null
    const protocol = said(protocolHeader)?.toLowerCase()
    const scheme =
      protocol === 'https' || protocol === 'http'
        ? `${protocol}:`
        : own.protocol
    const host = said(hostHeader) ?? own.host
    // a header that names no host leaves the request as it came
    const origin = URL.parse(`${scheme}//${host}`)
    return origin ? movedTo(request, origin) : request
  }
}

/** The request with `origin`'s protocol, host and port; its path and query stay. */
function movedTo(request: Request, origin: URL): Request {
  const url = new URL(request.url)
  url.protocol = origin.protocol
  url.hostname = origin.hostname
  url.port = origin.port // set even when empty: the host setter alone keeps the old port
  return url.href === request.url ? request : new Request(url, request)
}

/**
 * How to read `ctx.clientAddress` from a request with `clientAddress`
 * given: the header entry `depth` places from the right, or `undefined`
 * when the header has fewer (the request didn't come through the proxy).
 *
 *   clientAddressOf({ header: 'x-forwarded-for', depth: 1 })(request)
 */
export function clientAddressOf({
  header,
  depth,
}: ClientAddressOption): (request: Request) => string | undefined {
  if (!Number.isInteger(depth) || depth < 1)
    throw new Error(
      `keep: clientAddress.depth counts entries from the right, from 1; got ${depth}`,
    )
  return (request) => {
    const entries = (request.headers.get(header) ?? '')
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean)
    return entries[entries.length - depth]
  }
}
