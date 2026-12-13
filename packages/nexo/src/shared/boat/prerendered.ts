import type { Languages } from './language'
import { Pattern } from './pattern'
import { Variants } from './route'
import type { Route } from './route-table'
import type { RedirectTarget } from './router'
import { isAbsolute } from './redirects'
import type {
  NotFoundPage,
  Params,
  Prerender,
  Prerendered,
  PrerenderedPage,
  PrerenderedRedirect,
} from './types'

/**
 * The pages a build renders ahead of time, where each language's
 * not-found page is asked for, and the declared redirects (see
 * `router.prerendered`). A page is at the
 * origin, unless its language lives in the host (`langFrom: 'subdomain'`):
 * then it is at that language's host, where a request reads it back.
 */
export async function prerenderedOf(
  routes: readonly Route[],
  languages: Languages<string>,
  origin: string,
): Promise<Prerendered> {
  const base = new URL(origin)
  const atHost = (lang: string | undefined, path: string) => {
    const url =
      lang === undefined ? undefined : languages.urlInLanguage(base, lang, path)
    return url && URL.canParse(url) ? url : undefined
  }

  // every page of every route marked prerender; a route's languages share one call to its params()
  const pages: PrerenderedPage[] = []
  const asked = new Map<Prerender, Promise<readonly Params[]>>()
  for (const route of routes) {
    const { prerender } = route
    if (!prerender) continue
    let list: Promise<readonly Params[]> | undefined = asked.get(prerender)
    if (!list) {
      list =
        prerender === true
          ? Promise.resolve([{}])
          : Promise.resolve(prerender.params())
      asked.set(prerender, list)
    }
    for (const params of await list) {
      const path = route.pattern.fill(route.pattern.pick(params))
      const url = atHost(route.lang, path) ?? new URL(path, base).href
      pages.push({
        route: route.name ?? route.pattern.path,
        lang: route.lang,
        url,
      })
    }
  }

  // two languages at one URL: a file can hold only one of them
  const byUrl = new Map<string, PrerenderedPage>()
  for (const page of pages) {
    const other = byUrl.get(page.url)
    if (other && other.lang !== page.lang)
      throw new Error(
        `boat: route "${page.route}" is prerendered in "${other.lang}" and "${page.lang}" at the same URL ${page.url}; a prerendered page needs a URL of its own in each language: read the language from the path ('prefix') or the host ('subdomain', with the site's origin)`,
      )
    byUrl.set(page.url, page)
  }

  // the not-found page: at a URL in no language, then in each language whose URL the request reads back
  const notFound: NotFoundPage[] = [
    { lang: undefined, url: new URL('/404', base).href },
  ]
  for (const lang of languages.list) {
    const url = atHost(lang, '/404') ?? new URL(`/${lang}/404`, base).href
    if (languages.of(new Request(url)) === lang) notFound.push({ lang, url })
  }

  // every declared redirect, each language of its source to the target in that language (else the default one), as a static host can't ask the request
  const redirects: PrerenderedRedirect[] = []
  for (const route of routes) {
    if (!route.redirect) continue
    const { to, status } = route.redirect
    const lang = route.lang ?? languages.default
    const { pattern } = route
    redirects.push({
      from: written(pattern),
      to: targetOf(to, lang),
      status,
      matches: (segments) => pattern.match(segments) !== null,
    })
  }

  return { pages, notFound, redirects }
}

/** A redirect's target as a static host writes it; null for a function. */
function targetOf(to: RedirectTarget, lang: string | undefined): string | null {
  if (typeof to === 'function') return null
  if (typeof to !== 'string') {
    const variants = Variants.of(to)
    return written(variants.in(variants.firstOf([lang])))
  }
  if (isAbsolute(to)) return to
  const end = to.search(/[?#]/)
  if (end === -1) return written(new Pattern(to))
  return written(new Pattern(to.slice(0, end))) + to.slice(end)
}

/** A path in the router's syntax, its fixed segments encoded as in a URL: `/café/:id` → `/caf%C3%A9/:id`. */
function written(pattern: Pattern): string {
  const segments = pattern.segments.map((segment) =>
    segment.kind === 'static'
      ? encodeURIComponent(segment.value)
      : segment.kind === 'param'
        ? `:${segment.name}`
        : '*',
  )
  return `/${segments.join('/')}`
}
