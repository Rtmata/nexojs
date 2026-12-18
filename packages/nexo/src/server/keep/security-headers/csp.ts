import {
  HEADER_ONLY_DIRECTIVES,
  nonceToHashes,
  type PageHashes,
} from '../../http/csp'

/** A Content Security Policy as it is written: directive names as in the header, sources as in the header, `'nonce'` for this request's nonce. */
export type Directives = Readonly<Record<string, readonly string[]>>

/** The word a source list uses for the nonce keep mints per request: `'script-src': ["'self'", 'nonce']` → `'nonce-…'`. */
export const NONCE = 'nonce'

/**
 * The policy, checked once when the server is set up (an unknown
 * directive is a typo the browser would silently ignore) and written per
 * request with that request's nonce in place of the word `'nonce'`.
 */
export class Policy {
  readonly #directives: Directives
  readonly header: string

  constructor(directives: Directives, reportOnly: boolean) {
    this.#directives = directives
    for (const name of Object.keys(directives)) ensureDirective(name)
    this.header = reportOnly
      ? 'content-security-policy-report-only'
      : 'content-security-policy'
  }

  /** `default-src 'self'; script-src 'self' 'nonce-…'`; a directive without sources stands alone. */
  value(nonce: string): string {
    return written(Object.entries(this.#directives), nonce)
  }

  /** The whole policy for a page a build rendered, each nonce replaced by the page's hashes (from the build's manifest): how a report-only policy, which a `<meta>` can't carry, reaches such a page. */
  withHashes(hashes: PageHashes): string {
    return nonceToHashes(this.value(''), hashes).join('; ') // an empty nonce, written 'nonce-', is still a nonce source to replace
  }

  /** Only what a page's `<meta>` can't carry (`frame-ancestors 'none'`), for a page a build rendered; `null` when there is none. */
  outsideMeta(): string | null {
    const kept = Object.entries(this.#directives).filter(([name]) =>
      HEADER_ONLY_DIRECTIVES.has(name),
    )
    return kept.length > 0 ? written(kept, '') : null
  }
}

function written(
  directives: readonly (readonly [string, readonly string[]])[],
  nonce: string,
): string {
  return directives
    .map(([name, sources]) =>
      [name, ...sources.map((s) => sourceOf(s, nonce))].join(' '),
    )
    .join('; ')
}

function sourceOf(source: string, nonce: string): string {
  return source === NONCE ? `'nonce-${nonce}'` : source
}

function ensureDirective(name: string): void {
  if (DIRECTIVES.has(name)) return
  throw new Error(
    `securityHeaders: "${name}" is not a Content-Security-Policy directive (write it as in the header: 'script-src')`,
  )
}

/** The directives browsers know (CSP Level 3 and what is still honoured). */
const DIRECTIVES = new Set([
  'default-src',
  'script-src',
  'script-src-elem',
  'script-src-attr',
  'style-src',
  'style-src-elem',
  'style-src-attr',
  'img-src',
  'font-src',
  'connect-src',
  'media-src',
  'object-src',
  'child-src',
  'frame-src',
  'worker-src',
  'manifest-src',
  'prefetch-src',
  'base-uri',
  'form-action',
  'frame-ancestors',
  'sandbox',
  'report-to',
  'report-uri',
  'upgrade-insecure-requests',
  'require-trusted-types-for',
  'trusted-types',
])
