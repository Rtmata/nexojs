import { hex } from '../random'
import type { RecordedResponse } from './store'
import { BODY_CAP_BYTES, REPLAYED_HEADER } from './vocabulary'

/** The request as a short string: the same key with another request is a client's mistake. */
export async function fingerprintOf(request: Request): Promise<string> {
  const body = await request.clone().arrayBuffer()
  const head = new TextEncoder().encode(`${request.method} ${request.url}\n`)
  const bytes = new Uint8Array(head.length + body.byteLength)
  bytes.set(head)
  bytes.set(new Uint8Array(body), head.length)
  return hex(await crypto.subtle.digest('SHA-256', bytes))
}

/**
 * The response given back as a fresh one carrying the same bytes, with
 * what is kept of it. The body is read a chunk at a time up to the cap
 * (an answer to a form is short); past it, what was read and the rest go
 * on to the client as they come, and nothing is kept.
 */
export async function recordingOf(
  response: Response,
): Promise<{ sent: Response; kept: RecordedResponse | null }> {
  const { status } = response
  if (!response.body)
    return {
      sent: response,
      kept: { status, headers: [...response.headers], body: null },
    }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    size += value.byteLength
    if (size > BODY_CAP_BYTES)
      return {
        sent: new Response(resumed(chunks, reader), response),
        kept: null,
      }
  }
  const bytes = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) {
    bytes.set(chunk, at)
    at += chunk.byteLength
  }
  const sent = new Response(bytes, response)
  return { sent, kept: { status, headers: [...response.headers], body: bytes } }
}

/** The chunks already read, then the rest of the stream as it comes; cancelling it cancels the stream. */
function resumed(
  read: readonly Uint8Array[],
  reader: ReadableStreamDefaultReader<Uint8Array>,
): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      for (const chunk of read) controller.enqueue(chunk)
    },
    async pull(controller) {
      const { done, value } = await reader.read()
      if (done) controller.close()
      else controller.enqueue(value)
    },
    cancel: (reason) => reader.cancel(reason),
  })
}

/** The recorded response, played again, and saying so. */
export function replay(recorded: RecordedResponse): Response {
  const headers = new Headers(recorded.headers)
  headers.set(REPLAYED_HEADER, 'true')
  const body = recorded.body ? new Uint8Array(recorded.body) : null
  return new Response(body, { status: recorded.status, headers })
}
