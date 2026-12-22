# keep

The server. It takes a router, answers requests with it, serves files from folders, and keeps every answer safe by default.

## At a glance

```ts
import { keep } from '@nexoamigos/nexo/keep'
import { boat } from '@nexoamigos/nexo/boat'

const router = boat()
  .get('/', () => new Response('hello'))
  .post('/order', () => new Response('ordered', { status: 201 }))

const server = keep({ router, static: './public' })

await server.fetch(new Request('http://localhost/'))
// 200 "hello", with X-Content-Type-Options: nosniff and the other safe headers
await server.fetch(
  new Request('http://localhost/order', {
    method: 'POST',
    headers: { origin: 'https://elsewhere.example' },
  }),
)
// 403: a request that changes something must come from this site
await server.fetch(new Request('http://localhost/robots.txt'))
// 200, the file from ./public, with an ETag and Cache-Control: no-cache

await server.listen(3000)
```

## Setup

```ts
import { keep } from '@nexoamigos/nexo/keep'
import { boat } from '@nexoamigos/nexo/boat'

const router = boat().get('/', () => new Response('hello'))
await keep({ router, static: './public' }).listen(3000)
```

The router may also be a plain `(request) => Response` function. Every option below has a safe default; only `router` is required.

## Options

| Option            | Default         | What it does                                                                                                                                                                                                         |
| ----------------- | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `router`          | required        | A `boat()` router, anything meeting `KeepRouter`, or a plain `(request) => Response` function.                                                                                                                       |
| `static`          | none            | Folders served when no route matches: `'./public'`, `{ dir, at, cache, watch }`, or a list of both. Routes always win.                                                                                               |
| `scripts`         | none            | The app's browser scripts: `{ entry, at }`, or a list. Each entry is bundled when keep is created and served at exactly `at`, before the router.                                                                     |
| `idleTimeout`     | `2 * 60 * 1000` | Milliseconds a silent connection stays open (0: forever; at most 255 s, Bun's limit). A stream sending heartbeats more often stays open.                                                                             |
| `csrf`            | on              | Requests that change something must come from this site. `false` turns it off; `{ trusted, except, strict }` tunes it.                                                                                               |
| `securityHeaders` | on              | The headers every response carries. `false` turns them off; an object tunes each one or adds a Content Security Policy.                                                                                              |
| `idempotency`     | on              | A request sent twice with the same `Idempotency-Key` is answered once. `false` turns it off (a proxy that already does it); `{ ttl, store, scope }` tunes how long (an hour by default), where and whose it is kept. |
| `env`             | none            | What windmill's `declareEnv` returns: its public values go into every script keep bundles, as `__nexoPublicEnv`, where `declareEnv` reads them on the page.                                                          |

## The server

| Member                                                  | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `use(middleware)`                                       | Wraps every request. A `Middleware` is `(handler) => handler`; `{ onStart, onRequest, onResponse, scripts }` hooks work too: their `scripts` are served and built as the app's own (bridge's `/_nexo/bridge.js`).                                                                                                                                                                                                                                             |
| `fetch(request, { asset, preloads, images, notFound })` | Answers one request without a network: tests, and how windmill's build renders a page. `asset`, optional, is what `ctx.asset` answers, and `preloads` what `ctx.preloads` does: the build renders pages with its URLs. `images`, optional, is `ctx.images`: the build's takes the variants `image()` makes. `notFound: true` answers with the router's not-found page in the request's language, whatever route the path matches: each language's `404.html`. |
| `setup`                                                 | How it is set up, read-only, for windmill's build: `router`, the `static` folders with their `cache`, the `scripts` (the hooks' too: read when asked, after `use()`), and `publicEnv`.                                                                                                                                                                                                                                                                        |
| `listen(port = 3000, options)`                          | Runs the `onStart` hooks, checks the folders, then listens. `0` picks a free port: read it from `url`. The options are below, in "In production".                                                                                                                                                                                                                                                                                                             |
| `url`                                                   | Where it listens, once it does; `null` before and after.                                                                                                                                                                                                                                                                                                                                                                                                      |
| `stop({ grace })`                                       | No new requests; the ones running get `grace` ms (5000) to finish, then their connections are closed.                                                                                                                                                                                                                                                                                                                                                         |

A middleware wraps the whole flow; the first one added is the outermost. The order keep itself uses: `securityHeaders` (every answer gets its headers, even a refusal), `csrf`, `idempotency`, the `scripts`, then yours, then the request flow.

```ts
server.use({
  onRequest: (ctx) =>
    ctx.url.pathname === '/health' ? new Response('ok') : undefined,
  onResponse: (ctx, response) => response,
})
```

## What happens to a request

1. With `health`, its path answers before anything else, middlewares included.
2. A trailing slash is redirected away (301; 308 for other methods, so a POST stays a POST).
3. With `built`, a file from the build's public folder (GET and HEAD only).
4. The router's most specific route answers. HEAD is answered by the GET route, body dropped.
5. Otherwise, without `built`, a file from the static folders (GET and HEAD only).
6. Otherwise, 405 when the path exists for other methods.
7. Otherwise, the router's 404.

A `Response` thrown anywhere is the answer; anything else thrown goes to the router's error handler, with the context of the route that failed.

A handler only sets an `ETag`: when a GET or HEAD brings an `If-None-Match` that names it (compared weakly, as HTTP asks: `W/"v1"` names `"v1"`, `*` names any), keep answers 304 with no body, keeping `ETag`, `Cache-Control`, `Vary`, `Content-Location`, `Date`, `Expires` and every `Set-Cookie` (a session the handler renewed still reaches the browser). Any other answer is compressed when that pays (see "Compression").

## Static files

```ts
static: [
  './public',
  { dir: './data/media', at: '/media', cache: 'immutable', watch: false },
]
```

Every file comes with a weak `ETag` (from its size and the time it changed, to the millisecond) and `Last-Modified`, answers `304` to `If-None-Match` and `If-Modified-Since`, serves byte ranges (`Range`, with `If-Range`), and never leaves its folder: hidden files, paths with `..` and symlinks pointing out are 404.

| `cache`       | `Cache-Control`                         | For                                                             |
| ------------- | --------------------------------------- | --------------------------------------------------------------- |
| unset         | `no-cache`                              | Files that change on deploy: the browser asks, a 304 answers.   |
| `'immutable'` | `public, max-age=31536000, immutable`   | Files named by their content: the browser never asks again.     |
| ms (a number) | `public, max-age=<seconds, rounded up>` | Files that may be a little old: `24 * 60 * 60 * 1000` is a day. |
| `false`       | none                                    | The browser guesses from the date.                              |

While listening, the files of each folder are known from memory and the folder is watched for changes, at one inotify watch per folder (Bun 1.4; Bun 1.3 took one per file): a miss answers 404 from memory, and the startup report says which files a route shadows. A folder whose files never change while the server runs sets `watch: false`: no index and no watcher at all, every request asks the disk (as Express's serve-static and Caddy's file_server always do), the server starts as fast with 70 files as with 70,000, and the shadow report leaves that folder out.

Folders at the same path answer in the order given. A file is reported when the server starts if a route, a folder given before it, or Nexo's own paths answer its URL first; under `/_nexo/` that is only true when bridge, witness or terminal are used, and the report says so.

The same files on a route of your own: `router.get('/covers/*', files('./data/covers', { cache: 'immutable' }))`.

## Scripts

```ts
keep({ router, scripts: { entry: './src/client.ts', at: '/app.js' } })
```

The page writes its own `<script type="module" src={ctx.asset('/app.js')}></script>`; nothing is injected (`ctx.asset` is the path itself in development, the build's hashed URL in production). The entry and everything it imports become one browser-ready file when the server starts (or at the first request for it, without `listen()`), and `listen()` waits for it: a script that can't be bundled stops the server from starting. With `built`, nothing is bundled: the build's public folder has the scripts. It is served at exactly `at`, for GET and HEAD, with an `ETag` and `Cache-Control: no-cache`, so the browser asks each time and a 304 answers while the script is the same. `at` is a path as the browser sends it (encoded, with no query or hash) and with no trailing slash, which keep redirects away for routes and static files; keep throws otherwise, naming the path to write. Several scripts: a list, `[{ entry, at }, { entry, at }]`.

With `env` (what windmill's `declareEnv` returns), every bundle carries its public values as `__nexoPublicEnv`, so `declareEnv` on the page reads them; private ones never reach it.

```ts
import { env } from './env' // declareEnv({ SITE_NAME: { public: true, default: 'Gaming Reservoir' }, … })
keep({ router, env, scripts: { entry: './src/client.ts', at: '/app.js' } })
```

Scripts answer before the router. A path written twice stops `listen()` with an error naming both: two scripts at one path, a path under `/_nexo/` (Nexo's own: only a hook's script goes there, as bridge's does), a route for exactly that path, or a static file there. A route that only matches it (`/:slug`, `/*`) does not count: the script answers first.

The same pieces, for a script on a route of your own:

| Piece                                    | What it does                                                                                 |
| ---------------------------------------- | -------------------------------------------------------------------------------------------- |
| `new ClientScript(entry, { publicEnv })` | Starts bundling the entry at once; `publicEnv` goes in as `__nexoPublicEnv`.                 |
| `ready()`                                | Resolves once it is bundled; rejects with the bundler's error.                               |
| `handle(request)`                        | The script with its `ETag`, or a 304 when `If-None-Match` names it.                          |
| `bundleForBrowser(entry, { publicEnv })` | The browser-ready JS text: types stripped, imports bundled, not minified. Nothing is cached. |

```ts
import { ClientScript, keep } from '@nexoamigos/nexo/keep'

const admin = new ClientScript('./src/admin.ts')
keep({ router }).use({
  onStart: () => admin.ready(),
  onRequest: (ctx) =>
    ctx.url.pathname === '/admin/app.js'
      ? admin.handle(ctx.request)
      : undefined,
})
```

## csrf — requests that change something must come from here

One question for every request that is not GET, HEAD or OPTIONS, answered by the first proof that can speak: the browser's `Sec-Fetch-Site`, then its `Origin`, then a token this site issued. A request from outside gets a 403 before any handler runs.

| Knob      | What it does                                                                            |
| --------- | --------------------------------------------------------------------------------------- |
| `trusted` | Origins whose requests count as this site's: `['https://admin.museo.mx']`.              |
| `except`  | Paths never judged: as written, or a prefix ending in `/` (`'/api/'`).                  |
| `strict`  | A request nobody can vouch for is refused. By default it passes (curl, tests, servers). |

The token: every request gets one in `ctx.csrf.token`. A browser without it is given it in a cookie (`__Host-csrf` over HTTPS and on localhost, `csrf` elsewhere; behind a proxy, HTTPS is what `behind` says the public URL is) only when the handler read `ctx.csrf.token`, as Django's `get_token`: a file, or a page without a form, sets no cookie, so a CDN can keep it and no shared cache hands one token to everyone. The cookie goes next to any the handler set itself. A page windmill's build rendered ahead of time never gets one: it is the same for every visitor, so it writes no token (the build stops when one does). A form puts it in a hidden field, a `fetch` in a header:

```tsx
;<input type="hidden" name="_csrf" value={ctx.csrf.token} />
// or
fetch('/order', { method: 'POST', headers: { 'x-csrf-token': token } })
```

Only `strict` mode needs the token; with the browser's headers it is never asked for.

## securityHeaders — the headers every response carries

On by default: `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: SAMEORIGIN`, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`, `X-Permitted-Cross-Domain-Policies: none`, `X-DNS-Prefetch-Control: off`, `X-XSS-Protection: 0`, and over HTTPS `Strict-Transport-Security: max-age=15552000; includeSubDomains`. Each is a knob (`frameOptions`, `resourcePolicy`, `strictTransportSecurity`…) taking its own value or `false`. A header a handler set itself stays. `X-Frame-Options: SAMEORIGIN` lets only pages of the same origin show yours in an `<iframe>`: to be framed from elsewhere (another port counts), give `frameOptions: false` and, to say who may, a policy's `frame-ancestors`.

A Content Security Policy is written as it is sent, with `'nonce'` standing for the nonce keep mints per request:

```ts
keep({
  router,
  securityHeaders: {
    csp: {
      'default-src': ["'self'"],
      'script-src': ["'self'", 'nonce', "'inline-speculation-rules'"],
      'worker-src': ["'self'", 'blob:'],
    },
    reportOnly: true, // Content-Security-Policy-Report-Only while you try it
  },
})
// in a page:
<script nonce={ctx.nonce}>…</script>
```

omino writes the nonce on the `<style>`s of its components when the page passes it, `render(page, { nonce: ctx.nonce })`.

A page windmill's build rendered ahead of time is the same for every visitor, so it carries no nonce: its policy is in a `<meta http-equiv="Content-Security-Policy">` in the page, naming its inline scripts and styles by their hashes. With `built`, keep sends such a page (one the manifest lists) only what a `<meta>` can't carry: `frame-ancestors`, `report-to`, `report-uri` and `sandbox`, or no policy header when the policy has none of them. A report-only policy can't live in a `<meta>` (browsers ignore it there), so it stays a header: keep sends a built page the whole policy as `Content-Security-Policy-Report-Only`, the nonce replaced by the hashes the build kept for that page in its manifest. A page the server renders keeps its nonce.

`'inline-speculation-rules'` lets bridge's prefetch rules through. `'worker-src'` with `blob:` lets jungle's `scheduleAhead` make its timer worker (without it, `worker-src` falls back to `script-src`, which doesn't allow `blob:`; never put `blob:` in `script-src` for it). An unknown directive name throws at setup.

## idempotency — a request sent twice is answered once

A client that may have to send a request again (bridge, when no response came back) puts the same `Idempotency-Key` on every try. keep records the first answer under the key and plays it again (`Idempotent-Replayed: true`) for the rest; the same key with another request is refused (422), and while the first is still being answered so is a second (409). Server errors (5xx), a stream of events (`text/event-stream`, which may never end) and answers over 1 MB are not recorded: a retry runs again; an answer over 1 MB reaches the client as it streams, never held whole. A path no route answers (404, 405, the trailing-slash 308) is not recorded either: it changed nothing; what a hook or a middleware answers for a path with no route is recorded as any other answer, whatever its status. Requests without the header pass as they are.

| Knob    | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ttl`   | Milliseconds an answer is kept, above 0; an hour by default. While the handler still runs, its claim on the key is renewed every half `ttl` (at most about 24 days apart, the longest a timer waits), and an answer that took longer than `ttl` is logged.                                                                                                                                                                                          |
| `store` | Where answers are kept: `new MemoryStore()` by default, `{ maxEntries }` (10 000) past which the oldest answered ones leave first; a claim still being answered never does.                                                                                                                                                                                                                                                                         |
| `scope` | Whose a key is, `(ctx) => string \| null`: two clients sending the same key never share an answer. By default keep's csrf cookie, else the `Authorization` header; with neither the key is everyone's, and a recorded `Set-Cookie` is never played again. keep sends its csrf cookie only to a browser whose page read `ctx.csrf.token`: an app that never shows the token (relying on `Origin`) and sends no `Authorization` has every key shared. |

```ts
keep({ router, idempotency: { ttl: 24 * 60 * 60 * 1000, store: myRedisStore } }) // ms, as every Nexo time; any { claim, get, set, renew, delete }
keep({
  router,
  idempotency: { scope: (ctx) => ctx.request.headers.get('x-user-id') },
})
```

A store shared by several servers must make `claim` one atomic step — Redis `SET key value NX PX ttl` — so two tries arriving at once can't both run the request. Each recording names its `owner`, the try that claimed the key: `set`, `renew` and `delete` change nothing when the live recording has another owner, so a try whose claim ran out never touches the claim of the try after it. With Redis each is a small script that reads the owner and writes in one step (`SET … XX PX`, `PEXPIRE`, `DEL`); `store.ts` shows it. The memory store is atomic by being synchronous.

## In production

```ts
import { whenAskedToStop } from '@nexoamigos/nexo/windmill'

await server.listen(3000, {
  built: './dist',
  signal: whenAskedToStop(),
  behind: { origin: 'https://museo.mx' },
  clientAddress: { header: 'x-forwarded-for', depth: 1 },
  health: '/health',
})
```

`main.ts` passes these; `dev.ts` calls `listen(3000)` as always. Every option is optional.

| Option          | What it does                                                                                                                                       |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `signal`        | Aborting it stops the server, as `stop()` does. windmill's `whenAskedToStop()` aborts on SIGTERM (systemd, Docker) and Ctrl+C.                     |
| `built`         | The folder windmill's build wrote: its public files answer before the router, and `ctx.asset` gives their hashed URLs.                             |
| `behind`        | The proxy in front: `{ origin }`, or `{ protocolHeader, hostHeader }` (at least one, never with `origin`) to read the public URL from its headers. |
| `clientAddress` | `{ header, depth }`: `ctx.clientAddress` is the header's entry `depth` places from the right.                                                      |
| `health`        | `'/health'`, or `{ at, check }`: a path answered before everything else, for a balancer.                                                           |

### The build

`built: './dist'` reads `dist/server/manifest.json`, which the build writes; without it, or with a file that isn't one, `listen()` fails and says to run the build, naming what is wrong with the file; one that can't be read (permissions, a folder) says so instead, with the system's error as its cause. Then `dist/public` answers before the router, for GET and HEAD:

- a path answers its file, and `/x` answers `x.html` (`/` answers `index.html`), so prerendered pages keep Nexo's slashless URLs; a page is served at that URL only: `/x.html` and `/index` redirect there (308, query kept), so an old link still works and the page always gets the policy and cookies of a built page;
- every file under `/_built/`, where the build puts what it names by a hash, gets `Cache-Control: public, max-age=31536000, immutable`; files under a static folder that had its own `cache` keep that rule; every other file, and the app's service worker (the manifest's `serviceWorker`, `/sw.js`) even inside such a folder, gets `no-cache`, with the same `ETag`, `Last-Modified`, 304s and byte ranges as the static folders;
- when the pages differ by host (boat's `langFrom: 'subdomain'`), the build writes one folder per host, and the request's host picks it (the public host, with `behind`);
- a static host's own files the build wrote (`_headers`, `_redirects`, `vercel.json`) are never served: they are the host's, not the site's;
- a page the build rendered gets no csrf cookie (a CDN keeps no answer that sets one) and, of a Content Security Policy, only what its `<meta>` can't carry, or a report-only policy whole with the page's hashes from the manifest (see `securityHeaders`);
- a text file with copies the build compressed next to it (`client-5f3a9c.js.br`, `.gz`) is sent as the copy the browser takes, brotli first, with `Content-Encoding`, `Vary: Accept-Encoding` and an `ETag` of its own; a request for a range gets the file itself.

Nothing is bundled at start and the `static` folders aren't served: the build put the scripts and every static folder in `dist/public`. The folder is never indexed: every request asks the disk, so a build of 70,000 files starts as fast as one of 70.

Inside an executable windmill built (`target: 'binary'`), `built` reads the build the executable holds, wherever it runs; `'./dist'` on disk is read only when it holds none. Its files' `Last-Modified` is the executable's own date.

`ctx.asset(path)` is the URL to write for a script, stylesheet or file the page names:

```tsx
<script type="module" src={ctx.asset('/app.js')}></script>
// '/app.js' in development, '/_built/client-5f3a9c.js' with built: the entry file's name and a hash of its bytes
```

With `built`, a path the build doesn't know throws, saying so: a missing file shows up as an error on the first page that names it, not as a 404 in a visitor's browser.

`ctx.preloads(path)` is the chunks a script imports at once, at any depth, for the page to ask for them with the script: `[]` in development, where the script is one file, and the build's URLs with `built`:

```tsx
{
  ctx.preloads('/app.js').map((url) => <link rel="modulepreload" href={url} />)
}
```

`ctx.images` is what windmill's `image()` reads a picture's file through: `ctx.images.fileOf('/photos/hero.jpg')` is the file a static folder holds for that path, or with `built` the build's copy, else `null`, checked on disk and never outside the folder. Pass the context to `image()` and leave the rest to it.

### Behind a proxy

A proxy (Caddy, nginx, a platform's balancer) takes the browser's request on `https://museo.mx` and passes it on to `http://127.0.0.1:3000`. `behind` tells keep where the public URL comes from:

```ts
behind: { origin: 'https://museo.mx' }                                    // one public site
behind: { protocolHeader: 'x-forwarded-proto', hostHeader: 'x-forwarded-host' } // several hosts
```

`ctx.url` is then the public URL, and so is `ctx.request.url`: links, redirects, the csrf check and its cookie (`__Host-` over https) and HSTS all see what the browser sees. Without `behind`, keep never believes an `X-Forwarded-*` header: a browser can send them too. Name only headers your proxy writes itself.

`ctx.clientAddress` is the address of the connection, which behind a proxy is the proxy's. `clientAddress: { header: 'x-forwarded-for', depth: 1 }` reads it from the proxy's header instead, counting from the right: each proxy appends the address it got the request from, so with one proxy the last entry is the client's, and anything before it is what the client claimed. A request with fewer entries than `depth` has no `ctx.clientAddress`.

### Health

`health: '/health'` answers that path before anything else (GET and HEAD), with `Cache-Control: no-store`: `200 ok` while listening, `503` from the moment `stop()` begins, so a balancer sends nothing new while the running requests finish. `{ at: '/health', check: () => database.isOpen() }` answers `503` too while `check` returns false or throws (the error is logged).

### Compression

Answers are compressed as they stream — a route's, a hook's, the 404, a static file — when the browser takes it (`Accept-Encoding`): brotli at a fast quality, else gzip, with `Content-Encoding` and `Vary: Accept-Encoding`. Only text is (HTML, CSS, JavaScript, JSON, SVG, XML), of 1 KB or more or of a length not known yet, not already encoded, and never a range (206), a stream of events (`text/event-stream`), a 204, a 304 or a HEAD. A strong `ETag` goes out weak (`W/"…"`): the bytes differ, the content doesn't. The build's text files come with compressed copies already, at brotli's best quality, so they are never compressed twice.

TLS still belongs to the proxy in front.

## Why it works this way

- **Web standards, nothing else.** A handler takes a context and returns a standard `Response`; there are no `c.html()` helpers to learn. Bun sits behind a thin layer (the only one today), and a test is one `server.fetch(request)` with no network.
- **Safe by default, each part a knob.** `csrf`, `securityHeaders` and `idempotency` are on unless you turn them off, as Rails and Django protect forms by default: left to each app, each app has to remember it. Each one does one job: csrf judges requests, securityHeaders dresses responses, idempotency answers retries. They were not merged into one, because judging a request and dressing a response are different jobs.
- **One question for "is this request from here?".** The browser's own `Sec-Fetch-Site` and `Origin` answer it first, and a token only when they can't. One verdict and one 403, instead of a token on every form plus a separate origin check. A request nobody can vouch for (curl, tests) passes unless you ask for `strict`, the way Go 1.25 decides it.
- **No Content Security Policy by default.** A strict default policy breaks inline styles and bridge's prefetch rules on the first page. It is one explicit option, with a nonce minted per request; pages built ahead of time carry hashes instead, in a `<meta>`, as SvelteKit's and Astro's do.
- **Routes win over files, and you're told.** A file hidden by a route is reported when the server starts, instead of being served sometimes. Static files are the same `files()` handler you can mount yourself.
- **Compression in keep, TLS in the proxy.** A static host or a proxy that doesn't compress (or only gzips) still gets brotli from the build's copies, and live pages are compressed as they stream; Caddy or nginx terminate TLS, which they already do well.
- **The proxy is believed only when you say so.** `X-Forwarded-*` headers are ignored without `behind`, as SvelteKit does: a browser can write them too.
