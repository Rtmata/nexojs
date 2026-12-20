# Nexo

A no-magic, server-first full-stack framework for [Bun](https://bun.sh), with zero runtime dependencies. It covers a
site from the request to the pixel: the server, routing, pages, state, behaviour, styles, motion, 2D graphics, sound,
and the build that ships it.

> **Status:** used in our own projects (a video game museum of 12,000 pages, ports of two PixiJS games), installed by
> linking its source with Bun. Not on npm yet, no starter command, and the API still changes.

## Principles

- **No magic.** Every behaviour can be traced by hand to the line that causes it: no hidden proxies, no code rewriting,
  no files found by convention. A project's entry files say what runs.
- **Zero runtime dependencies.** Routing, rendering, reactivity, styles, motion and graphics are built on web standards
  (`Request`, `Response`, `URL`, the DOM, WebGL2, Web Audio). Bun runs and bundles it, behind one adapter file.
- **Server-first.** Pages are HTML rendered on the server, or ahead of time by the build; JavaScript in the browser
  improves them, and without it links are links and forms are forms.
- **Low floor, high ceiling, wide walls.** A page takes a few lines; every piece goes as far as you need; one framework
  serves a blog, a store, a museum and a game.
- **Independent modules.** Each module is imported on its own (`@nexoamigos/nexo/keep`), and each piece of a module
  too (`@nexoamigos/nexo/omino/render`): an app loads only what it uses. Modules never import each other's code.
- **Written to be read.** The source is part of the documentation. Every module has a README next to its code; those
  are the reference this page points to.

## What it covers

Every module, what it is, and where its reference lives (paths under `packages/nexo/src/`).

**Serving, routing and shipping**

| Module     | Import                      | What it is                                                                                                                                                                       | Reference                                            |
| ---------- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `keep`     | `@nexoamigos/nexo/keep`     | The server: answers requests with a router, serves static files, safe by default (CSRF, security headers, CSP, idempotency), compression, behind a proxy, health                 | [server/keep](packages/nexo/src/server/keep)         |
| `boat`     | `@nexoamigos/nexo/boat`     | The router: routes with params, languages, links to named routes, redirects, which pages are prerendered                                                                         | [shared/boat](packages/nexo/src/shared/boat)         |
| `windmill` | `@nexoamigos/nexo/windmill` | The build and what production needs: prerendered pages, hashed assets, a server, one binary or a static site with its host's config; images, environment, offline, a Vite plugin | [server/windmill](packages/nexo/src/server/windmill) |
| `witness`  | `@nexoamigos/nexo/witness`  | Development: the browser reloads when the server restarts                                                                                                                        | [server/witness](packages/nexo/src/server/witness)   |

**Pages and behaviour**

| Module      | Import                       | What it is                                                                                                                                                               | Reference                                              |
| ----------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------ |
| `omino`     | `@nexoamigos/nexo/omino`     | JSX components (classes), rendered to HTML on the server and built into the DOM in the browser                                                                           | [shared/omino](packages/nexo/src/shared/omino)         |
| `bridge`    | `@nexoamigos/nexo/bridge`    | Navigation in the browser segment by segment: the page stays, only what changed is swapped                                                                               | [client/bridge](packages/nexo/src/client/bridge)       |
| `connector` | `@nexoamigos/nexo/connector` | State that knows who read it: signals, computed values, effects, async resources                                                                                         | [shared/connector](packages/nexo/src/shared/connector) |
| `panel`     | `@nexoamigos/nexo/panel`     | Behaviour attached to server HTML with `data-panel`, and a library of accessible patterns: dialog, menu, listbox, combobox, accordion, carousel, slider, splitter, grid… | [client/panel](packages/nexo/src/client/panel)         |
| `terminal`  | `@nexoamigos/nexo/terminal`  | Typed commands between a client and a server, or a Tauri app's Rust side                                                                                                 | [shared/terminal](packages/nexo/src/shared/terminal)   |

**Words, numbers and styles**

| Module   | Import                    | What it is                                                                                         | Reference                                        |
| -------- | ------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `voices` | `@nexoamigos/nexo/voices` | The interface's words in every language, checked so every language says everything                 | [shared/voices](packages/nexo/src/shared/voices) |
| `quarry` | `@nexoamigos/nexo/quarry` | Formatting: numbers, plurals, lists, partial dates, sizes, durations, names                        | [shared/quarry](packages/nexo/src/shared/quarry) |
| `glyph`  | `@nexoamigos/nexo/glyph`  | Styles: tokens, themes and accents, recipes and fonts, written in TypeScript, emitted as plain CSS | [shared/glyph](packages/nexo/src/shared/glyph)   |

**Motion, graphics and sound**

| Module    | Import                     | What it is                                                                                    | Reference                                          |
| --------- | -------------------------- | --------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `theater` | `@nexoamigos/nexo/theater` | Motion: one `animate` for elements and values, springs, sequences, scroll, layout moves, drag | [client/theater](packages/nexo/src/client/theater) |
| `line`    | `@nexoamigos/nexo/line`    | What every graphics module shares: nodes, parents, the frame loop, loading, pointer events    | [client/line](packages/nexo/src/client/line)       |
| `cable`   | `@nexoamigos/nexo/cable`   | The GPU through WebGL2: textures, shaders, batches, framebuffers, blends and masks            | [client/cable](packages/nexo/src/client/cable)     |
| `island`  | `@nexoamigos/nexo/island`  | 2D scenes: sprites, sheets, tiling, vector shapes, meshes, text, particles, masks, filters    | [client/island](packages/nexo/src/client/island)   |
| `glass`   | `@nexoamigos/nexo/glass`   | Filters for graphics: blur, colour matrices, displacement, a CRT screen and some forty more   | [client/glass](packages/nexo/src/client/glass)     |
| `jungle`  | `@nexoamigos/nexo/jungle`  | Sound on Web Audio: loading, voices, buses, fades, tones, noise, scheduling on the beat       | [client/jungle](packages/nexo/src/client/jungle)   |

Most modules have pieces: `@nexoamigos/nexo/<module>/<piece>` imports one function or component (its file name under
the module's `pieces/` folder). A module's index exports everything at once.

## Getting started

### 1. Bun and Nexo

You need Bun 1.4.5 (pinned per project with [mise](https://mise.jdx.dev), or installed by hand). Nexo is not on npm yet:
clone it and register its package for linking, once per machine.

```sh
git clone git@github.com:Rtmata/nexojs.git ~/projects/nexoamigos/nexojs
cd ~/projects/nexoamigos/nexojs && bun install && bun run build
cd packages/nexo && bun link
```

A project then depends on it with `link:`, a live link to that folder: Bun runs Nexo's `.ts` as written, and Nexo's own
bundles for the browser read it too (the `nexo-source` condition), so a change in Nexo shows in every project at once.
TypeScript reads the `.d.ts` in the package's `dist/`, which `bun run build` writes (`--watch` keeps them current while
you change Nexo); a project's `tsconfig.json` with `"customConditions": ["nexo-source"]` reads the `.ts` instead. So
does an app built with Vite, which reads the `.js` in `dist/`: see windmill's README, Vite.

### 2. The base files

```
my-site/
├── package.json
├── mise.toml
├── tsconfig.json
├── .gitignore
├── public/
│   └── style.css
└── src/
    ├── app.tsx      ← the server: routes and pages, shared by every entry below
    ├── client.ts    ← the browser script
    ├── dev.ts       ← bun run dev
    ├── main.ts      ← production (bun run start runs its built copy)
    └── build.ts     ← bun run build
```

`package.json`:

```json
{
  "name": "my-site",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "bun --watch src/dev.ts",
    "build": "bun src/build.ts",
    "start": "bun dist/server/index.js",
    "check": "tsc --noEmit"
  },
  "dependencies": {
    "@nexoamigos/nexo": "link:@nexoamigos/nexo"
  },
  "devDependencies": {
    "@types/bun": "^1.4.2",
    "typescript": "^7.0.2"
  }
}
```

`mise.toml`:

```toml
[tools]
bun = "1.4.5"
```

`tsconfig.json` (`jsxImportSource` is what makes JSX mean omino):

```json
{
  "compilerOptions": {
    "target": "ESNext",
    "module": "Preserve",
    "moduleResolution": "bundler",
    "moduleDetection": "force",
    "lib": ["ESNext", "DOM", "DOM.Iterable"],
    "types": ["bun"],
    "strict": true,
    "noEmit": true,
    "verbatimModuleSyntax": true,
    "allowImportingTsExtensions": true,
    "skipLibCheck": true,
    "jsx": "react-jsx",
    "jsxImportSource": "@nexoamigos/nexo/omino"
  },
  "include": ["src"]
}
```

`.gitignore`:

```
node_modules/
dist/
.env
.env.*
!.env.example
```

Then `bun install`.

### 3. The app

`src/app.tsx`: two routes, a layout component, and the server. Components are classes (`extends Component`); a page
returns `render(<…/>)`, which is a `Response`.

```tsx
import { boat, route } from '@nexoamigos/nexo/boat'
import { keep } from '@nexoamigos/nexo/keep'
import { Component, render } from '@nexoamigos/nexo/omino'

export const home = route('home', '/')
export const lesson = route('lesson', '/lessons/:slug')

const lessons = [
  { slug: 'pokemon', title: 'OOP with Pokémon' },
  { slug: 'crc', title: 'CRC cards' },
]

/** The layout every page shares. `asset` gives a file's URL: the path itself in development, its hashed copy once built. */
class Page extends Component<{
  asset: (path: string) => string
  title: string
}> {
  template() {
    return (
      <html lang="en">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>{this.props.title}</title>
          <link rel="stylesheet" href={this.props.asset('/style.css')} />
          <script type="module" src={this.props.asset('/app.js')}></script>
        </head>
        <body>{this.props.children}</body>
      </html>
    )
  }
}

const router = boat()
  // a page without data, written once at build time
  .get(home, {
    page: (ctx) =>
      render(
        <Page asset={ctx.asset} title="Resources">
          <h1>Resources</h1>
          <ul>
            {lessons.map((l) => (
              <li>
                <a href={lesson.href({ slug: l.slug })}>{l.title}</a>
              </li>
            ))}
          </ul>
        </Page>,
      ),
    prerender: true,
  })
  // a page with data: load finds it, page shows it; written once per slug
  .get(lesson, {
    load: ({ params }) => lessons.find((l) => l.slug === params.slug),
    page: (found, ctx) =>
      render(
        <Page asset={ctx.asset} title={found!.title}>
          <h1>{found!.title}</h1>
          <a href="/">Back</a>
        </Page>,
      ),
    prerender: { params: () => lessons.map((l) => ({ slug: l.slug })) },
  })

export const server = keep({
  router,
  static: './public',
  scripts: { entry: './src/client.ts', at: '/app.js' },
})
```

`src/client.ts`, the browser script: here only bridge's navigation; panels, state and motion are started here too.

```ts
import { start } from '@nexoamigos/nexo/bridge/client'

start({ signal: new AbortController().signal })
```

`src/dev.ts`:

```ts
import { witness } from '@nexoamigos/nexo/witness'
import { server } from './app'

server.use(witness())
server.listen(3000)
```

`src/main.ts`, production: it serves what the build wrote, and stops cleanly when the system asks it to.

```ts
import { whenAskedToStop } from '@nexoamigos/nexo/windmill'
import { server } from './app'

server.listen(3000, { built: './dist', signal: whenAskedToStop() })
```

`src/build.ts`:

```ts
import { build } from '@nexoamigos/nexo/windmill'
import { server } from './app'

await build({
  server,
  entry: './src/main.ts',
  out: 'dist',
  assets: ['/style.css'],
})
```

`public/style.css`: any CSS.

### 4. Run it

```sh
bun run dev     # http://localhost:3000, reloads on every change
bun run build   # writes dist/
bun run start   # serves dist/ the way production will
```

`start` runs the server the build bundled, `dist/server/index.js`. A build for a static host (`target: 'static'`, see windmill's Targets) writes no server: look at it with `bun src/main.ts`, which serves `dist/` through `built` just the same, and publish `dist/public/`.

The build prints what it did (`built 3 pages … 14 files written`) and writes:

```
dist/
├── public/            ← served as it is: deploy it to a static host, or let keep serve it
│   ├── index.html, lessons/pokemon.html, lessons/crc.html
│   ├── _built/        ← hashed scripts and styles, cached for a year, with .br and .gz copies
│   └── style.css      ← the public folder, as it was
└── server/
    ├── index.js       ← the server, bundled (bun run start)
    └── manifest.json  ← what keep reads to serve the build
```

A broken internal link, or a prerendered page that answers an error, fails the build and lists everything wrong.

## Where to go next

| You want to…                                                                 | Read                                                                                                                          |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Routes, params, redirects, several languages                                 | [boat](packages/nexo/src/shared/boat)                                                                                         |
| Components, slots, lists, scoped styles                                      | [omino](packages/nexo/src/shared/omino)                                                                                       |
| Static files, scripts, forms (CSRF), security headers and a CSP              | [keep](packages/nexo/src/server/keep)                                                                                         |
| Deploy: a server, one binary, or a static host (Cloudflare, Netlify, Vercel) | [windmill: Targets, Static hosts](packages/nexo/src/server/windmill)                                                          |
| Behind Caddy or nginx; compression; health checks                            | [keep: In production](packages/nexo/src/server/keep)                                                                          |
| Secrets and settings from the environment                                    | [windmill: Environment variables](packages/nexo/src/server/windmill)                                                          |
| Responsive images                                                            | [windmill: Images](packages/nexo/src/server/windmill), [omino: Pictures](packages/nexo/src/shared/omino)                      |
| Working offline                                                              | [windmill: Offline](packages/nexo/src/server/windmill)                                                                        |
| Soft navigation between pages                                                | [bridge](packages/nexo/src/client/bridge)                                                                                     |
| Interactive widgets on server HTML                                           | [panel](packages/nexo/src/client/panel)                                                                                       |
| State in the browser                                                         | [connector](packages/nexo/src/shared/connector)                                                                               |
| A design system: tokens, themes, accents, dark mode, fonts                   | [glyph](packages/nexo/src/shared/glyph)                                                                                       |
| Translations and formatting                                                  | [voices](packages/nexo/src/shared/voices), [quarry](packages/nexo/src/shared/quarry)                                          |
| Animation                                                                    | [theater](packages/nexo/src/client/theater)                                                                                   |
| A canvas game or 2D scene, filters, sound                                    | [island](packages/nexo/src/client/island), [glass](packages/nexo/src/client/glass), [jungle](packages/nexo/src/client/jungle) |
| Nexo's browser modules in a Vite app (Tauri)                                 | [windmill: Vite](packages/nexo/src/server/windmill)                                                                           |

## Good to know

- **Components are classes.** `class Card extends Component<Props> { template() { … } }`; there are no function
  components.
- **Nothing is found by convention.** Pages are the routes you register; the browser script is the `scripts` entry you
  name; the build runs because `src/build.ts` calls it.
- **Write file URLs through `ctx.asset`** in the layout: in development it gives the path back; once built, the hashed
  copy that is cached for a year.
- **`witness` is for development only**: `dev.ts` uses it, `main.ts` doesn't.
- **A prerendered page is HTML written at build time.** What changes per visit (a search, a form's answer) is a route
  without `prerender`, answered live by the server; a static host can't serve those.
- **Errors say how to fix them.** Each one starts with its module's name (`windmill: …`, `boat: …`) and the fix.

## Status and roadmap

Done: the server, routing and pages; data, languages and formatting; navigation in the browser; state, behaviour and
motion; styles; 2D graphics, filters and sound; the build, prerendering and deployment.

Next: deploying real projects to real hosts, publishing to npm with a starter (`create-nexo`), a documentation site,
and a review of the whole codebase before the first release. 3D, AR and VR are planned on the same `line` and `cable`.

## Contributing and license

How the code is written: [CONTRIBUTING.md](CONTRIBUTING.md). License: [MIT](LICENSE).
