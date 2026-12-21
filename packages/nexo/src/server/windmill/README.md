# windmill

What turns an app's source into what ships, and what it needs to run there. The windmill of The Witness's town turns raw material into what is carried away.

## Building

```ts
// src/build.ts — "build": "bun src/build.ts"
import { build } from '@nexoamigos/nexo/windmill'
import { server } from './server' // the same keep() main.ts and dev.ts use

await build({
  server,
  entry: './src/main.ts',
  assets: ['/style.css', '/fonts/body.woff2'],
  origin: 'https://museo.mx',
})
```

```ts
// src/main.ts — what production runs: bun dist/server/index.js (or the binary)
await server.listen(3000, { built: './dist', signal: whenAskedToStop() })
```

The build reads how the server is set up (`server.setup`: the router, the static folders, the scripts, the public env) and writes `dist/`:

```text
dist/
├── public/                    served as it is: by keep, or by a static host
│   ├── index.html             the page at /
│   ├── en.html, en/arcade.html   /en and /en/arcade: <path>.html, the URLs without a slash
│   ├── 404.html, en/404.html  the not-found page, in no language and in each
│   ├── _built/                every file named by a hash of its bytes, kept a year by one rule
│   │   ├── client-5f3a9c.js   each script, minified, named by its entry and a hash; .map beside it
│   │   ├── chunk-7d8e9f.js    code scripts share, or that import() loads
│   │   ├── style-1b2c3d4e.css each stylesheet in assets, minified, its url()s hashed
│   │   ├── fonts/body-9aee6ac8.woff2   a hashed copy of each other file in assets
│   │   └── images/…           each picture image() made, at each width, as WebP
│   ├── media/…                every static folder, at its own paths
│   ├── sw.js                  the app's service worker, with serviceWorker (see "Offline")
│   └── *.br, *.gz             compressed copies of the text files
└── server/
    ├── index.js               the production entry, bundled for Bun (target 'binary': the executable; 'static': none)
    └── manifest.json          what keep reads: the hashed URLs, each script's chunks, the cache rules, the pages
```

| Option          | What it does                                                                                                                                                                                                                                                                         |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `server`        | Required. The app's keep server; anything with keep's `setup` and `fetch` works (see `BuildServer`).                                                                                                                                                                                 |
| `entry`         | Required with `'server'` and `'binary'`, which run it (without it they stop before building): the production entry, bundled for Bun (every import inside it) as `server/index.js`, or compiled into the executable. `'static'` runs nothing, so it takes none.                       |
| `out`           | The folder to write, `'dist'` by default. A folder that holds files but no build is refused: the build removes what it didn't make.                                                                                                                                                  |
| `assets`        | The files pages name through `ctx.asset` besides the scripts, as URL paths of files in a static folder. A stylesheet is bundled and minified, and the files its `url()`s name get hashed names; any other file gets a hashed copy.                                                   |
| `origin`        | The site's origin, `'http://localhost'` by default. Pages are rendered at it (`ctx.url`), and with the language in the host each language's pages go to its host.                                                                                                                    |
| `target`        | What the build makes to run on: `'server'` (the default), `'binary'` or `'static'`; see "Targets".                                                                                                                                                                                   |
| `host`          | With `target: 'static'`: `'cloudflare'`, `'netlify'` or `'vercel'`, whose own headers and redirects files are written into `public/`; see "Static hosts".                                                                                                                            |
| `serviceWorker` | The app's service worker (`'./src/service-worker.ts'`), bundled at `/sw.js` with the list of what the build made; see "Offline".                                                                                                                                                     |
| `client`        | How the scripts are bundled: `{ minify, splitting, sourcemap }`. By default minified, split (code several scripts share, or that `import()` loads, in files of their own), and `sourcemap: 'external'` (a `.map` the script doesn't name; `'linked'` names it, `'none'` makes none). |

What it does, in order:

- **Every file the build names by a hash** of its bytes goes under `/_built/`: the scripts and their chunks, the stylesheets and the files their `url()`s name, the copies of `assets`, the image variants. A hashed file changes name when its bytes change, so one rule keeps everything under `/_built/` a year, in keep and in a static host's files alike. That path is the build's: a static folder mounted there, or with files there, stops the build.
- **The scripts** keep would bundle, the ones its hooks bring included (bridge's `/_nexo/bridge.js`), are bundled together, for the browser, each named by its entry file and a hash right under `/_built/` (no folder of the disk reaches a URL), with the public env's values as keep writes them in development. Two scripts at one path stop the build, as they stop keep's start. The chunks a script imports at once, at any depth, go into the manifest, and the page asks for them with `ctx.preloads`, so the browser fetches them with the script instead of after it:

  ```tsx
  ;<script type="module" src={ctx.asset('/app.js')}></script>
  {
    ctx
      .preloads('/app.js')
      .map((url) => <link rel="modulepreload" href={url} />)
  }
  ```

  In development `ctx.preloads` gives none: the script is one file there. `import()` adds `<link rel="modulepreload">` for what it loads next, with the nonce of a `<meta property="csp-nonce" nonce={ctx.nonce}>` in the page when there is one.

- **The stylesheets** in `assets` are bundled by Bun's CSS bundler: their `@import`s inlined, minified, and the files their `url()`s name copied under hashed names (Bun writes a small one into the stylesheet itself). A `url(/logo.svg)` stays as written: it is the site's path. Other files in `assets` get a copy named with a hash of their bytes (`/_built/fonts/body-9aee6ac8.woff2`), and the original stays too.
- **Every static folder** goes into `public` at its own paths, its files linked, not copied (a copy with the same date across disks), and its `cache` rule goes into the manifest, so keep serves it as it did. Hidden files aren't served, as in keep. A folder at `/` shares that path with the pages, so a `cache` rule on it would cover them too: the build stops, saying to mount it under a path or leave its cache unset.
- **Every page boat lists** (`prerender` on a route) is rendered by calling the server, with `ctx.asset` and `ctx.preloads` giving the build's URLs and `image()` making its variants (see "Images"), and written as `<path>.html`; an answer that isn't HTML (`/sitemap.xml`) is written at its path. Two pages that would be written as the same file (`/report` as `report.html`, and a route at `/report.html`) stop the build. A page must answer 200. The not-found page is the router's not-found handler, asked directly (`fetch(request, { notFound: true })`) at `/404` and in each language (`/en/404`), whatever route those paths match: `404.html` and `en/404.html`, which a static host serves for its missing pages.
- **Each page is made the same for every visitor.** keep mints a nonce per answer, so the build takes every `nonce` attribute off, and writes the page's Content Security Policy into a `<meta http-equiv="Content-Security-Policy">` at the top of its `<head>`, each nonce replaced by the `'sha256-…'` hashes of the page's own inline scripts and styles that carry the answer's nonce. One without it (a `<script>` that came in with text from the database) was blocked live, so it gets no hash and stays blocked. Each `<script src>` that names a built script gets an `integrity="sha256-…"` from its bytes, and that hash goes into the policy too (one that already has an `integrity` keeps it, and the policy names it by that one): under `'strict-dynamic'`, which ignores `'self'`, a built page's scripts run by it, and the browser checks the file is the one built. This reaches every target, a static host included. What a `<meta>` can't carry (`frame-ancestors`, `report-to`, `report-uri`, `sandbox`) stays out of it: keep sends only that in the header of a built page, and a static host's files carry it. A report-only policy (`reportOnly`) can't go in a `<meta>` at all: the build keeps each page's hashes in the manifest, and keep sends the policy with them as that page's `Content-Security-Policy-Report-Only` header (each policy names by hash only the inline scripts and styles that carry its own nonce, so a script the report-only policy allows never runs under the enforced one); a static host would need a header rule per page, past what hosts read, so with `host` the build stops. Stylesheets and other files from the site need a source like `'self'` in the policy: their nonce goes too. A browser reports violations of the `<meta>` policy to no `report-uri`. The chunks a built script imports (`import … from` or `import()`) carry no `integrity` attribute of their own, and under `'strict-dynamic'` Chromium and Firefox run a module only with an integrity the policy names: so when the policy names scripts by hash, the build writes an import map right after the `<meta>`, before any module, giving each chunk's `integrity` (`<script type="importmap">{"integrity":{"/_built/chunk-….js":"sha256-…"}}</script>`), and names each chunk and the map itself by hash in the policy. A report-only policy that names scripts by hash gets the same map, and the chunks' and the map's hashes go with the page's others into its header, so the report shows what enforcing the policy would do. A browser that doesn't read the map's `integrity` loads the chunks without it. When the page writes an import map of its own, the build merges it into that one, since browsers read one map (more than one is new and uneven): the app's `imports` and `scopes` stay as written, each chunk's `integrity` is added where the app gives none (one it gave stays), the app's map leaves its place, and the merged map is the one named by hash. A file the app's own map gives an `integrity` for is the app's to name by hash in its policy. The merged map writes `<` as `\u003c`, so a `</script>` in a URL can't end its element. A page's import map that isn't a JSON object (its `integrity`, if any, an object of texts) stops the build, naming the page; only the first map is merged, a second one stays where it was. A script the page's script adds itself (`document.createElement('script')`) runs in all three engines without any of this.
- **No page carries the csrf token.** The build asks for each page with a token of its own in the csrf cookie; a page that writes it (a form with `ctx.csrf.token`) would hand every visitor the same one, and stops the build: render that route live, or rely on the Origin check, which keep's csrf makes first. keep sends no csrf cookie with a built page either, so a CDN can keep it.
- **Every internal link** of every page must answer: `href` of `a`, `area` and `link`, `src` of `script`, `img`, `source`, `iframe`, `embed`, `audio`, `video` and `track`, each URL of a `srcset`, `poster`, and a form's `action`. A link answers when it is a page or a file of the build; otherwise the server is asked (`HEAD`), and a 404, a 410 or an error is a broken link; with `target: 'static'` there is no server to ask, so it is broken. A link to a script's development path (`/app.js`, `/_nexo/bridge.js`) is one too: in production only `ctx.asset('/app.js')` exists. Links to other sites are left alone. It is a small scan of the tags, not a browser: a `<base>`, a link a script builds and a `url()` in a `style` aren't seen.
- **Anything wrong stops the build, and nothing is written**: every page that didn't answer as it should, every broken link, every page with the csrf token and every page import map the build can't read, listed at once.
- **Only what changed is written.** A file whose bytes are the same, or a link to the same file, is left alone with its date, so browsers and CDNs keep their copies (a 304); files no page or folder produces any more are removed, and a file of the last build where a folder now goes (or the other way round) leaves first; two outputs of the same build in each other's way (a page written as `feed` and a static `feed/logo.png`) stop the build, naming both. The build prints what it did: `windmill: built 12 pages into dist: 3 files written, 840 unchanged, 1 removed; 1676 compressed copies reused (verified)`, and returns those numbers.
- **Text files of 1 KB or more**, as keep compresses them live, get a brotli copy (quality 11, the smallest) and a gzip one next to them: keep sends the one the browser takes, and so can Caddy (`file_server precompressed`). The copies the last build left are kept when both decompress to the file's very bytes, and made again when not: a build cut short may have written a page and not its copies. They are compressed as many at a time as the machine has processors, so a site of 12,000 pages builds in under 1 GB of memory.
- **The manifest** is written last: `server/manifest.json` with the build's `version` (a hash of all of it), `assets` (each path `ctx.asset` takes → its URL), `preloads` (each script's path → its chunks), `cache` (each static folder's rule, by its path), `pages`, `hosts` and `serviceWorker` (`'/sw.js'`, or `null` without one).

**The language in the host.** With `langFrom: 'subdomain'` the pages are at each language's host (boat places them), so `public/` holds one folder per host (`public/en.museo.mx/arcade.html`, `public/es.museo.mx/arcade.html`), each with every file the pages need; keep picks the folder by the request's host, and a static host publishes one site per folder. Give the build the site's `origin` then.

## Targets

One build, three ways to run it, chosen with `target`:

- **`'server'`** (the default): `server/index.js` is the entry bundled for Bun, every import inside it. Production runs `bun dist/server/index.js`; its `listen(port, { built: './dist' })` reads the build next to it.
- **`'binary'`**: one executable, `server/<name>`, named as the nearest `package.json` above the entry says, without its scope (`@museo/site` → `site`; `server` when there is none). Inside it are Bun, the entry with everything it imports, and the build: `public/` and the manifest. Copy that one file to a machine and run it: its `listen(port, { built: './dist' })` serves the build inside it, wherever it runs. It loads no `.env` and no `bunfig.toml` from the folder it runs in (give it its variables from systemd's `EnvironmentFile` or Docker's `--env-file`), and nothing that changes, a database, goes inside: its path comes from a variable. `public/` is written too, for a CDN in front. Bun compiles for the machine that builds.
- **`'static'`**: no server. `public/` is the whole site, for a static host or any file server. A link only the server would answer (a search, an API) is a broken link, and the build stops, as for any other; a link to a redirect the router declares is one too, unless `host` writes it into the host's own rules. Each page carries its policy in its `<meta>`, as on every target. The manifest is still written, so keep can serve the build to look at it before publishing (`listen(port, { built: './dist' })`).

## Static hosts

`target: 'static'` with `host` writes that host's own files into `public/`, from what the build knows: the headers keep would send (its security headers, and of the policy what a page's `<meta>` can't carry, as the pages answered with them; a year, `immutable`, for everything under `/_built/`, in one rule; each static folder's cache rule; `no-cache` for the service worker, `/sw.js`), the redirects the router declares (`router.redirect`), and each language's not-found page. keep never serves these files from a build: they are the host's, not the site's.

- **`'cloudflare'`**: `_headers` and `_redirects`. Cloudflare joins a header two rules set with a comma, so each rule drops `Cache-Control` (`! cache-control`) before setting its own. Each redirect is written with its code (Cloudflare's own is 302). Cloudflare serves the nearest `404.html` up the path by itself, so each language gets its own with no rule. It reads 100 header rules, and 2,000 redirects plus 100 with a param or `*`: past either the build stops, saying so.
- **`'netlify'`**: `_headers` and `_redirects`, each redirect with its code, then a rule per language for its not-found page (`/es/* /es/404.html 404`): Netlify serves only the root's `404.html` by itself, and a rule never hides a file that exists.
- **`'vercel'`**: `vercel.json` with `headers`, `redirects` and `cleanUrls: true`, so `/en/arcade` is served from `en/arcade.html`. Publish `public/` as the project (`vercel deploy dist/public`): Vercel reads `vercel.json` at the project's root. Vercel serves the root's `404.html` for every language. It reads 2,048 redirects: past that the build stops, saying so.

A redirect a function works out (`router.redirect('/old/:id', (ctx) => …)`) can't be written for a static host: with `host` the build stops, saying so. Pages at several hosts (the language in the host) are a site each: write each one's files by hand.

`/en` is served from `en.html` next to the folder `en/` by GitHub Pages, Cloudflare, nginx (`try_files $uri $uri.html`), Caddy (`try_files {path}.html`) and, with `cleanUrls: true`, Vercel. Other hosts, from `dist/public`:

- **GitHub Pages** takes no headers and no redirects: every file is sent with `Cache-Control: max-age=600`, hashed ones included, and only the root's `404.html` is used. `/en` is served from `en.html`.
- **GitLab Pages** can't serve Nexo's URLs: it answers `/en` with a redirect to `/en/`, where no page is.
- **Render** (a static site): headers and redirects go in its dashboard or `render.yaml`; copy them from what `host: 'netlify'` writes.
- **Caddy**: `try_files {path} {path}.html` for the pages, `file_server { precompressed br gzip }` for the compressed copies, and a `header` per cache rule.
- **nginx**: `try_files $uri $uri.html =404;`, `gzip_static on;` (brotli copies need the brotli module), and an `add_header Cache-Control` per location.

## Offline

The app writes its own service worker and gives it to the build; windmill gives the list of what the build made and pieces for the common ways to answer from a cache.

```ts
// src/service-worker.ts
import {
  built,
  cleanOld,
  networkFirst,
  precache,
} from '@nexoamigos/nexo/windmill/service-worker'

precache([...built.immutable, ...built.pages])
networkFirst(built.pages, { offline: '/offline' })
cleanOld(built.version)
```

```ts
// src/build.ts
await build({
  server,
  entry: './src/main.ts',
  serviceWorker: './src/service-worker.ts',
})
```

```ts
// in the page's script
navigator.serviceWorker.register('/sw.js')
```

- **The build** bundles `serviceWorker` for the browser at `/sw.js`, after the pages are rendered: one classic script with every import inside it, minified and with its source map as the scripts are, and never hashed, because the page registers the worker by that one URL. keep sends it with `no-cache`, whatever a static folder's rule says, and so do the static hosts' files: a new worker reaches the browser at once. A static folder holding its own `/sw.js` stops the build, and so do pages at several hosts (the language in the host), whose pages one worker can't list.
- **`built`** is that list, written into the worker by the build: `version` (the build's, which covers every file but the worker itself), `immutable` (the hashed URLs: scripts, stylesheets, hashed files, image variants; their source maps left out) and `pages` (the prerendered pages' paths). In a worker bundled any other way it is empty, of version `'dev'`.
- **`precache(urls)`** stores the URLs when the worker installs, in a cache named `windmill-<built.version>` (the worker installs only once all are stored), and answers requests for them from that cache first. It leaves navigations to `networkFirst`, so a stored page is never shown while a newer one can be fetched.
- **`networkFirst(urls, { offline })`** answers navigations to those pages from the network; without a network, with the page's stored copy, else with the `offline` page, which must be stored too (it is when it is a prerendered page in `precache`). A query string is ignored when matching the page (`/search?q=pac` offline shows the offline page).
- **`cleanOld(version)`** deletes the caches older builds' pieces filled (`windmill-…`, but this `version`'s) when the worker activates, leaving the app's own caches as they are, then takes control of the pages already open, so they use the new worker without a reload.

Each piece adds its own listeners and keeps nothing but the cache's name, so a worker uses the ones it wants, next to its own listeners: a worker that wants to replace an older one at once adds `self.addEventListener('install', () => self.skipWaiting())`.

**Classic, not module.** The worker is registered without `type: 'module'`: the build bundles it into one script with no `import` left, which every browser with service workers loads, while module service workers came to Firefox only in version 147 (January 2026; Chrome 91, Safari 15).

**In development** keep serves no `/sw.js`: try the worker on the build, with `listen(port, { built: './dist' })` (browsers allow service workers on `http://localhost`). A worker registered while trying a build stays registered for that origin, the development server's too when it runs on the same port: unregister it in the browser's tools when it gets in the way.

## Files for pages without Nexo

A page Nexo doesn't render (a subroutine served by another app, a CMS template) can still use the styles and the scripts of the site: give them a route each that answers them, with `prerender`, and the build writes each at its own path, as it writes `/sitemap.xml`. The out cleaning keeps them as it keeps the pages: they are files the build made.

```ts
import { bundleForBrowser } from '@nexoamigos/nexo/keep'

router
  .get('/subroutine.css', {
    page: () =>
      new Response(
        [reset, tokens, base(tokens), card].map((s) => s.css).join('\n'),
        {
          headers: { 'content-type': 'text/css; charset=utf-8' },
        },
      ),
    prerender: true,
  })
  .get('/subroutine.js', {
    page: async () =>
      new Response(await bundleForBrowser('./src/subroutine.ts'), {
        headers: { 'content-type': 'text/javascript; charset=utf-8' },
      }),
    prerender: true,
  })
// dist/public/subroutine.css and dist/public/subroutine.js, linked from the other page as they are
```

- The sheets' `css` joined in the order of a `styles` list is all glyph needs: each starts with the layer order, so the order they come in changes nothing.
- `bundleForBrowser` gives the script bundled and not minified. Its URL has no hash, so a browser keeps it only as long as the host's rule for that path says.

## Images

```tsx
import { image } from '@nexoamigos/nexo/windmill'
import { Img, render } from '@nexoamigos/nexo/omino'

router.get('/', {
  load: (ctx) => image('/photos/hero.jpg', { widths: [480, 960, 1600], ctx }),
  page: (hero) =>
    render(<Img {...hero} sizes="100vw" alt="The museum's hall" />),
  prerender: true,
})
```

`image(path, { widths, ctx })` gives what omino's `<Img>` takes for a picture in a static folder (`'/photos/hero.jpg'` for `public/photos/hero.jpg`): `src`, `srcset`, `width`, `height` and `placeholder`. `ctx` is the page's context: through `ctx.images` keep says where the file is, and the build takes what is made.

- **While the build renders the page**, it makes a WebP at each width, of Bun's usual quality (80). A width wider than the picture gives the picture's own width, once: a picture is never made larger. Each is named by its picture, its width and a hash of its bytes (`/_built/images/hero-480-5f3a9c1d.webp`) and written into `public/_built/images/`, which browsers keep a year, and the page's `srcset` passes the link check. `src` is the widest, `width` and `height` its size, and `placeholder` a ThumbHash of the picture: a blur of about 32 pixels as a `data:` URL of 400–700 bytes, which `<Img>` shows behind the picture until it loads.
- **Without the build**, in development and on a page the production server renders, it gives the file as it is: its own URL, its size read from its header (a JPEG's EXIF rotation counted), no variants and no placeholder. The page works and keeps its place; only a prerendered page gets the variants, so mark the routes that show big pictures `prerender`.
- It reads JPEG, PNG, WebP, GIF (the first frame) and BMP. A path that no static folder holds throws, saying so, and so do widths that aren't whole numbers above 0.
- A picture several pages show with the same widths (the layout's logo) is made once per build, and written once.

Bun's image pipeline can also write a lossless WebP (`webp({ lossless: true })`, the same pixels back), which `image()` doesn't offer yet.

## Vite

An app built with Vite (a Tauri + SvelteKit app, say) uses Nexo already built, never its TypeScript: every subpath's `default` condition is its `.js` in the package's `dist/` (and `types` its `.d.ts`), which Vite reads by itself; only Bun's runtime (`bun`) and the bundles Nexo makes for the browser (`nexo-source`) take the `.ts`. Nexo installed from npm comes built. An app that links Nexo from its source keeps that folder current with `buildNexo()`:

```js
// vite.config.js
import { defineConfig } from 'vite'
import { sveltekit } from '@sveltejs/kit/vite'
import { buildNexo } from '@nexoamigos/nexo/windmill/vite'

export default defineConfig({
  plugins: [buildNexo(), sveltekit()],
})
```

- **When Vite starts**, in `vite dev` and `vite build`, it builds every module once and waits for it: one `bun build` of every `exports` path, with shared code in chunks of its own, so a class two modules use (omino's `OminoElement`) exists once. A build that fails stops Vite with `windmill: buildNexo: bun build failed`, Bun's errors above it.
- **In `vite dev`** it then watches Nexo's `src/` and `package.json` from Vite's own process (`fs.watch`, recursive): after a change, once a burst of them goes quiet, it builds every module once more, listing them again, so a new piece file or a change to `exports` is built too, and Vite picks up the new files. A change during a build makes one more after it. A build that can't even start (a `package.json` saved halfway) is said on stderr, starting `windmill:`, and the next change tries again. Watching stops when Vite closes, and no process is left behind if Vite is killed.
- **It builds the `.js` only.** The `.d.ts` come from the repo's `bun run build`; a `tsconfig.json` with `"customConditions": ["nexo-source"]` reads the `.ts` instead.
- **Vite loads the plugin itself from `dist/`**, so a fresh clone of Nexo needs one `bun run build` before the app's first `vite`.
- **It needs Bun**, also when Vite runs on Node (the `vite` command starts Node): it runs the `bun` on `PATH`, or under Bun that same Bun.
- The plugin is a plain object with Vite's hook names (`config`, `buildStart`, `closeBundle`): Nexo imports nothing from Vite and adds no dependency.

Nexo's repository builds the same folder by hand with `bun run build`, the `.d.ts` too (`--watch` to keep it current, the same way, until Ctrl+C).

## Environment variables

```ts
// src/env.ts
import { declareEnv } from '@nexoamigos/nexo/windmill/env'

export const env = declareEnv({
  MUSEUM_DB: { required: true },
  SITE_NAME: { public: true, default: 'Gaming Reservoir' },
})
```

- Every variable the app reads is declared here and read once, when this file runs. On the server the values come from `process.env`; a `required` one that is missing throws then, naming it (`windmill: MUSEUM_DB is missing; set it before starting`), instead of failing later where it is used. `default` stands in when a variable is unset; a value that can't be missing is typed `string`, any other `string | undefined`.
- Only variables marked `public` reach the page. Pass the result to keep, `keep({ router, env })`, and the client bundle carries their values; on the page, reading a private one throws (`windmill: MUSEUM_DB is server-only; mark it public to use it on the page`). Never mark a secret public: the page's source shows it.
- `env.public` is what the page's bundle carries: the public variables and their values.
- In development Bun loads `.env` by itself. A compiled binary does not: give it its variables from the service that runs it (systemd's `EnvironmentFile`, Docker's `--env-file`).
- Import it from `@nexoamigos/nexo/windmill/env`, which the page can import too; `@nexoamigos/nexo/windmill` is the server's.

## Stopping

```ts
// src/main.ts
import { whenAskedToStop } from '@nexoamigos/nexo/windmill'

server.listen(3000, { signal: whenAskedToStop() })
```

`whenAskedToStop()` gives a signal aborted when the process is asked to stop: SIGTERM, what systemd and Docker send, or SIGINT, Ctrl+C. keep then stops taking new requests and lets the running ones finish (`stop({ grace })`). Asked a second time while stopping, the process exits at once (143 for SIGTERM, 130 for SIGINT, as shells count them). Combine it with a signal of your own with `AbortSignal.any([whenAskedToStop(), mine])`.
