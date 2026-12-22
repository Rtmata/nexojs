# Contributing to Nexo

This guide describes how Nexo's code is written. It applies to every module.

## Principles

1. **No magic.** Every behavior can be traced by hand to the line that causes it. No hidden proxies, no import side effects, no code rewriting.
2. **Written to be read.** Nexo's source is part of its documentation: someone who wants to go further than the docs (the "high ceiling") should be able to open any file and follow it like a book. Write for that reader.
3. **Readability and debuggability first.** A long, clear name beats a short, clever one. Code is read and debugged far more often than it is written.
4. **No patches.** When a fix needs a special case, a flag or an extra branch, the design is wrong: restructure instead. Code that is simple to understand is simple to test and simple to fix.
5. **Look like the neighborhood.** New code follows the style of the code around it, even where you would have chosen differently.
6. **Independent modules.** Every module works on its own. Modules connect through plain values visible at the call site (lists, functions, `Request`/`Response`), never by requiring each other: a module never imports another's code, with no exceptions. The one thing a module may take from another is types from `line`, the base the graphics modules share (`import type`, gone at runtime): the shape their nodes have in common is then checked by the compiler instead of copied by hand, and `line/contract.fixture.ts` checks its values in each module's tests. When one module uses another's work, it takes it as a value and declares the shape it needs (`mount`'s `reactivity`, `follow`'s `reactivity`, `dragPanel(drag)`, island's `renderer(gpu, { backend })`). When two modules share internals, those live in a folder that is no module's, never public, under the same rule: no module's code, only types from `line`. Each sits under the root of where it runs:
   - `src/shared/<topic>/`, anywhere: for example `url/decode.ts`, `lang/tag.ts` and `markup/vocabulary.ts` (the words two modules write and read in HTML).
   - `src/server/<topic>/`, when they need the server: for example `http/csp.ts` (the policy keep sends and windmill's build writes into a page) and `scripts/script-paths.ts` (the error keep and windmill's build give for two scripts at one path).
   - `src/client/<topic>/`, when they need a browser: for example `settle/` (the marks of an element coming and going, which omino, bridge, theater and panel share), `color/` (a color read into four numbers, which island, glass and cable share) and `shaders/` (the shader text of the filter contract, `FILTER_POSITION`; line re-exports it, and cable and glass start their vertices with it).

   These are examples, not the whole list. `scripts/modules.test.ts` checks the rule on every file under `src/` that the package ships: its imports (side-effect ones too), re-exports and dynamic imports, by relative path or by the package's name, and the JSX runtime a `.tsx` file brings in.

7. **Explicit runtime boundaries.** Code that only runs on the server lives in `src/server/`; code that runs anywhere in `src/shared/`. Code that needs a browser lives in `src/client/`. Bun-specific code lives only in `src/server/dock/`.

## The base rules

These come first, in every module; every other rule in this guide adds to them and never contradicts them. They are the maintainer's own principles and Jonathan Blow's rules for code as the maintainer adapted them (kept in the `jonathan-blow` skill, `programacion.md`).

- **The person decides; tools help.** AI and tools help understand and write the code; the architecture, the decisions and the flows are the maintainer's. A change to the structure is proposed with its reasons first, and waits for the decision.
- **Understand everything that happens.** No black boxes: whatever is used, someone can say what it does.
- **Complexity is the real cost**, above all the connections between parts, assumptions about another part's data included. Before each change: how many connections does it bring, and what does it buy?
- **Before adding:** extend what exists or delete something first (deleting wins). A new system is the last resort, as small and as little connected as it can be. The specific before the general: general only when it is simpler than the cases it covers. No structure or system of our own without a measurement that needs it. A restriction pays only when it costs less than the bugs it prevents. The 85% solution, with a clear error for the rare case, beats special cases for the last 15%. Say what a solution costs on other axes, and compare its size to the size of the question.
- **Optimizing:** measure first; "good enough for now", knowing what would be brutally slow; the optimized version stays one small change away from the simple one.
- **What matters, in sight:** cleanup (freeing, stopping, unsubscribing) happens in visible calls (`signal`), never in destructors or hidden callbacks; expected failures are values, exceptions are for the exceptional; what can be `null` is said in the signature; options objects instead of bare booleans and numbers.
- **Written for a person to read:** names that say what each thing is, the steps in order and in sight, no tricks to decode. If the maintainer can't explain a change after reading it, it isn't finished.
- **Rules checked by the machine,** not by memory: tests and scripts (`scripts/pieces.test.ts`, the contract tests), not paragraphs.
- **Remove pointless complications,** the tools' own included: they cut the thinking.

## Design

- **Contracts, not each other:** anything that meets a contract works where the contract is asked for (any `KeepRouter` works in `keep`); contracts ask only for what they use (`KeepRouter` lists five members, not the whole router); modules depend on contracts and plain values, not on each other (`keep` takes a `KeepRouter`, not `boat`).
- **KISS**: the simplest design that works. If a reviewer needs a diagram, simplify.
- **DRY**: one rule, one place, when the cases really are one rule: two pieces of code that only look alike stay apart (general only when simpler than the cases). Logic shared by modules lives in `src/shared/<topic>/` (e.g. one way to compare language tags).
- **Named patterns**: when a class follows a known pattern, its doc comment says so (_strategy_, _chain of responsibility_, _facade_…), so readers recognize it.
- **Performance-critical modules** (motion, graphics, signal graphs): hot paths may use data-oriented design — compact data plus systems that walk it, in the spirit of Unity's DOTS — decided per module when it arrives. Compact data needs a measurement that justifies it.

## Structure

- **Public API:** one entry function per module, named after it (`boat()`, `keep()`, `quarry()`, `voices()`), or classes when users extend them (`Component`) or construct them as they would the platform's own (`new SignalArray()`, like `new Map()`). A class a function returns is exported as a type only (`type ClientRouter`): one way to create each thing.
- **Public imports:** per module (`@nexoamigos/nexo/panel`) or per piece (`@nexoamigos/nexo/panel/tabs`). A piece's path is its file name in the module's `pieces/` folder (`panel/tabs` is `pieces/tabs.ts`, `theater/easing/back` is `pieces/easing/back.ts`): `package.json` maps each folder with one pattern, `"./panel/*"` → `./src/client/panel/pieces/*.ts`, so a new piece is only a new file. That file is small and re-exports only what is public, and it is named after what it gives (`theater/animate-view` gives `animateView`, `theater/easing` the easing families); the module's index only lists its pieces. Exact keys are kept for what is not a piece — the module's index, omino's JSX runtimes — and win over the patterns, in Node as in Bun. Theater's `flashes` and `test-clock` are exact keys too, with their files outside `pieces/`: they run beside the browser in a Playwright test. Every key has four conditions, in this order: `nexo-source` and `bun`, the `.ts`, which the bundles Nexo makes for the browser (dock passes the condition) and Bun's runtime read as written, then `types` and `default`, its `.d.ts` and `.js` in `dist/` (`bun run build`) for TypeScript, Node and every other bundler; `scripts/build.test.ts` guards the shape, and `scripts/package.test.ts` that the packed `dist/` exports what the source does. A module whose whole API is one entry function (`quarry`, `voices`, `keep`, `witness`, bridge's server side) has no `pieces/`: its index is its one path. Nothing acts on import (`sideEffects` names bridge's script, the one exception), so a bundler keeps only what you use; `scripts/pieces.test.ts` guards it, and `scripts/exports.test.ts` that every piece resolves by its path.
- **Inside a module:** classes and functions as the base rules and **Functions** say: a piece of its own when it is reused, pure and tested alone, or a name of the domain that doesn't lean on outside state; composed by the module's entry function.
- **Composition by default.** Inheritance only for a real "is a" relationship (a component is a `Component`).
- **State marks vs settings:** what an element _is_ right now is a state, unprefixed as HTML's own (`data-active`, `data-exiting`, `data-dragging`, `data-in-view`); what an author _writes_ — a setting or a part — carries its owner's prefix (`data-tabs-orientation`, `data-toast-dismiss`, `data-bridge-target`). Information a module writes on `<html>` about what is happening keeps its prefix (`data-bridge-direction`).
- **Boolean attributes** of Nexo's own (`data-bridge-*`, `data-<panel>-*`) are HTML's: present means yes (a bare attribute is enough), `"false"` means no. ARIA attributes keep ARIA's own `"true"` / `"false"`.
- **Time is milliseconds**, in every option of every module, as in JavaScript itself (`setTimeout`, Node's `keepAliveTimeout`, Fastify's timeouts). A module that hands time to something counting seconds (Bun's `idleTimeout`, HTTP's `max-age`) converts inside. Docs write long ones as a product: `24 * 60 * 60 * 1000`.
- **Families of small builders** (panel's param parsers, terminal's validators) are used through a namespace import, as Valibot recommends: `import * as param from '@nexoamigos/nexo/panel/params'`, `import * as v from '@nexoamigos/nexo/terminal/validators'` — `param.number(0)`, `v.number()`. Docs and examples always write them so; that's what keeps two `number`s apart.
- **Error messages** start with the module's name, a panel's included: `panel: tabs: …`.
- **Events** are `<owner>:<verb>` — the module (`bridge:swap`) or the panel (`gesture:swipe`), like a custom element's own; `done` marks an end. An event is cancelable only when it fires before something that can be stopped (`bridge:swap`), and that something's after is in the past tense (`bridge:swapped`). What the page asks a component to do is the platform's custom command, `<button command="--start" commandfor="…">`, not an event named like an output.
- **Server plug-ins** are what `keep.use()` takes: `Hooks` when they need `onStart`, bring a browser script (`scripts`, which keep serves and windmill builds as the app's own: bridge's `/_nexo/bridge.js`) or only answer some requests (`onRequest`); a `Middleware` when they wrap the response (a stream). Their reserved paths live under `/_nexo/` (`/_nexo/bridge.js`, `/_nexo/terminal`, `/_nexo/witness/reload`).
- **Names across JS and markup:** JS uses camelCase, HTML and CSS use kebab-case. A name is converted only where the platform itself converts it: panel's params as `dataset` does (`holdTime` ↔ `data-press-hold-hold-time`), theater's keyframes as WAAPI ↔ CSS (`borderRadius` ↔ `border-radius`). Anywhere else each side keeps its own name, and a name from the other side is an error that says the right one (omino's `style` objects take `'font-size'`, not `fontSize`).
- **Stopping (`signal`):** anything that can be stopped takes `{ signal }` in an options object, never a bare argument (the platform's way: `fetch`, `addEventListener`). It is required where nothing else would ever end it (listeners, attachments, routers, mounts) and optional where it ends anyway (a request, an animation, a server that has `stop()`).
- **Module-level mutable state** is rare and documented, and is never held across an `await`: concurrent requests must not see each other.

## Functions

- **Small where it pays, a straight line where it doesn't.** Extract a function (or a class) when it is reused today (not "just in case"), when it is pure and tested on its own, or when it has a name of its own in the domain _and_ doesn't depend on outside state: if it reads or writes state outside itself, a name isn't enough. Everything else stays in a straight line: sequential, single-use steps stay in order inside the function, each in a block `{ }` with a one-line comment saying what it does (what the function's name would have been). A long sequential function isn't split only because it is long. Why: an extracted function hides whether it is single-use, forgets what state it expects to run in, and adds a piece to the graph — "more functions make your program harder to understand because previously-explicit knowledge becomes implicit" (Blow). Pure functions don't have that problem: extract them freely.
- **No wider than it must be:** a helper used in one place stays private to its file, or local inside the function that uses it.
- **What must be true is checked in code,** by a test or an assertion, not described in a paragraph: comments go out of date and nothing runs them. Code that never runs (branches for cases that don't exist yet, options nobody passes) is deleted, or made to run by a test.
- **Command–query separation:**
  - A **command** changes state and returns nothing, or `this` so calls can be chained (`router.get(...).get(...)`).
  - A **query** returns a value and changes nothing. Asking a question must not change the answer.

## Errors

- **A wrong value:** code throws (JS options, JSX, a script's call: it shows in development, tests and the editor); markup and CSS report (`reportError`, which reaches `window.onerror` and monitoring) and use the default, so the link or the panel still works (layer 0). A required markup value that is missing is reported and that piece stays off.
- Fail early and loudly: a mistake in how a module is set up throws when it is registered or when the server starts, not on a visitor's request.
- Error messages start with the module name (`boat: …`), say what was wrong and how to fix it.

## Tests

- Tests live next to the code (`router.ts` → `router.test.ts`) and run with `bun test`.
- `*.browser.test.tsx` runs DOM code in real engines through Playwright, inside `bun test`.
- Every bug fix comes with a test that fails without the fix.
- Type-level checks use `// @ts-expect-error` with the reason.

## Style

- TypeScript `strict`. Prettier: 2 spaces, single quotes, no semicolons (`bun run format`).
- Comments explain _why_, not _what_. Public functions and classes have a doc comment with an example.
- Code, comments, docs and commits in English. Commits follow Conventional Commits with the module as scope: `feat(boat): …`, `fix(keep): …`.
