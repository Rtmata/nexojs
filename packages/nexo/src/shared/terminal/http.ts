import type { Call, Transport } from './client'
import { CommandError } from './errors'
import { isRecord } from './schema'

export const BASE = '/_nexo/terminal'

export interface HttpOptions {
  /** Where the server's commands are. `/_nexo/terminal` by default. */
  base?: string
  /** Your `fetch`, for a test or another origin: called as `fetch(url, init)`. */
  fetch?: (url: string, init: RequestInit) => Promise<Response>
}

/**
 * Commands over HTTP: `POST <base>/<name>` with JSON args; a
 * command that only reads goes as `GET <base>/<name>?args=…`, cacheable.
 * A declared error comes back with its status and `{ code, message, data }`.
 */
export function http(options: HttpOptions = {}): Transport {
  const base = options.base ?? BASE
  const fetch_ = options.fetch ?? ((url, init) => fetch(url, init))
  return {
    async send(call, { signal } = {}) {
      // outside the try: args JSON.stringify can't write (a BigInt, a cycle) are this side's mistake, thrown as they are, not reported as unreachable
      const [url, init] = request(base, call, signal)
      let response: Response
      let text: string
      try {
        response = await fetch_(url, init)
        text = await response.text() // a connection can still break here, mid-body
      } catch (error) {
        throw signal?.aborted ? signal.reason : unreachable(error)
      }
      return answer(response, text)
    },
  }
}

function request(
  base: string,
  call: Call,
  signal?: AbortSignal,
): [string, RequestInit] {
  const url = `${base}/${encodeURIComponent(call.name)}`
  const body = JSON.stringify(call.args ?? null)
  if (call.read) return [`${url}?args=${encodeURIComponent(body)}`, { signal }]
  const headers = { 'content-type': 'application/json' }
  return [url, { method: 'POST', headers, body, signal }]
}

function answer(response: Response, text: string): unknown {
  const body = parsed(text)
  if (response.ok && body === NOT_JSON) throw notJson(response, text)
  if (response.ok) return body
  throw failure(response, text, body)
}

/** The server's structured error, or what it did send (a proxy's text, another server's JSON) with the status: a code or a message that isn't text isn't taken. */
function failure(
  response: Response,
  text: string,
  body: unknown,
): CommandError {
  const given = isRecord(body) ? body : {}
  const code = typeof given.code === 'string' ? given.code : 'internal'
  const message =
    typeof given.message === 'string'
      ? given.message
      : text || response.statusText
  return new CommandError(code, message, given.data, response.status)
}

/** A 2xx that isn't JSON (a captive portal, a proxy's HTML page) is no result. */
function notJson(response: Response, text: string): CommandError {
  const message = `not a JSON reply (${response.status})`
  return new CommandError(
    'internal',
    message,
    text.slice(0, 200),
    response.status,
  )
}

const NOT_JSON = Symbol('not JSON')

function parsed(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return NOT_JSON
  }
}

/** No reply, or one cut short (offline, DNS, CORS, a connection that broke mid-body): still a `CommandError`, so `isCommandError` holds everywhere. An abort isn't one: it keeps its reason (see `send`). */
function unreachable(error: unknown): CommandError {
  const message = error instanceof Error ? error.message : String(error)
  return new CommandError(
    'unreachable',
    `no reply: ${message}`,
    error,
    undefined,
    {
      cause: error,
    },
  )
}
