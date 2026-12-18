import type { Transport } from './client'
import { CommandError } from './errors'
import { isRecord } from './schema'

/** Tauri's `invoke`, given as a value: terminal imports no Tauri package. */
export type Invoke = (
  command: string,
  args?: Record<string, unknown>,
) => Promise<unknown>

/**
 * Commands through Tauri's `invoke`. Rust already checks the types, so
 * a table of `custom<T>()` is enough here. Args go as Tauri's named
 * args, so they are an object (or none). A rejected command's
 * `{ kind, message }` becomes a `CommandError` with `code = kind`.
 * `invoke` can't be cancelled (tauri#8351): a signal already aborted
 * invokes nothing; aborting later stops waiting, the Rust command keeps
 * running.
 */
export function tauri(options: { invoke: Invoke }): Transport {
  return {
    async send(call, { signal } = {}) {
      if (signal?.aborted) throw signal.reason
      const args = call.args ?? undefined
      if (args !== undefined && !isRecord(args)) throw notNamed(call.name)
      return rejectOnAbort(
        invoked(options.invoke, call.name, args).catch(toCommandError),
        signal,
      )
    },
  }
}

function notNamed(name: string): CommandError {
  return new CommandError(
    'invalidArgs',
    `terminal: ${name}: Tauri takes args by name, so they must be an object (v.object(…)), not a single value`,
  )
}

/** A Rust command's error serialized as `{ kind, message }` keeps its kind as the code; anything else is internal, with its own message when it has one (an `Error`) and itself as the cause. */
function toCommandError(error: unknown): never {
  const { kind, message } = (isRecord(error) ? error : {}) as {
    kind?: unknown
    message?: unknown
  }
  if (typeof kind === 'string')
    throw new CommandError(
      kind,
      typeof message === 'string' ? message : kind,
      error,
    )
  throw new CommandError('internal', messageOf(error), error, undefined, {
    cause: error,
  })
}

function messageOf(error: unknown): string {
  if (typeof error === 'string') return error
  if (error instanceof Error) return error.message
  return 'internal error'
}

/** The promise, unless the signal aborts first: then its reason (as client/loading's `rejectOnAbort`, which shared code can't import). */
function rejectOnAbort<T>(
  promise: Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  if (!signal) return promise
  if (signal.aborted) return Promise.reject(signal.reason)
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    const done = () => signal.removeEventListener('abort', abort)
    promise.then(resolve, reject).finally(done)
  })
}

/** `invoke` as a promise even when it throws synchronously (no Tauri runtime, a bad arg type). */
function invoked(
  invoke: Invoke,
  name: string,
  args: Record<string, unknown> | undefined,
): Promise<unknown> {
  try {
    return Promise.resolve(invoke(name, args))
  } catch (error) {
    return Promise.reject(error)
  }
}
