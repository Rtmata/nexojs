import { CommandError, Failure } from './errors'
import { type Output, type StandardSchemaV1 } from './schema'

/** One declared error: its HTTP status and, maybe, the shape of its data. */
export interface ErrorSpec {
  status: number
  data?: StandardSchemaV1<any>
}

/** One command: what it takes, what it gives, how it may fail, whether it only reads. */
export interface CommandSpec {
  args?: StandardSchemaV1<any>
  result?: StandardSchemaV1<any>
  errors?: Record<string, ErrorSpec>
  /** Side-effect free: it also answers GET, cacheable. */
  read?: boolean
}

export type Table = Record<string, CommandSpec>

export type ArgsOf<C extends CommandSpec> =
  C['args'] extends StandardSchemaV1<any> ? Output<C['args']> : void
export type ResultOf<C extends CommandSpec> =
  C['result'] extends StandardSchemaV1<any> ? Output<C['result']> : unknown
export type CodeOf<C extends CommandSpec> = keyof NonNullable<C['errors']> &
  string

/**
 * The handler's way out: a declared code, typed. An error that declares
 * its `data` can't go without it: `fail('conflict', { current: 2 })`.
 */
export type Fail<C extends CommandSpec> = <K extends CodeOf<C>>(
  code: K,
  ...[data, message]: DataAndMessage<NonNullable<C['errors']>[K]>
) => never

/** The data an error declares, required; else any data, or none. */
type DataAndMessage<E> = E extends { data: StandardSchemaV1<any> }
  ? [data: Output<E['data']>, message?: string]
  : [data?: unknown, message?: string]

export function failFor<C extends CommandSpec>(): Fail<C> {
  return ((code: string, data?: unknown, message?: string) => {
    throw new Failure(code, data, message)
  }) as Fail<C>
}

export { CommandError }
