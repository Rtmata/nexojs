/**
 * What a policy written into a page's `<meta http-equiv="Content-Security-Policy">`
 * can't hold: windmill's build leaves these out of the `<meta>` of the
 * pages it renders, and keep sends only these in the header of those
 * pages. Browsers ignore them in a `<meta>` (CSP Level 3, "the meta
 * element"): who may frame the page, where violations are reported, and
 * a sandbox.
 */
export const HEADER_ONLY_DIRECTIVES: ReadonlySet<string> = new Set([
  'frame-ancestors',
  'report-to',
  'report-uri',
  'sandbox',
])

/** What a page names by hash under its policy: its inline scripts and the built scripts it loads (`script-src`), and its inline styles (`style-src`); each `sha256-…`. */
export interface PageHashes {
  readonly scripts: readonly string[]
  readonly styles: readonly string[]
}

/**
 * A policy as its header writes it, each nonce source replaced by the
 * page's hashes: the script ones in the script directives, the style ones
 * in the style directives, both in `default-src`. A directive without a
 * nonce keeps its sources. The directives come back one by one, as written.
 *
 *   nonceToHashes("script-src 'self' 'nonce-ab12'", { scripts: ['sha256-x'], styles: [] })
 *   // ["script-src 'self' 'sha256-x'"]
 */
export function nonceToHashes(policy: string, hashes: PageHashes): string[] {
  const directives: string[] = []
  for (const written of policy.split(';')) {
    const [name, ...sources] = written.trim().split(/\s+/)
    if (!name) continue
    const hashesHere = [
      ...(name.startsWith('script') || name === 'default-src'
        ? hashes.scripts
        : []),
      ...(name.startsWith('style') || name === 'default-src'
        ? hashes.styles
        : []),
    ]
    const nonceAt = sources.findIndex((source) => source.startsWith("'nonce-"))
    const kept = sources.filter((source) => !source.startsWith("'nonce-"))
    if (nonceAt !== -1)
      kept.splice(
        nonceAt,
        0,
        ...[...new Set(hashesHere)].map((hash) => `'${hash}'`),
      )
    directives.push([name, ...kept].join(' '))
  }
  return directives
}
