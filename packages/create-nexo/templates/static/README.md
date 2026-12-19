# A Nexo site

A static site made with [Nexo](https://github.com/Rtmata/nexojs) on [Bun](https://bun.sh): its pages are written to
plain files at build time, for any static host, and a panel gives them behaviour in the browser.

```sh
bun install
bun run dev     # http://localhost:3000, reloads on every change
bun test        # the tests in src/
bun run check   # TypeScript
bun run build   # writes the site to dist/public/
bun run start   # serves dist/ to look at the build before publishing
```

Publish `dist/public/`. windmill can also write a host's own headers and redirects files (Cloudflare, Netlify,
Vercel): see its Static hosts section.

## Files

```
src/
├── app.tsx           ← the routes and pages: the build writes each one to a file
├── page.tsx          ← the frame every page sits in, with the site's styles
├── styles.ts         ← colours, type and spacing (tokens), and the recipes the markup uses
├── counter.panel.ts  ← a panel: behaviour for markup the build wrote
├── panels.ts         ← the panels markup can name
├── client.ts         ← the browser script: the panels
├── dev.ts            ← bun run dev
├── main.ts           ← bun run start
├── build.ts          ← bun run build
└── app.test.ts
```

Nothing is found by convention: a page is a route `app.tsx` registers with `prerender`, and the browser script is
the `scripts` entry it names. A link to a page the build doesn't write stops the build, naming it.

## Where to read next

| You want to…                                  | Read                                                                                       |
| --------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Add pages, one per item of a list, redirects  | [boat](https://github.com/Rtmata/nexojs/blob/v0.1.0/packages/nexo/src/shared/boat)         |
| Write components                              | [omino](https://github.com/Rtmata/nexojs/blob/v0.1.0/packages/nexo/src/shared/omino)       |
| Add behaviour, or use a dialog, tabs, a menu… | [panel](https://github.com/Rtmata/nexojs/blob/v0.1.0/packages/nexo/src/client/panel)       |
| Change the colours, add a dark theme, fonts   | [glyph](https://github.com/Rtmata/nexojs/blob/v0.1.0/packages/nexo/src/shared/glyph)       |
| Images, hosts' files, working offline         | [windmill](https://github.com/Rtmata/nexojs/blob/v0.1.0/packages/nexo/src/server/windmill) |
