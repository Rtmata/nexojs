import { describeIssue } from './client'
import {
  failFor,
  type ArgsOf,
  type CommandSpec,
  type Fail,
  type ResultOf,
  type Table,
} from './contract'
import { Failure, RESERVED, type ReservedCode } from './errors'
import { BASE } from './http'
import { check, pathKeys, uncheckedAt, type Issue } from './schema'

/** What each command's handler gets besides its args: its way out, the request's signal, the request. */
export interface Run<C extends CommandSpec> {
  fail: Fail<C>
  /** `request.signal`: aborts when the caller gives up. */
  signal: AbortSignal
  request: Request
}

export type Handlers<T extends Table> = {
  [K in keyof T]: (
    args: ArgsOf<T[K]>,
    run: Run<T[K]>,
  ) => ResultOf<T[K]> | Promise<ResultOf<T[K]>>
}

/** keep's hooks shape, met structurally: terminal imports no server. */
export interface ServeHooks {
  onRequest(ctx: { request: Request }): Promise<Response | undefined>
}

/**
 * The server side: answers `<base>/<name>`, validates the
 * args ALWAYS (an invalid one never reaches the handler) and the result
 * before it goes (a key its schema doesn't name is dropped), sends
 * declared errors with their status, masks anything else as `internal`.
 *
 *   keep({ router }).use(commands.serve({ book: ({ id }, { fail }) => find(id) ?? fail('notFound') }))
 */
export class CommandServer<T extends Table> implements ServeHooks {
  readonly #table: T
  readonly #handlers: Handlers<T>
  readonly #base: string

  constructor(table: T, handlers: Handlers<T>, base = BASE) {
    this.#table = table
    this.#handlers = handlers
    this.#base = base
    for (const [name, spec] of Object.entries(table)) {
      const unchecked = spec.args && uncheckedAt(spec.args, 'args')
      if (unchecked) throw uncheckedArgs(name, unchecked)
    }
  }

  /** A property, not a method: keep calls its hooks on their own. */
  readonly onRequest = async ({
    request,
  }: {
    request: Request
  }): Promise<Response | undefined> => {
    const url = new URL(request.url)
    if (!url.pathname.startsWith(`${this.#base}/`)) return undefined
    const name = nameIn(url.pathname.slice(this.#base.length + 1))
    return this.#answer(name, request, url).catch((error) =>
      unexpected(name, request, error),
    )
  }

  async #answer(name: string, request: Request, url: URL): Promise<Response> {
    const spec = this.#table[name]
    if (!spec || !Object.hasOwn(this.#handlers, name))
      return reply('unknownCommand', `no command "${name}"`)
    const refusal = refused(spec, request)
    if (refusal) return refusal
    const checked = await argsOrRefusal(spec, request, url)
    if (checked instanceof Response) return checked
    return this.#run(name, spec, checked.args, request)
  }

  /** The handler's answer, checked against `result` when there is one: what its schema doesn't name never leaves, and one that doesn't meet it is a bug (`internal`). */
  async #run(
    name: string,
    spec: CommandSpec,
    args: unknown,
    request: Request,
  ): Promise<Response> {
    let result: unknown
    try {
      result = await this.#call(name, args, request)
    } catch (error) {
      if (error instanceof Failure) return declared(spec, error)
      throw error
    }
    if (!spec.result) return json(200, result ?? null)
    const checked = check(spec.result, result)
    if (checked.issues)
      throw new Error(
        `the result doesn't meet its schema: ${checked.issues.map(describeIssue).join('; ')}`,
      )
    return json(200, checked.value ?? null)
  }

  #call(name: string, args: unknown, request: Request): unknown {
    const handler = this.#handlers[name] as (
      args: unknown,
      run: Run<CommandSpec>,
    ) => unknown
    return handler(args, { fail: failFor(), signal: request.signal, request })
  }
}

/** A bug: reported here with the command it happened in, masked there. */
function unexpected(name: string, request: Request, error: unknown): Response {
  console.error(
    `terminal: "${name}" (${request.method}) failed unexpectedly\n`,
    error,
  )
  return reply('internal', 'internal error')
}

/** A server takes args from anyone: `custom()` would hand them to the handler unchecked. */
function uncheckedArgs(name: string, at: string): Error {
  return new Error(
    `terminal: ${name}: ${at} is custom<T>(), which checks nothing, and a server takes args from anyone; give it a schema that checks them (v.object(…), or Valibot, Zod…), or serve that table only through Tauri`,
  )
}

/** The command's name from the path; one that isn't valid percent-encoding names nothing. */
function nameIn(segment: string): string {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

/**
 * POST always, as JSON: a `content-type` another site's form or `no-cors`
 * fetch can't send without a preflight, which nothing here answers
 * (CSRF). GET only for `read` commands, never from another site's
 * navigation.
 */
function refused(spec: CommandSpec, request: Request): Response | undefined {
  if (request.method === 'POST') return notJson(request)
  if (request.method !== 'GET' || !spec.read) return notAllowed(spec, request)
  if (isCrossSiteNavigation(request))
    return reply('forbidden', 'a read from another site is refused')
  return undefined
}

function notJson(request: Request): Response | undefined {
  const type = request.headers.get('content-type') ?? ''
  if (/^application\/json\b/i.test(type)) return undefined
  return reply(
    'unsupportedMediaType',
    'a command is posted as application/json',
  )
}

function notAllowed(spec: CommandSpec, request: Request): Response {
  const allow = spec.read ? 'GET, POST' : 'POST'
  return reply(
    'methodNotAllowed',
    `${request.method} is not allowed here`,
    undefined,
    { allow },
  )
}

/** The one case `SameSite=Lax` cookies ride along (oRPC's GET guard). */
function isCrossSiteNavigation(request: Request): boolean {
  const site = request.headers.get('sec-fetch-site')
  return (
    site === 'cross-site' &&
    request.headers.get('sec-fetch-mode') === 'navigate'
  )
}

/** The args, valid, or the response that says why not. A command with no `args` takes none. */
async function argsOrRefusal(
  spec: CommandSpec,
  request: Request,
  url: URL,
): Promise<{ args: unknown } | Response> {
  const raw = await rawArgsOrRefusal(request, url)
  if (raw instanceof Response) return raw
  if (!spec.args) return noArgs(raw.args)
  const result = check(spec.args, raw.args)
  if (!result.issues) return { args: result.value }
  return reply(
    'invalidArgs',
    result.issues.map(describeIssue).join('; '),
    result.issues.map(bare), // message and path only: a third-party schema's issue may carry the rejected input (a password)
  )
}

function bare(issue: Issue) {
  const path = pathKeys(issue)
  return path ? { message: issue.message, path } : { message: issue.message }
}

function noArgs(raw: unknown): { args: undefined } | Response {
  if (raw === null || raw === undefined) return { args: undefined }
  return reply('invalidArgs', 'this command takes no args')
}

/** The args as JSON sent them, or the response for JSON that isn't. */
async function rawArgsOrRefusal(
  request: Request,
  url: URL,
): Promise<{ args: unknown } | Response> {
  try {
    if (request.method === 'GET')
      return { args: JSON.parse(url.searchParams.get('args') ?? 'null') }
    return { args: await request.json() }
  } catch {
    return reply('invalidArgs', 'the args are not JSON')
  }
}

function declared(spec: CommandSpec, failure: Failure): Response {
  const error = declaredError(spec, failure.code)
  return json(error.status, {
    code: failure.code,
    message: failure.message,
    data: failure.data,
  })
}

/** The command's own declaration of `code` (not an inherited key: `fail('toString')`), or an error. */
function declaredError(spec: CommandSpec, code: string) {
  const errors = spec.errors ?? {}
  if (Object.hasOwn(errors, code)) return errors[code]!
  throw new Error(`terminal: "${code}" is not one of this command's errors`)
}

function reply(
  code: ReservedCode,
  message: string,
  data?: unknown,
  headers?: Record<string, string>,
): Response {
  return json(RESERVED[code], { code, message, data }, headers)
}

function json(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  })
}
