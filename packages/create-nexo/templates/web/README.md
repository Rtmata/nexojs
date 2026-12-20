# A Nexo site

A server-first site made with [Nexo](https://github.com/Rtmata/nexojs) on [Bun](https://bun.sh): one page answered on
each request, a form whose answer swaps in without reloading the page, and a panel.

```sh
bun install
bun run dev     # http://localhost:3000, reloads on every change
bun test        # the tests in src/
bun run check   # TypeScript
bun run build   # writes dist/
bun run start   # serves dist/ the way production will
```

## Files

```
src/
├── app.tsx           ← the server: routes and pages, which dev.ts, main.ts and build.ts start from
├── page.tsx          ← the frame every page sits in, with the site's styles
├── styles.ts         ← colours, type and spacing (tokens), and the recipes the markup uses
├── counter.panel.ts  ← a panel: behaviour for markup the server wrote
├── panels.ts         ← the panels markup can name
├── client.ts         ← the browser script: bridge and the panels
├── dev.ts            ← bun run dev
├── main.ts           ← production (bun run start runs its built copy)
├── build.ts          ← bun run build
└── app.test.ts
```

Nothing is found by convention: a page is a route `app.tsx` registers, and the browser script is the `scripts` entry
it names. Without JavaScript the page still works: the form is a form.

## Where to read next

| You want to…                                        | Read                                                                                       |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Add pages, params, redirects, several languages     | [boat](https://github.com/Rtmata/nexojs/blob/v0.1.0/packages/nexo/src/shared/boat)         |
| Write components                                    | [omino](https://github.com/Rtmata/nexojs/blob/v0.1.0/packages/nexo/src/shared/omino)       |
| Swap parts of a page, link by link and form by form | [bridge](https://github.com/Rtmata/nexojs/blob/v0.1.0/packages/nexo/src/client/bridge)     |
| Add behaviour, or use a dialog, tabs, a menu…       | [panel](https://github.com/Rtmata/nexojs/blob/v0.1.0/packages/nexo/src/client/panel)       |
| Change the colours, add a dark theme, fonts         | [glyph](https://github.com/Rtmata/nexojs/blob/v0.1.0/packages/nexo/src/shared/glyph)       |
| Static files, forms (CSRF), security headers, a CSP | [keep](https://github.com/Rtmata/nexojs/blob/v0.1.0/packages/nexo/src/server/keep)         |
| Deploy: a server, one binary, or a static host      | [windmill](https://github.com/Rtmata/nexojs/blob/v0.1.0/packages/nexo/src/server/windmill) |
