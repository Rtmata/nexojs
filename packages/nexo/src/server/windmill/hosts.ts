/** The static hosts whose own files the build writes. */
export type Host = 'cloudflare' | 'netlify' | 'vercel'

/** Headers for the paths a pattern names (`/*`, `/_built/*`, `/media/*`, `/sw.js`). A later rule is the narrower one. */
export interface HeaderRule {
  readonly path: string
  readonly headers: readonly (readonly [name: string, value: string])[]
}

/** What a static host needs to know, from the build: in its own files' order. */
export interface Site {
  /** The widest first: keep's headers for every path, a year for `/_built/`, each static folder's cache rule, the service worker's `no-cache`. */
  readonly headers: readonly HeaderRule[]
  /** The declared redirects, paths in boat's syntax (`/old/*`, `/consolas/:id`). */
  readonly redirects: readonly {
    readonly from: string
    readonly to: string
    readonly status: number
  }[]
  /** The folders with a not-found page of their own: `/en` for `en/404.html`. */
  readonly notFound: readonly string[]
}

/** How many header rules Cloudflare reads; it ignores the rest. */
export const CLOUDFLARE_HEADER_RULES = 100

/**
 * The files a static host reads its headers and redirects from, by their
 * name in `public/`:
 *
 * - Cloudflare: `_headers`, where a header set by two matching rules is
 *   joined with a comma, so a rule drops `Cache-Control` (`! cache-control`)
 *   before setting its own; `_redirects`, each with its code (Cloudflare's
 *   own is 302). It serves the nearest `404.html` up the path by itself,
 *   and takes no 404 rules.
 * - Netlify: `_headers`; `_redirects`, each with its code, then a 404 rule
 *   per language (`/es/* /es/404.html 404`): it serves only the root's
 *   `404.html` by itself, and a rule never hides a file that exists.
 * - Vercel: `vercel.json`, its `headers`, `redirects`, and `cleanUrls`, so
 *   `/en/about` is served from `en/about.html`.
 *
 * Formats: developers.cloudflare.com/pages/configuration/headers/ and
 * /redirects/, docs.netlify.com/manage/routing/headers/ and
 * /redirects/redirect-options/, vercel.com/docs/project-configuration/vercel-json.
 */
export function hostFiles(host: Host, site: Site): Map<string, string> {
  const redirects = site.redirects.map(
    ({ from, to, status }) => `${from} ${splat(to, ':splat')} ${status}\n`,
  )
  if (host === 'cloudflare')
    return new Map([
      ['_headers', headersFile(site.headers, { detach: 'cache-control' })],
      ['_redirects', redirects.join('')],
    ])
  if (host === 'netlify') {
    const notFound = site.notFound.map(
      (folder) => `${folder}/* ${folder}/404.html 404\n`,
    )
    return new Map([
      ['_headers', headersFile(site.headers, { detach: null })],
      ['_redirects', [...redirects, ...notFound].join('')],
    ])
  }
  const vercel = {
    cleanUrls: true,
    headers: site.headers.map(({ path, headers }) => ({
      source: path.endsWith('*') ? `${path.slice(0, -1)}(.*)` : path,
      headers: headers.map(([key, value]) => ({ key, value })),
    })),
    redirects: site.redirects.map(({ from, to, status }) => ({
      source: splat(from, ':splat*'),
      destination: splat(to, ':splat*'),
      statusCode: status,
    })),
  }
  return new Map([['vercel.json', `${JSON.stringify(vercel, null, 2)}\n`]])
}

/** A `_headers` file: each rule's path, its headers indented below, a blank line between rules; `detach` is dropped before each rule sets it. */
function headersFile(
  rules: readonly HeaderRule[],
  { detach }: { detach: string | null },
): string {
  const blocks = rules.map(({ path, headers }) => {
    const lines = headers.map(([name, value]) => {
      const dropped = name === detach ? `  ! ${name}\n` : ''
      return `${dropped}  ${name}: ${value}\n`
    })
    return `${path}\n${lines.join('')}`
  })
  return blocks.join('\n')
}

/** A path's wildcard segment (`/old/*`) written as the host names what it took. */
function splat(path: string, name: string): string {
  return path.replace(/\/\*(?=$|[?#])/, `/${name}`)
}
