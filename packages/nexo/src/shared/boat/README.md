# boat

The router. On the server it finds the handler for each request and builds links to named routes, in as many languages as the site has. In the browser, the same route patterns pick the page without a trip to the server.

## At a glance

```ts
import { boat, notFound, route } from '@nexoamigos/nexo/boat'
import { keep } from '@nexoamigos/nexo/keep'

const games = new Map([['pong', { title: 'Pong' }]])
export const gameRoute = route('game', {
  en: '/en/games/:id',
  es: '/es/juegos/:id',
})

const router = boat({ languages: ['en', 'es'] })
  .get('/', () => new Response('home'))
  .get(gameRoute, {
    load: ({ params }) => games.get(params.id) ?? notFound(),
    page: (game, { params, lang, link }) =>
      new Response(
        `${game.title} · ${link(gameRoute, { id: params.id }, lang === 'en' ? 'es' : 'en')}`,
      ),
  })
  .redirect('/games/:id', gameRoute)
  .notFound(
    ({ url }) => new Response(`No ${url.pathname} here`, { status: 404 }),
  )

await keep({ router }).listen(3000)
```

| Request           | Answer                                                  |
| ----------------- | ------------------------------------------------------- |
| `/en/games/pong`  | 200 `Pong · /es/juegos/pong`                            |
| `/es/juegos/pong` | 200 `Pong · /en/games/pong`                             |
| `/en/games/myst`  | 404 `No /en/games/myst here` (`notFound()` from `load`) |
| `/games/pong`     | 301 to `/en/games/pong`                                 |

`gameRoute.href({ id: 'tetris' }, 'es')` gives `/es/juegos/tetris` anywhere, without the router.

## Setup

The server router is `@nexoamigos/nexo/boat`; the browser one is `@nexoamigos/nexo/boat/client`. keep serves the server router: `keep({ router })`.

## Routes

- `router.get(path, handler)`, and `post`, `put`, `patch`, `delete`. A handler gets a context and returns a standard `Response`: `({ request, url, params, lang, link }) => new Response(…)`. There are no response helpers. Throwing a `Response` ends the request with it too.
- Paths take `:name` params and a trailing `*` wildcard. Params arrive decoded: `/games/:id` gives `params.id`.
- **Registration order never matters.** The most specific route wins (a static segment beats a param, a param beats a wildcard). Two routes that would answer exactly the same URLs throw at once, instead of one silently hiding the other.
- `HEAD` is answered by the `GET` route, and a path that exists for other methods gets 405: both are keep's work, using the router's `match` and `allowed`.
- **A route in two parts:** `{ load, page }`. `load` gets the data; `page` turns it into a `Response`. A page with nothing to load leaves `load` out, and `page` takes the context alone: `{ page: (ctx) => …, prerender: true }`; TypeScript picks the shape by whether `load` is there. A `Response` returned or thrown by `load` ends the request there, which is how a loader redirects. `notFound()` from `load` says "the route matched, but what it names isn't there", and the router answers with its `notFound` page.
- `router.notFound(handler)` and `router.onError(handler)` replace the default 404 and 500 answers.
- Paths under `/_nexo/` are Nexo's own (bridge's script, witness, terminal): a route or a redirect written there throws where it is registered. The check reads the path as written, so `/:slug` or `/en/_nexo/…` are fine.

## Names and links

- **Two ways to register, told apart by what you pass, never by its text:** a path (`router.get('/health', handler)`, a route with no name) or a `route()`. A name, or a path per language, always goes in `route()`.
- `route('game', paths)` declares a route on its own, in any file: `router.get(gameRoute, handler)`. Links to it are checked by the editor (a missing param is a type error) and built without the router: `gameRoute.href({ id: 'nes' }, 'es')`. `router.href('game', …)` and `ctx.link('game', …)` build them by name too.
- A link is always one the router matches back: a param holding `/` or `\` throws (no route could match the encoded URL; a `*` takes several segments), a param missing from the values throws (one inherited from `Object.prototype` doesn't count), and a `*` value's empty parts are dropped, so `/*` filled with `/evil.com` gives `/evil.com`, never `//evil.com`, another host.
- A redirect goes to a path, a full URL, a `route()` or a function. A route's bare name is refused: pass its `route()`. A `route()` target and the route registered under its name must have the same paths, in either order; otherwise registering the second throws, since the redirect would send visitors to URLs nothing answers.
- `router.check()` throws if something declared can't work, such as a redirect to a `route()` never registered. keep calls it when the server starts.

## Languages

```ts
const router = boat({
  languages: ['en', 'es'],
  langFrom: ['prefix', { cookie: 'lang' }, 'header'],
})
const consoleRoute = route('console', {
  en: '/en/console/:id',
  es: '/es/consola/:id',
})
router.get(consoleRoute, handler)
```

- A route may have a path per language. Each becomes a normal route, and `ctx.lang` says which answered. A route declared per language needs a path for each language, unless it says `{ only: ['es'] }`. Two keys that are one language spelled apart (`es-MX` and `es_mx`) throw.
- `langFrom` says where a request's language comes from: `'prefix'`, `'subdomain'`, `'header'`, `{ cookie }`, `{ query }`, a list tried in order, or your own function. With a subdomain or a cookie, two languages may share a path.
- `ctx.link('console', { id }, 'es')` links in another language; without the language, in the request's own.
- `router.alternates(ctx)` gives the current page's URL in every language it exists in, for a language switcher or `hreflang` links.

## Redirects

```ts
router.redirect('/', '/en')
router.redirect('/consolas/:id', consoleRoute) // 301, the same id
router.redirect('/old/:id', (ctx) => `/new/${lookup(ctx.params.id)}`)
```

A declared redirect is known to the router, so tools can list it or write it out for a static host. Params carry over to the target. Its status is 301, 302, 303, 307 or 308 (301 by default), and `{ only }` a list of languages: anything else throws where the redirect is declared, not on every visit. For a page that only sometimes redirects, return `redirect(url)` from its `load`.

## Prerendering

```ts
router.get('/', { page: home, prerender: true })
router.get(gameRoute, {
  load: ({ params }) => games.get(params.id) ?? notFound(),
  page: (game) => new Response(game.title),
  prerender: { params: () => [...games.keys()].map((id) => ({ id })) },
})
```

- A route says the build renders it ahead of time where it is registered, next to `load` and `page`: `prerender: true` for a path without params, or `prerender: { params }`, a function (it may be async) giving the params of each page, computed by code from a database, files or an API. Each language the route has gets its pages without saying it twice; `params()` runs once for all of them.
- A mistake throws where the route is registered: a value other than `true` or `{ params }`, `true` on a path with params (which pages?), or `prerender` on a method other than GET. A route written as one function has no place for it: write it as `{ page, prerender }`.
- `router.prerendered(origin)` is what windmill's build reads, and changes nothing: `{ pages, notFound, redirects }`. Each page is `{ route, lang, url }`, with the route's name (or path) and a full URL at `origin`. When the language lives in the host (`langFrom: 'subdomain'`), each language's pages are at its own host (`https://es.museo.mx/arcade`), where a request reads the language back. `notFound` says where each language's not-found page is asked for: `/404` in no language, then `/en/404` with `'prefix'`, or `/404` at each language's host; the build asks keep for the `notFound` handler's page there directly (`fetch(request, { notFound: true })`), so a route that matches those paths (`/*`, or an app's own `/404`) doesn't get in the way. Two languages at one URL that only a cookie, a header or a query tells apart can't be two files: `prerendered()` throws, saying so. `redirects` lists each declared redirect as a static host writes it, `{ from, to, status }`, paths in the router's syntax with their fixed parts encoded (`/old/*` → `/en/*`, `/caf%C3%A9/:id`): each language of the source goes to the target in that language (a source in no language, to the default one's), and `to` is `null` when a function works it out, which no static host can run. Each also carries `matches(segments)`, the router's own rule for its source over a path's decoded segments, so the build checks a link against a redirect exactly as the router would answer it.

## In the browser

```tsx
import * as connector from '@nexoamigos/nexo/connector'
import { mount } from '@nexoamigos/nexo/omino/client'
import { boat, navigationUrl, routes } from '@nexoamigos/nexo/boat/client'

const router = boat({
  routes: routes()
    .get('/', { page: () => <h1>Home</h1> })
    .get('/games/:id', {
      load: ({ params, signal }) => getGame(params.id, signal),
      page: (game) => <h1>{game.title}</h1>,
      failed: ({ retry }) => <button onclick={retry}>Try again</button>,
    }),
  source: navigationUrl(),
  reactivity: connector,
  signal,
})
router.notFound(({ url }) => <p>No {url.pathname} here</p>)

mount(
  <main aria-busy={() => router.data.isLoading.get()}>{router.page}</main>,
  document.body,
  { signal, reactivity: connector },
)
```

- `routes()` takes one route per call, as the server's router does: `.get(path, route)` with a path or a `route()` (each of its paths). It uses the server's patterns (params, wildcards, decoding, the most specific wins; two paths for the same URLs throw, as on the server), and its `match` is the plain function the router takes. You may pass your own instead.
- A route is `{ load?, page, failed? }`. `load` gets `{ params, url, signal }`; the latest navigation wins and a stale answer is dropped. While it loads, the page before stays and `router.data.isLoading` says so.
- `page`'s data is typed as what its `load` returns, without `notFound()`, however `load` is written (`({ params }) => getGame(params.id)` included): one call per route is what lets TypeScript read each one on its own. A misspelled field of the data doesn't compile.
- `router.page` is a hole for omino: put it where the page goes.
- `failed` is the page for a `load` that throws, with `{ error, retry }`. A route's own wins over `router.failed(page)`. Without either, the page before stays and the error is reported.
- **Where the URL comes from:** `navigationUrl()` (the Navigation API), `historyUrl()` (`pushState`), `hashUrl()` (`#/games/3`, any scheme, `tauri://` included) or `memoryUrl()` (tests, embedded views).
- Clicks on links the router claims are taken; `router.visit(url)` goes there from a script. A URL no route claims leaves for real, and the server answers it. With `notFound` set, the router claims every URL of the site; another site's URL is never the router's. A link the page's `<base target>` sends to another window is the browser's too.
- A `load` that returns `notFound()` shows the `notFound` page. Without one, the router leaves for that URL in place of its entry, and the server's own not-found page answers it, as without JavaScript (`memoryUrl()` has no server: the page before stays). `hashUrl()` leaves for its server on http(s); behind another scheme (`tauri:`, `file:`) its own paths reach no server, so a leave for one keeps the page before and is reported (`reportError`, naming the URL). Another site is always left for.
- Scroll and focus are boat's: a new page starts at the top, or at its `#target`, and then the focus goes where bridge sends it after a swap: the element the `#hash` names, else the focused element when it is still there (a link in the shell), else the new page's `autofocus`, else, when the focus left with the old page, the document's start. Back and forward return to where the visitor was in that entry of the history (the same URL visited twice is two places, and so is a `#hash` jump's entry: the position is kept as the visitor scrolls), and leave the focus alone. The page lands at once, as after a native navigation, even under `scroll-behavior: smooth`.
- With `historyUrl()` and `hashUrl()`, a `#hash` jump within the page and an entry the router doesn't own (bridge's) are the browser's: back and forward over them load nothing. Back and forward between two entries of the same URL are the router's. Each entry the router writes carries `{ nexoEntry }` as its history state, the key its scroll position is kept under.

## Why it works this way

- **Standard `Request` in, `Response` out.** A handler is a plain function you can call in a test. Helpers like `c.html()` would be a second way to answer, to learn and to keep in step with the platform.
- **The most specific route wins, and clashes are errors.** First-match-in-order routing makes registration order a hidden rule; here a mistake is found when the server starts.
- **Routes in code, as values.** `route()` makes links checkable from any file, and it is the one way to name a route: a text that meant a path when it started with `/` and a name otherwise was set aside, since a typo silently changed its meaning. File-based routing can come later as a layer that calls the same router.
- **"Not found" has two kinds.** No route at all, and a route whose thing doesn't exist. Both reach the same page, but a loader can say the second without faking a missing route.
- **Languages are routes, not a rewrite.** Each language's path is a real route, so links, redirects and `alternates` know about every language with no URL rewriting in between.
- **A page says it is prerendered where it is declared.** The route already knows its paths in every language, so one `prerender` gives them all; a central list in the build would repeat them, and crawling from `/` would miss pages nothing links to.
- **The browser router imports nothing.** It takes `match`, the URL source and the signals library as values, so it works without omino or connector, and a desktop app picks the hash while a site picks the Navigation API.
