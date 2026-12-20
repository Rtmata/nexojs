# @nexoamigos/nexo

A no-magic, server-first full-stack framework for [Bun](https://bun.sh), with zero runtime dependencies. It covers a
site from the request to the pixel: the server, routing, pages, state, behaviour, styles, motion, 2D graphics, sound,
and the build that ships it. Every piece is built on web standards (`Request`, `Response`, `URL`, the DOM, WebGL2, Web
Audio) and can be read like a book.

> **Status:** 0.x. Used in our own projects (a video game museum of 12,000 pages, ports of two PixiJS games); the API
> may still change between minor versions. What changed in each one: the
> [changelog](https://github.com/Rtmata/nexojs/blob/v0.1.0/packages/nexo/CHANGELOG.md).

## Install

A new project, with a server-first site (`web`) or one built to plain files (`static`):

```sh
bun create nexo my-app
```

Or in a project you have:

```sh
bun add @nexoamigos/nexo
```

and in its `tsconfig.json`, so JSX means Nexo's components:

```json
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "@nexoamigos/nexo/omino"
  }
}
```

## A page

```tsx
import { boat, route } from '@nexoamigos/nexo/boat'
import { keep } from '@nexoamigos/nexo/keep'
import { Component, render } from '@nexoamigos/nexo/omino'

const home = route('home', '/')

class Greeting extends Component<{ name: string }> {
  template() {
    return (
      <html lang="en">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>Hello</title>
        </head>
        <body>
          <h1>Hello, {this.props.name}</h1>
        </body>
      </html>
    )
  }
}

const router = boat().get(home, {
  page: () => render(<Greeting name="Nexo" />),
})

keep({ router }).listen(3000)
```

`bun src/app.tsx`, and the page is at `http://localhost:3000/`. The whole getting started (the browser script, the
build, production) is in the [repository's README](https://github.com/Rtmata/nexojs/blob/v0.1.0/README.md).

## Source for Bun, a build for the rest

Every import path has two faces. Bun's runtime takes the `bun` condition, and the bundles Nexo makes for the browser
(keep's scripts, windmill's build) the `nexo-source` one: both are the TypeScript under `src/`, run as written, so what
you step through in a debugger is Nexo's own code. Everything else takes the build in `dist/`: Node, Vite and other
bundlers the `.js`, and TypeScript the `.d.ts`. Both come from the same source in each release. The server, `keep`,
runs on Bun only.

## Modules

Each module is imported on its own, `@nexoamigos/nexo/<module>`, and most of their pieces too,
`@nexoamigos/nexo/<module>/<piece>`. Each module's reference is the README next to its code:

- [`keep`](https://github.com/Rtmata/nexojs/blob/v0.1.0/packages/nexo/src/server/keep/README.md): the server; safe by
  default, static files, compression, behind a proxy.
- [`boat`](https://github.com/Rtmata/nexojs/blob/v0.1.0/packages/nexo/src/shared/boat/README.md): the router, on the
  server and in the browser, in as many languages as the site has.
- [`windmill`](https://github.com/Rtmata/nexojs/blob/v0.1.0/packages/nexo/src/server/windmill/README.md): the build,
  prerendered pages, hashed assets, a binary or a static site, images, environment.
- [`witness`](https://github.com/Rtmata/nexojs/blob/v0.1.0/packages/nexo/src/server/witness/README.md): development;
  the browser reloads when the server restarts.
- [`omino`](https://github.com/Rtmata/nexojs/blob/v0.1.0/packages/nexo/src/shared/omino/README.md): JSX components as
  classes, rendered to HTML on the server and built into the DOM in the browser.
- [`bridge`](https://github.com/Rtmata/nexojs/blob/v0.1.0/packages/nexo/src/client/bridge/README.md): navigation in
  the browser, swapping only the segments that changed.
- [`connector`](https://github.com/Rtmata/nexojs/blob/v0.1.0/packages/nexo/src/shared/connector/README.md): signals,
  computed values, effects and async resources.
- [`panel`](https://github.com/Rtmata/nexojs/blob/v0.1.0/packages/nexo/src/client/panel/README.md): behaviour for
  markup already on the page, and a
  [library](https://github.com/Rtmata/nexojs/blob/v0.1.0/packages/nexo/src/client/panel/library/README.md) of
  accessible patterns.
- [`terminal`](https://github.com/Rtmata/nexojs/blob/v0.1.0/packages/nexo/src/shared/terminal/README.md): typed
  commands between a client and a server, or a Tauri app's Rust side.
- [`voices`](https://github.com/Rtmata/nexojs/blob/v0.1.0/packages/nexo/src/shared/voices/README.md): the interface's
  words in every language.
- [`quarry`](https://github.com/Rtmata/nexojs/blob/v0.1.0/packages/nexo/src/shared/quarry/README.md): numbers,
  plurals, lists, partial dates, sizes, durations and names for a language.
- [`glyph`](https://github.com/Rtmata/nexojs/blob/v0.1.0/packages/nexo/src/shared/glyph/README.md): tokens, themes,
  recipes and fonts in TypeScript, emitted as plain CSS.
- [`theater`](https://github.com/Rtmata/nexojs/blob/v0.1.0/packages/nexo/src/client/theater/README.md): motion,
  springs, sequences, scroll, layout moves, drag and pinch.
- [`line`](https://github.com/Rtmata/nexojs/blob/v0.1.0/packages/nexo/src/client/line/README.md): what the graphics
  modules share; nodes, the frame loop, loading, pointer events.
- [`cable`](https://github.com/Rtmata/nexojs/blob/v0.1.0/packages/nexo/src/client/cable/README.md): the GPU through
  WebGL2.
- [`island`](https://github.com/Rtmata/nexojs/blob/v0.1.0/packages/nexo/src/client/island/README.md): 2D scenes;
  sprites, shapes, meshes, text, particles, masks and filters.
- [`glass`](https://github.com/Rtmata/nexojs/blob/v0.1.0/packages/nexo/src/client/glass/README.md): filters for the
  graphics, and filters of your own.
- [`jungle`](https://github.com/Rtmata/nexojs/blob/v0.1.0/packages/nexo/src/client/jungle/README.md): sound on Web
  Audio.

The names come from the island of _The Witness_: a request lands at a **dock**, enters the **keep**, and the **boat**
carries it to its destination, where **omino** pieces assemble the page while the **witness** watches; the **bridge**
extends segment by segment. **connector** and **terminal** come from _The Talos Principle_: a connector takes a beam and
passes it on, as a change passes from signal to signal; a terminal is where you send a command and get an answer.
**panel**, **theater** and **glyph** are the island again: the panels you solve, the cinema of moving pictures, the
symbols drawn on every panel.

## License

[MIT](https://github.com/Rtmata/nexojs/blob/v0.1.0/packages/nexo/LICENSE). How the code is written:
[CONTRIBUTING.md](https://github.com/Rtmata/nexojs/blob/v0.1.0/CONTRIBUTING.md).
