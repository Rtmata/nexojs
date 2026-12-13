import { matches } from '../../shared/http/etag'

/** What a 304 carries over from the answer it replaces (RFC 9110 §15.4.5): the rest describes a body it doesn't send. Its cookies go too, each on its own. */
const KEPT_ON_304 = [
  'etag',
  'cache-control',
  'vary',
  'content-location',
  'date',
  'expires',
]

/**
 * A 304 in place of `response` when the browser already has it: a GET or
 * HEAD whose `If-None-Match` names the response's ETag, compared weakly as
 * that header asks (RFC 9110 §13.1.2: `W/"x"` names `"x"`, `*` any). Only
 * a successful answer counts (§13.2.1). Otherwise `null`. So a handler
 * only sets the ETag; keep answers the question.
 *
 *   notModified(request, new Response(page, { headers: { etag: '"v1"' } }))
 */
export function notModified(
  request: Request,
  response: Response,
): Response | null {
  const { method } = request
  const etag = response.headers.get('etag')
  const asked = request.headers.get('if-none-match')
  if (method !== 'GET' && method !== 'HEAD') return null
  if (!etag || response.status < 200 || response.status > 299) return null
  if (!matches(asked, etag)) return null
  const headers = new Headers()
  for (const name of KEPT_ON_304) {
    const value = response.headers.get(name)
    if (value !== null) headers.set(name, value)
  }
  for (const cookie of response.headers.getSetCookie())
    headers.append('set-cookie', cookie)
  return new Response(null, { status: 304, headers })
}
