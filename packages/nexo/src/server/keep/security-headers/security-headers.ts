import type { Context } from '../../../shared/http/types'
import type { PageHashes } from '../../http/csp'
import type { Middleware } from '../middleware'
import { mint } from '../random'
import { withHeaders } from '../response'
import { Policy, type Directives } from './csp'

/** Each knob names a header: its value replaces the default, `false` leaves the header out. */
export interface SecurityHeadersOptions {
  /** `X-Content-Type-Options`, `nosniff` by default: a file is what its type says, never guessed. */
  contentTypeOptions?: string | false
  /** `Referrer-Policy`, `strict-origin-when-cross-origin` by default (the browsers' own): other sites see the origin only. */
  referrerPolicy?: string | false
  /** `X-Frame-Options`, `SAMEORIGIN` by default: no other site frames these pages. */
  frameOptions?: string | false
  /** `Cross-Origin-Opener-Policy`, `same-origin` by default: a page opened from another site gets no handle on it. */
  openerPolicy?: string | false
  /** `Cross-Origin-Resource-Policy`, `same-origin` by default: other sites cannot embed these files (hotlinking); `cross-origin` lets them. */
  resourcePolicy?: string | false
  /** `X-Permitted-Cross-Domain-Policies`, `none` by default: no Flash/PDF cross-domain policy files. */
  crossDomainPolicies?: string | false
  /** `X-DNS-Prefetch-Control`, `off` by default: the browser resolves no domain ahead of a click. */
  dnsPrefetchControl?: string | false
  /** `X-XSS-Protection`, `0` by default: the old filter off, it caused leaks of its own. */
  xssProtection?: string | false
  /** `Strict-Transport-Security`, sent on HTTPS only; 180 days with subdomains by default. */
  strictTransportSecurity?: string | false
  /**
   * `Content-Security-Policy`, none by default; see `Directives`. The nonce
   * is `ctx.nonce`. With bridge, `script-src` needs
   * `'inline-speculation-rules'` for the prefetch rules it writes inline.
   */
  csp?: Directives
  /** Send the policy as `Content-Security-Policy-Report-Only`: reported, not enforced. */
  reportOnly?: boolean
}

/**
 * Headers that tell the browser what it may do with each response — pages
 * and files alike — and a nonce per request for the site's own inline
 * scripts and styles under a Content Security Policy. On by default with
 * a set that breaks nothing; the policy is explicit. A header a handler
 * set itself is left as it is. A page a build rendered ahead of time
 * (`builtPage`) carries its policy in a `<meta>`, its inline scripts and
 * styles named by their hashes: it gets only what a `<meta>` can't hold
 * (`frame-ancestors`, `report-to`, `report-uri`, `sandbox`). A
 * report-only policy, which a `<meta>` can't carry, goes whole in its
 * header, with the hashes the build kept for that page (`builtHashes`).
 *
 *   keep({ router })                                   // the full set
 *   keep({ router, securityHeaders: false })                    // none
 *   keep({ router, securityHeaders: { frameOptions: false, resourcePolicy: 'cross-origin' } })
 *   keep({ router, securityHeaders: { csp: { 'script-src': ["'self'", 'nonce', "'inline-speculation-rules'"] } } })
 *   <script nonce={ctx.nonce}>…</script>
 */
export function securityHeaders(
  options: SecurityHeadersOptions = {},
  {
    builtPage,
    builtHashes,
  }: {
    builtPage: (ctx: Context) => boolean
    builtHashes: (ctx: Context) => PageHashes | null
  },
): Middleware {
  const fixed = new FixedHeaders(options)
  const reportOnly = options.reportOnly ?? false
  const policy = options.csp && new Policy(options.csp, reportOnly)

  /** The policy header's value for this request; `null` for none. */
  function policyFor(ctx: Context, nonce: string): string | null {
    if (!policy) return null
    if (!builtPage(ctx)) return policy.value(nonce)
    if (reportOnly) return policy.withHashes(builtHashes(ctx) ?? NO_HASHES)
    return policy.outsideMeta()
  }

  return (handler) => async (ctx) => {
    const nonce = mint()
    const response = await handler({ ...ctx, nonce })
    const headers = fixed.headersFor(ctx.url)
    const value = policyFor(ctx, nonce)
    if (policy && value) headers.push([policy.header, value])
    return withHeaders(response, headers)
  }
}

/** A built page the manifest names no hashes for. */
const NO_HASHES: PageHashes = { scripts: [], styles: [] }

/** The headers that don't change per request, resolved once: the default, the knob's value, or nothing. */
class FixedHeaders {
  private readonly always: [string, string][]
  private readonly https: [string, string][]

  constructor(options: SecurityHeadersOptions) {
    const chosen = (knob: Knob) => options[knob] ?? DEFAULTS[knob]
    const entries = (knobs: Knob[]) =>
      knobs.flatMap((knob): [string, string][] => {
        const value = chosen(knob)
        return value === false ? [] : [[HEADERS[knob], value]]
      })
    this.always = entries(SENT_ALWAYS)
    this.https = entries(['strictTransportSecurity'])
  }

  /** Each header and its value, for a request to `url`: HSTS only over HTTPS. */
  headersFor(url: URL): [string, string][] {
    const https = url.protocol === 'https:' ? this.https : []
    return [...this.always, ...https]
  }
}

type Knob = Exclude<keyof SecurityHeadersOptions, 'csp' | 'reportOnly'>

const HEADERS: Record<Knob, string> = {
  contentTypeOptions: 'x-content-type-options',
  referrerPolicy: 'referrer-policy',
  frameOptions: 'x-frame-options',
  openerPolicy: 'cross-origin-opener-policy',
  resourcePolicy: 'cross-origin-resource-policy',
  crossDomainPolicies: 'x-permitted-cross-domain-policies',
  dnsPrefetchControl: 'x-dns-prefetch-control',
  xssProtection: 'x-xss-protection',
  strictTransportSecurity: 'strict-transport-security',
}

const DEFAULTS: Record<Knob, string> = {
  contentTypeOptions: 'nosniff',
  referrerPolicy: 'strict-origin-when-cross-origin',
  frameOptions: 'SAMEORIGIN',
  openerPolicy: 'same-origin',
  resourcePolicy: 'same-origin',
  crossDomainPolicies: 'none',
  dnsPrefetchControl: 'off',
  xssProtection: '0',
  strictTransportSecurity: 'max-age=15552000; includeSubDomains',
}

/** Every knob but HSTS, which only means something over HTTPS. */
const SENT_ALWAYS = (Object.keys(HEADERS) as Knob[]).filter(
  (knob) => knob !== 'strictTransportSecurity',
)
