# Changelog

Every notable change to `@nexoamigos/nexo`. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html): while the major version is 0, a minor
version may change the API.

## [0.1.0] - 2026-12-19

The first version on npm.

### Added

What Nexo brings, by module. Each one is imported on its own (`@nexoamigos/nexo/<module>`), most of their pieces too.

- `keep`: the server on Bun. Answers requests with a router, serves static folders, and is safe by default: CSRF,
  security headers, a Content Security Policy with nonces and hashes, idempotency keys, compression, conditional
  requests, running behind a proxy, a health check.
- `boat`: the router, the same on the server and in the browser. Routes with params, languages, typed links to named
  routes, redirects, which pages are prerendered; in the browser, client routes with typed data and scroll kept per
  history entry.
- `windmill`: the build. Prerendered pages, hashed assets, a server bundle, one binary or a static site with its host's
  config; images, typed environment variables, a service worker for offline, a Vite plugin.
- `witness`: development; the browser reloads when the server restarts.
- `omino`: JSX components as classes, rendered to HTML on the server and built into the DOM in the browser, with
  scoped styles, `withRules` sheets and images with their sizes.
- `bridge`: navigation in the browser segment by segment; the page stays, only what changed is swapped, with focus,
  scroll, titles and sheets handled.
- `connector`: signals, computed values, effects, watchers, async resources, and reactive arrays, maps, sets, dates
  and URLs.
- `panel`: behaviour attached to server HTML with `data-panel`, typed params from `data-*` attributes and typed events,
  and a library of accessible patterns: dialog, menu, listbox, combobox, tabs, accordion, carousel, slider, splitter,
  grid, tree, toast, tooltip and more.
- `terminal`: typed commands between a client and a server, or a Tauri app's Rust side, validated on arrival, with
  errors declared per command.
- `voices`: the interface's words in every language, checked at startup so every language says everything.
- `quarry`: numbers, plurals, ordinals, lists, partly known dates, sizes, durations and names for a language.
- `glyph`: tokens, themes and accents, recipes and fonts in TypeScript, emitted as plain CSS; reads and writes design
  tokens in the DTCG format.
- `theater`: motion. One `animate` for elements and values, springs, sequences, scroll-linked motion, layout moves,
  drag and pinch, the page's speed and reduced motion, and a test clock with a flash predictor for tests.
- `line`: what the graphics modules share; nodes, parents, the frame loop, loading pictures and fonts, pointer events.
- `cable`: the GPU through WebGL2; textures, shaders, batches, framebuffers, filter passes, blends and masks.
- `island`: 2D scenes; sprites, sheets and animations, tiling and nine-slice, vector shapes, meshes, text, particles,
  blend modes, masks, filters, render groups and hit testing.
- `glass`: some forty filters for the graphics (blur, colour matrices, displacement, a CRT screen, bloom, glow…) and
  filters of your own from a fragment shader.
- `jungle`: sound on Web Audio; loading, voices, buses, fades, tones, noise, the microphone, levels and spectrum, and
  scheduling on the beat.
- Every import path has its TypeScript under `src/`, which Bun's runtime (`bun`) and Nexo's own bundles for the
  browser (`nexo-source`) read as written, and a build in `dist/` for everything else: `types` (`.d.ts`) and `default`
  (`.js`).

### Changed

For projects that used Nexo linked from its source before this version (the video game museum, Terminal de Consulta),
the changes of the review that came before it that a project can notice.

- Packaging: the `nexo-built` condition is gone. Bun's runtime (`bun`) and the scripts keep and windmill bundle
  (`nexo-source`) read the `.ts`; TypeScript, Vite and Node read `dist/` (`types`, `default`). A project that links
  Nexo gets its types from `bun run build` in Nexo's repository (`--watch` while changing Nexo), or reads the `.ts`
  with `"customConditions": ["nexo-source"]` in its `tsconfig.json`; a Vite app keeps `dist/` built with
  `buildNexo()`, which was `nexoClient()` (its type `NexoClientPlugin` is now `NexoBuildPlugin`) and no longer adds a
  condition to Vite; `bun run build:client` is now `bun run build` and writes the `.d.ts` too.
- `keep`: the ETag counts milliseconds (Last-Modified stays in seconds); the CSRF cookie is sent only when a handler
  reads `ctx.csrf.token`; a built page asked as `/page.html` or `/index` redirects (308) to its own path; idempotency
  keys belong to a client (its CSRF cookie or its `Authorization` header).
- `windmill`: the Content Security Policy hashes only inline code that carries the nonce. `build` takes an `entry` only
  with `target: 'server'` or `'binary'`: a build with `target: 'static'` drops its `entry`, which nothing ran.
- `boat`: client routes are a builder like the server's, `routes().get(path, { load, page })`, and `boat({ routes })`
  takes it; with no not-found page of the app's own, the browser leaves the URL to the server; the scroll position is
  saved when the scroll settles.
- `omino`: a styled component's scope name is a hash of its CSS; `css` keeps raw escapes; a `withRules` sheet leaves
  the document when its last user ends (values that change go in a CSS custom property); style objects refuse `;` and
  accept `!important`; CSS values are read with the CSS Syntax tokenizer.
- `bridge`: same-origin only; it updates the title, keeps `<style media>` and resolves relative sheets; its events are
  declared in the global event map. Its script is built with the app's (a `keep` hook may bring `scripts`), so the
  page names it with `ctx.asset('/_nexo/bridge.js')`, as any script: it runs from a build, `'binary'` included, and
  under `'strict-dynamic'`.
- `panel`: `emit` is public in `panel/core`, and events are typed by their name; `json(fallback, check)` requires its
  check; selector errors are thrown when the panel is defined; confirm-on-hold's `armed` param is now `prompt`;
  carousel has a `position` param (`'{n} of {total}'`) for its slides' labels; toast has an `actions` param;
  `scrambled`, `hasSwitch` and `hasInterest` are no longer public.
- `voices`: answers come only from the declared languages.
- `glyph`: `preloadFont` picks one file, weight 400 normal by default; `defineTokens` refuses cycles; colours and
  numbers are parsed strictly; a recipe's name can't start with a digit; adopted and shadow sheets throw on a leading
  `@import`.
- `theater`: `animate`'s options are split by what is animated; reduced motion counts size changes; `predictFlashes`
  follows WCAG's 25% of the screen and adds up the areas.
- `jungle`: `audioClock(context)` gives a context's clock and its conversions to and from the page's time;
  `scheduleAhead`'s function is now `placeSounds`; `readLevel(analyser, into?)` can reuse an array.
- `cable`: a batch carries its draw options, `batch.draw = { target, blend, stencil, pixelGrid }`, and `flush(batch)`
  takes none; `texture.rowsBottomUp` replaces the `topRowFirst` fields (the framebuffer option keeps its name); batch
  and recording types are told apart by kind.
- `island`: `removeParticles(container, isDead)` asks `isDead(index)` of each particle; `draw`'s target is
  `{ texture }`; gradient strips are kept up to 256 and made again when needed; `GeneratedTexture` has
  `texture.rowsBottomUp`.
- `glass`: the `grayscale` piece is now `luma` (`LumaFilter`); `bulgePinch`'s `center` is in scene pixels, like the
  other filters with a centre; twist's `offset` is `center`; the colour matrix helpers take an options object
  (`brightness(film, { b, multiply })`); glow at distance 0 draws the picture as it is, and throws on a negative
  distance; `FILTER_POSITION` is public in `line`.

[0.1.0]: https://github.com/Rtmata/nexojs/releases/tag/v0.1.0
