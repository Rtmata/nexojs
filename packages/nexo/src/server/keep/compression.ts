import { Duplex } from 'node:stream'
import { constants, createBrotliCompress, createGzip } from 'node:zlib'

/** The content codings keep sends. Every browser takes one of them. */
export type Encoding = 'br' | 'gzip'

/** Best first: brotli is smaller, gzip is what the rest take. */
export const ENCODINGS: readonly Encoding[] = ['br', 'gzip']

/**
 * The first of `available` (best first) that a request's `Accept-Encoding`
 * takes, or `null` to send the bytes as they are. A weight of zero refuses
 * a coding (`br;q=0`); `*` stands for every coding not named.
 *
 *   acceptedEncoding('gzip, deflate, br', ENCODINGS) // 'br'
 */
export function acceptedEncoding(
  header: string | null,
  available: readonly Encoding[],
): Encoding | null {
  const weights = new Map<string, number>()
  for (const part of (header ?? '').split(',')) {
    const [name, ...params] = part.split(';').map((p) => p.trim().toLowerCase())
    const weight = params.find((p) => p.startsWith('q='))
    if (name) weights.set(name, weight ? Number(weight.slice(2)) : 1)
  }
  const takes = (encoding: Encoding) =>
    (weights.get(encoding) ?? weights.get('*') ?? 0) > 0
  return available.find(takes) ?? null
}

const TEXT_TYPES = new Set([
  'application/json',
  'application/javascript',
  'application/xml',
])

/**
 * Whether a content type is text, which shrinks well (images, audio, video
 * and fonts come compressed already). A stream of events never is: each
 * event must leave the moment it is written.
 *
 *   compressible('image/svg+xml') // true
 */
export function compressible(type: string | null): boolean {
  const essence = type?.split(';')[0]?.trim().toLowerCase() ?? ''
  if (essence === 'text/event-stream') return false
  return (
    essence.startsWith('text/') ||
    TEXT_TYPES.has(essence) ||
    essence.endsWith('+json') ||
    essence.endsWith('+xml')
  )
}

/** Below this, a body isn't worth the encoder's time: about what one packet carries anyway. */
const SMALLEST = 1024

/** brotli's quality for live answers: 5 shrinks a 1 MB script in tens of ms; 11, the build's, takes seconds. */
const LIVE_BROTLI_QUALITY = 5

/**
 * The response compressed for this request, while it streams, when that
 * pays: text (see `compressible`) of 1 KB or more — or of unknown length,
 * as a page rendered on the fly — not encoded already, not a part (206),
 * not for HEAD; brotli at a fast quality, else gzip, as `Accept-Encoding`
 * allows. Anything else comes back as it is.
 *
 *   compressed(request, new Response(page, { headers: { 'content-type': 'text/html' } }))
 */
export function compressed(request: Request, response: Response): Response {
  const { headers, status, body } = response
  const length = headers.get('content-length')
  const worth =
    body !== null && // 204 and 304 never have one
    status !== 206 &&
    request.method !== 'HEAD' &&
    !headers.has('content-encoding') &&
    compressible(headers.get('content-type')) &&
    (length === null || Number(length) >= SMALLEST)
  const encoding =
    worth && acceptedEncoding(request.headers.get('accept-encoding'), ENCODINGS)
  if (!encoding) return response

  const sent = new Headers(headers)
  sent.set('content-encoding', encoding)
  sent.delete('content-length') // known only once compressed: the body goes chunked
  sent.delete('accept-ranges') // ranges count the bytes as they were
  if (!/accept-encoding/i.test(sent.get('vary') ?? ''))
    sent.append('vary', 'Accept-Encoding')
  // Other bytes, same content: a strong tag would promise the same bytes.
  // A weak one still matches If-None-Match, which keep compares weakly
  // (see `notModified`) before anything is compressed.
  const etag = sent.get('etag')
  if (etag && !etag.startsWith('W/')) sent.set('etag', `W/${etag}`)

  return new Response(body.pipeThrough(encoder(encoding)), {
    status,
    statusText: response.statusText,
    headers: sent,
  })
}

/** A streaming encoder that flushes every chunk, so a page streamed in parts still arrives in parts. */
function encoder(encoding: Encoding) {
  const zlib =
    encoding === 'br'
      ? createBrotliCompress({
          flush: constants.BROTLI_OPERATION_FLUSH,
          params: { [constants.BROTLI_PARAM_QUALITY]: LIVE_BROTLI_QUALITY },
        })
      : createGzip({ flush: constants.Z_SYNC_FLUSH })
  // node:stream/web's stream types and the DOM's are the same streams, typed twice
  return Duplex.toWeb(zlib) as unknown as TransformStream<
    Uint8Array,
    Uint8Array
  >
}
