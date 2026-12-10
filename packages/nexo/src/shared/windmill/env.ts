/** How a variable is declared: needed, a value standing in when unset, and whether the page may read it. */
export interface Variable {
  /** Starting without it is an error. */
  readonly required?: boolean
  /** The value when the variable is unset. */
  readonly default?: string
  /** It reaches the page: inlined in the client bundle keep and the build make. Never mark a secret public. */
  readonly public?: boolean
}

/** A variable's value: a string when it can't be missing (required, or with a default), else possibly undefined. */
type ValueOf<V extends Variable> = V extends { required: true }
  ? string
  : V extends { default: string }
    ? string
    : string | undefined

/** The declared variables' values, and the public ones for keep's `env` option. */
export type Env<Declared extends Record<string, Variable>> = {
  readonly [Name in keyof Declared]: ValueOf<Declared[Name]>
} & {
  /** The variables marked public, as the page's bundle carries them. */
  readonly public: Readonly<Record<string, string>>
}

/**
 * The values the page's bundle carries: keep and the build define this
 * name with the public variables; on the server it is undefined.
 */
declare const __nexoPublicEnv: Readonly<Record<string, string>> | undefined

/**
 * The app's environment variables, declared in one place and read once,
 * here. On the server they come from `process.env`: a required one that
 * is missing throws now, naming it, instead of failing later where it is
 * used. On the page only the public ones exist, inlined in the bundle
 * (pass the result to `keep({ env })`); reading a private one there
 * throws.
 *
 *   // src/env.ts
 *   export const env = declareEnv({
 *     MUSEUM_DB: { required: true },
 *     SITE_NAME: { public: true, default: 'Gaming Reservoir' },
 *   })
 */
export function declareEnv<const Declared extends Record<string, Variable>>(
  declared: Declared,
): Env<Declared> {
  const onPage = typeof __nexoPublicEnv !== 'undefined'
  const env: Record<string, string | undefined> = {}
  const publicValues: Record<string, string> = {}
  for (const [name, variable] of Object.entries(declared)) {
    if (onPage && !variable.public) {
      // the page's bundle carries no private value: reading one is a mistake to say out loud
      Object.defineProperty(env, name, {
        enumerable: true,
        get: () => {
          throw new Error(
            `windmill: ${name} is server-only; mark it public to use it on the page`,
          )
        },
      })
      continue
    }
    const value =
      (onPage ? __nexoPublicEnv![name] : process.env[name]) ?? variable.default
    if (value === undefined && variable.required && !onPage)
      throw new Error(`windmill: ${name} is missing; set it before starting`)
    env[name] = value
    if (variable.public && value !== undefined) publicValues[name] = value
  }
  Object.defineProperty(env, 'public', { value: Object.freeze(publicValues) })
  return Object.freeze(env) as Env<Declared>
}
