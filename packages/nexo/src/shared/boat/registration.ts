import type { Languages } from './language'
import { findTag } from '../lang/tag'
import { quoted } from './quoted'
import {
  isPathsObject,
  isRouteDef,
  Variants,
  type RouteDef,
  type RoutePaths,
} from './route'
import type { RouteOptions } from './router'
import type { Params, Prerender, RouteHandler } from './types'

/**
 * One call to `router.get(...)` (or `post`, `put`…), read into its parts.
 * Two ways, told apart by what the first argument is, never by its text:
 *
 *   ('/path', handler)                  a plain path, no name
 *   (route(), handler, options?)        a route(): a name, one path or one per language
 */
export class Registration {
  /** The `route()` it came from, whose paths are already parsed. */
  readonly #def?: RouteDef<string, any>

  constructor(
    readonly name: string | undefined,
    readonly paths: RoutePaths,
    readonly handler: RouteHandler<Params, any>,
    readonly only: readonly string[] | undefined,
    def?: RouteDef<string, any>,
  ) {
    this.#def = def
    ensurePaths(this.label, paths)
  }

  static read(args: readonly unknown[]): Registration {
    return new Registration(...partsOf(args))
  }

  /** Whether the build renders it ahead of time: only `{ load, page }` routes say so (`load` optional). */
  get prerender(): Prerender | undefined {
    return typeof this.handler === 'function'
      ? undefined
      : this.handler.prerender
  }

  /** Its name, or its path. */
  get label(): string {
    return this.name ?? String(this.paths)
  }

  /** Its paths, parsed (once per `route()` definition). */
  variants(): Variants {
    if (this.#def) return Variants.of(this.#def)
    return new Variants(this.label, this.paths)
  }

  /**
   * Throws unless its languages are exactly the declared ones (or the
   * `only` subset). Routes with one path have no languages to check.
   */
  ensureLanguages(variants: Variants, languages: Languages<string>): void {
    const { name, only } = this
    // a single path has no languages: { only } means nothing there
    if (typeof this.paths === 'string') {
      if (!only) return
      throw new Error(
        `boat: { only } is for routes declared per language, not for "${name ?? this.paths}". Remove { only }, or give the route a path per language`,
      )
    }
    // paths per language need the router's languages
    const declared = languages.list
    if (declared.length === 0)
      throw new Error(
        `boat: route "${name}" has a path per language, but no languages were declared. Use boat({ languages: [...] })`,
      )
    // every language it names, in a path or in { only }, is a declared one
    for (const lang of [...variants.languages, ...(only ?? [])]) {
      if (findTag(declared, lang) === undefined)
        throw new Error(
          `boat: route "${name}" uses language "${lang}", which is not one of the languages (${quoted(declared)}). Add it to boat({ languages }) or drop that path`,
        )
    }
    // a path for each expected language: { only }, else all of them
    const expected = only ?? declared
    const missing = expected.filter((lang) => !variants.has(lang))
    if (missing.length > 0)
      throw new Error(
        `boat: route "${name}" has no path for ${quoted(missing)}. Add it, or mark the route { only: [...] }`,
      )
    // and no path for a language { only } leaves out
    const extra = variants.languages.filter(
      (lang) => findTag(expected, lang) === undefined,
    )
    if (extra.length > 0)
      throw new Error(
        `boat: route "${name}" has a path for ${quoted(extra)}, which { only } leaves out. Add it to { only } or remove that path`,
      )
  }
}

type Handler = RouteHandler<Params, any>
type Parts = [
  string | undefined,
  RoutePaths,
  Handler,
  readonly string[] | undefined,
  RouteDef<string, any>?,
]

function partsOf(args: readonly unknown[]): Parts {
  const [first, second, third] = args
  if (isRouteDef(first)) {
    ensureHandler(first.name, second)
    return [first.name, first.paths, second, onlyOf(third), first]
  }
  if (typeof first === 'string' && first.startsWith('/')) {
    ensureHandler(first, second)
    return [undefined, first, second, onlyOf(third)]
  }
  throw new Error(
    `boat: a route is a path starting with "/" or a route(); a name, or paths per language, go in route(): router.get(route(${typeof first === 'string' ? `'${first}'` : "'name'"}, '/path'), handler)`,
  )
}

function onlyOf(options: unknown): readonly string[] | undefined {
  return (options as RouteOptions<string> | undefined)?.only
}

/** One path, or an object of paths per language: fail at registration, not per request. */
function ensurePaths(label: string, paths: unknown): void {
  if (typeof paths === 'string' || isPathsObject(paths)) return
  throw new Error(
    `boat: route "${label}" needs a path starting with "/" or its paths per language, before the handler`,
  )
}

/** A function, or `{ load, page }` (`load` optional): fail at registration, not per request. */
function ensureHandler(
  label: string,
  handler: unknown,
): asserts handler is Handler {
  if (typeof handler === 'function') return
  const steps = handler as {
    load?: unknown
    page?: unknown
    prerender?: unknown
  } | null
  const load = steps?.load
  if (
    typeof steps?.page !== 'function' ||
    (load !== undefined && typeof load !== 'function')
  )
    throw new Error(
      `boat: route "${label}" needs a handler: a function, or { load, page } (load may be left out)`,
    )
  const { prerender } = steps
  if (
    prerender === undefined ||
    prerender === true ||
    typeof (prerender as { params?: unknown } | null)?.params === 'function'
  )
    return
  throw new Error(
    `boat: route "${label}": prerender takes true or { params } ({ params: () => [{ id: 'pong' }] }), not ${JSON.stringify(prerender)}`,
  )
}
