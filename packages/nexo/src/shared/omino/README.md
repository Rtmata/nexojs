# omino

JSX components as classes. The server renders them to HTML; in the browser, the same JSX is built into the DOM, and only the values you mark as changeable ever update.

## At a glance

```tsx
import { Component, For, Slot, css, render } from '@nexoamigos/nexo/omino'

type BadgeProps = { tone?: 'gold' | 'gray' }

class Badge extends Component<BadgeProps> {
  static defaults: Partial<BadgeProps> = { tone: 'gray' }
  static styles = [
    css`
      :scope {
        padding: 0 0.25rem;
        border-radius: 4px;
      }
    `,
  ]
  template() {
    return (
      <span class={['badge', `badge--${this.props.tone}`]}>
        {this.props.children}
      </span>
    )
  }
}

class Shelf extends Component<{
  games: { id: number; title: string; year: number }[]
}> {
  template() {
    return (
      <section>
        <h2>
          <Slot name="title">Games</Slot>
        </h2>
        <ul>
          <For each={this.props.games} key={(game) => game.id}>
            {(game) => (
              <li>
                {game.get().title}{' '}
                <Badge tone={game.get().year < 1980 ? 'gold' : undefined}>
                  {game.get().year}
                </Badge>
              </li>
            )}
          </For>
        </ul>
      </section>
    )
  }
}

router.get('/', () =>
  render(
    <html>
      <head>
        <title>Arcade</title>
      </head>
      <body>
        <Shelf games={games}>
          <span slot="title">Arcade</span>
        </Shelf>
      </body>
    </html>,
  ),
)
```

What comes out (`text/html; charset=utf-8`, the doctype first; indented here, sent on one line):

```html
<html>
  <head>
    <title>Arcade</title>
    <style data-scope-for="omino-scope-1qfjh2k">
      @scope ([data-scope="omino-scope-1qfjh2k"]) to ([data-scope]) {
        :scope {
          padding: 0 0.25rem;
          border-radius: 4px;
        }
      }
    </style>
  </head>
  <body>
    <section>
      <h2><span>Arcade</span></h2>
      <ul>
        <li>
          Pong
          <span class="badge badge--gold" data-scope="omino-scope-1qfjh2k"
            >1972</span
          >
        </li>
        <li>
          Tetris
          <span class="badge badge--gray" data-scope="omino-scope-1qfjh2k"
            >1984</span
          >
        </li>
      </ul>
    </section>
  </body>
</html>
```

## Setup

In the app's `tsconfig.json`:

```json
"jsx": "react-jsx",
"jsxImportSource": "@nexoamigos/nexo/omino"
```

The runtime it names, `@nexoamigos/nexo/omino/jsx-runtime`, is looked up from each file's own folder, as any import is: a `.tsx` outside the project (in `/tmp`) can't find it. Keep scripts that use JSX inside the project.

That is the whole transformation: TypeScript and Bun turn `<h1 class="x">` into a call that only records what was written. Every piece has its own import path (`@nexoamigos/nexo/omino/render`, `…/for`, `…/swap`, …). The browser side, `mount`, lives in `@nexoamigos/nexo/omino/client`.

## Components

- A component is a class with `template()`. It returns JSX, and may be `async` to load its own data on the server.
- `static defaults` fills props that weren't passed (a prop passed as `undefined` counts as not passed). A subclass adds to its parent's defaults instead of replacing them. Annotate them as `Partial<Props>`.
- `this.props.children` shows what was written inside the tag. A prop that takes markup or text is typed `Child` (`import type { Child } from '@nexoamigos/nexo/omino'`): JSX, a string, a number, a list of them, `null`, or a value that can change. `<Slot name="footer">` shows only the children marked `slot="footer"`, with its own children as the fallback.
- `template(context, { signal })`: `context` is what `render(page, { context })` was given, the same object for every component of the page (declare its fields once with `interface RenderContext`). `signal` is the component's lifetime: pass it to effects, listeners and fetches.
- `mounted({ signal })` runs in the browser only, once the component's nodes are in the document and before paint, children first. Clean up through the signal, or return a function.

## Markup

- Text and attributes are escaped. A URL attribute that would run code (`javascript:`) is refused. `raw(html)` inserts trusted HTML as is: your own Markdown output, JSON-LD, inline SVG. Never use it with anything a visitor typed.
- `class` takes a string, a list, or an object whose truthy keys are kept: `['btn', size && 'btn--small', { 'btn--off': disabled }]`.
- `style` takes an object with CSS's own property names: `{ 'font-size': '2rem', '--accent': gold }`, or a value that can change and returns one. A value may end in `!important`. A value is read as browsers read it, by a port of CSS's own tokenizer (CSS Syntax Level 3): a `;`, `{` or `}` outside every function and block would end the declaration and start another (from a visitor's data, any style at all), so it is refused on both sides, and so is a bad string (a line break inside quotes), a bad `url(…)` (a quote, a `(` or a space inside an unquoted one), and a text, `url(`, comment, function, block or `\` still open at the end, which would take in the next declaration. Inside quotes, an unquoted `url(…)` or a function, those characters are text, as the `;` of a `url(data:image/png;base64,…)`. A test feeds thousands of generated values to Chromium, WebKit and Firefox: none it lets through writes a declaration of its own. A key must be a property's name (`font-size`, `--accent`): one from data like `x:1;position:fixed` is refused.
- `if={condition}` renders the element only when the condition is truthy.
- Events are HTML's own names, lowercase: `onclick={fn}`, or `onwheel={{ handleEvent, passive: true }}` for listener options. Each is a direct `addEventListener`, with no delegation, removed with the component. `onClick` and `onclick="code"` are errors. On the server, function listeners are left out, so the same JSX renders on both sides.
- `key` is refused everywhere except `<For>`: only a list reconciles by key, so anywhere else it would do nothing.

## Rendering on the server

- `render(tree, init?)` returns a `Promise<Response>` (a component may load its data first): `<!doctype html>`, the HTML, and an HTML content type unless `init.headers` sets one. `init` is a normal `ResponseInit` (`{ status: 404 }`) plus `context`, `only` and `nonce`. A router handler returns it as it is; for the HTML as text (a preview, a test), `const html = await (await render(<Card />)).text()`.
- The components' CSS goes into the page's `<head>`. A tree without one (a lone component, a segment) gets its `<style>`s in front of its HTML.
- `render(page, { nonce: ctx.nonce })` writes the request's nonce on every `<style>` omino puts in the page (the components' CSS, page-wide sheets, a shadow root's), so a Content Security Policy that limits styles to the nonce lets them in. A page windmill's build renders ahead of time loses the nonce and gets the styles' hashes instead.
- `<Segment name="shelf">` marks a region bridge can replace alone (`<div data-bridge-segment="shelf">`; `tag` picks the element). `render(page, { only: ['shelf'] })` answers with just those segments, after the page's `<title>` (bridge gives it to the tab when the segments change the page); a document (an `<html>`) with none of them answers whole (a link inside a segment that leads to another kind of page), which bridge takes as it is, in one request; a fragment with none of them answers empty.
- On the server every changeable value is read once. `bind:` writes the value it starts with: an `<input>`'s `value` or `checked`, a `<textarea>`'s text, the `selected` options of a `<select>` (those in the list, for a `multiple` one), `open`. `bind:group` and selects compare as text, as the browser does: a `'1'` in the signal checks `value={1}`.

## Pictures

```tsx
import { Img } from '@nexoamigos/nexo/omino'

const cabinet = (
  <Img
    src="/media/pong-1280.webp"
    srcset={[
      { url: '/media/pong-480.webp', width: 480 },
      { url: '/media/pong-1280.webp', width: 1280 },
    ]}
    sizes="(max-width: 600px) 100vw, 50vw"
    width={1280}
    height={720}
    placeholder={blur}
    alt="Pong's cabinet"
  />
)
```

What comes out (indented here, one line in the page):

```html
<!-- in <head>, with the page's other component CSS -->
<style data-sheet="omino-rules-4k8m2q">
  .omino-img-1x2y3z {
    background-image: url('data:image/png;base64,…');
    background-size: cover;
  }
</style>
<!-- where the picture is -->
<img
  src="/media/pong-1280.webp"
  srcset="/media/pong-480.webp 480w, /media/pong-1280.webp 1280w"
  sizes="(max-width: 600px) 100vw, 50vw"
  width="1280"
  height="720"
  alt="Pong's cabinet"
  loading="lazy"
  decoding="async"
  class="omino-img-1x2y3z"
/>
```

- `<Img>` writes one `<img>` from plain data, wherever it comes from: windmill's `image()` gives exactly these props (`<Img {...hero} sizes="100vw" alt="…" />`), and so can a pipeline of the app's own (the museum's variants and the sizes kept in its database). omino imports nothing to make them.
- `width` and `height` are required: the page keeps the picture's place before it arrives, instead of jumping. So is `alt`: what the picture shows, or `''` for one that only decorates.
- `srcset` lists each variant's URL and width, the narrowest first; the browser picks one by `sizes`, the width the picture takes on the page (without it, browsers assume the whole window). An empty list writes none.
- `loading="lazy"` and `decoding="async"` by default. `fetchpriority="high"` marks the picture that matters most (the largest at the top, one or two per page): it is asked for first and loads at once (`loading="eager"`); with `loading="lazy"` beside it, it is an error, since one says wait and the other hurry. Any other attribute goes on the `<img>` as written.
- `placeholder`, a small image's URL (windmill's is a blurred `data:` URL), is the `<img>`'s background until the picture covers it, with no script: a class rule (`background-image` and `background-size: cover`), its class named by a hash of the placeholder, written with `withRules` (below), not a `style` attribute. A `class` of your own goes after it. It stays behind the picture, so leave it out for a picture with transparent parts. A Content Security Policy needs `img-src data:` for it; its style passes with the page's nonce (or, built ahead of time, its hash), with no `'unsafe-inline'`.

## Rules for this markup

```tsx
import { withRules } from '@nexoamigos/nexo/omino'

const shelf = withRules(
  games.map(
    (game) => `.game-${game.id} { view-transition-name: game-${game.id} }`,
  ),
  <ol>
    {games.map((game) => (
      <li class={`game-${game.id}`}>{game.title}</li>
    ))}
  </ol>,
)
```

- `withRules(rules, child)` writes CSS rules only this markup needs (a view-transition name per item, a bar's share of a total) as one page-wide sheet, named by a hash of its rules: `<style data-sheet="omino-rules-…">` in `<head>`, once per page however many times the same rules are given, and `child` as it is. A rule given twice is written once.
- It is how to write such a value without a `style` attribute: the sheet goes with the page's other CSS, so it carries the page's nonce (`render(page, { nonce })`), or, built ahead of time, its hash, and in the browser it is adopted as a constructed sheet. A Content Security Policy then needs no `'unsafe-inline'` for it. `<Img>` writes its placeholder so.
- The classes are yours to name and to write on the markup; `withRules` only carries the rules.
- In the browser the sheet lasts as long as the markup using it: the components that list it count, and so does markup bridge brought whose response listed it (one count, kept on the sheet, that both read); when the last one's life ends it leaves `document.adoptedStyleSheets`. Two uses of the same rules share one sheet. A `<style>` the server wrote stays, as markup outside the mount may use it.
- For a value that changes, keep one rule and put the value in a CSS custom property, not a rule per value:

```tsx
const bar = withRules(
  ['.bar { width: var(--share, 0%) }'],
  <div class="bar" style={{ '--share': () => `${share.get()}%` }} />,
)
```

In the browser omino sets the property through the element's `style` object, which a Content Security Policy doesn't block (unlike a `style` attribute in the markup). On the server it is a `style` attribute, which a policy without `'unsafe-inline'` blocks: there the rule's fallback (`0%`) shows until the page mounts.

## In the browser

```tsx
import * as connector from '@nexoamigos/nexo/connector'
import { For } from '@nexoamigos/nexo/omino'
import { mount } from '@nexoamigos/nexo/omino/client'

const controller = new AbortController()
const query = connector.signal('')
const games = connector.signal(['Pong', 'Tetris', 'Myst'])
const shown = () => games.get().filter((g) => g.includes(query.get()))

mount(
  <div>
    <input type="search" bind:value={query} />
    <p if={() => shown().length === 0}>Nothing found</p>
    <ul>
      <For each={shown}>{(game) => <li>{() => game.get()}</li>}</For>
    </ul>
  </div>,
  document.getElementById('app')!,
  { signal: controller.signal, reactivity: connector },
)
```

- `mount(tree, el, { signal, reactivity, context? })` builds the tree into `el`, replacing its content. When it returns the DOM is complete, and `mounted` and `ref` have run. Aborting the signal ends every component and removes what it placed.
- `reactivity` is a signals library passed as a value: connector fits as it is, and another library enters through a small adapter. omino imports none.
- **A hole** is a value that can change: a signal (anything with `.get()`) or a function. `template()` runs once. Each hole is bound to its own place (a text node, an attribute, a property) and only that place updates. On the server it is read once.
- A hole that returns JSX is a **region**: its content is replaced when the hole changes. By default the old content leaves first, then the new one comes. `<Swap order="in-out">` or `order="together"` (for crossfades) changes that.
- `<For each={…} key={…}>` is the keyed list. `each` is a signal of an array, a function, or any iterable (an array, a `Set`, a `Map` as its entries, a `SignalArray`). Each row is made once per key, gets `item` and `index` as signals that change in place, and moves instead of being rebuilt. `move` lets reordered rows slide: `true` leaves it to CSS through `data-moving`, a function takes over (theater's `moves`).
- `bind:value={signal}` binds a control both ways, with each control's own value: text and numbers (empty is `null`), dates, `checked`, `bind:group` for checkbox lists and radios (what it puts in the signal is the `value` the JSX gave, as given: `value={2}` puts the number `2`, not `'2'`), selects, `files` (read only), `open` on `<details>` and `<dialog>`, contenteditable text, media time and volume, element sizes. Text inputs write on `input`; `bind-on="change"` waits for the change.
- `ref={(el) => …}` gets the element once it is placed. `prop:name={value}` sets a DOM property instead of an attribute.
- The live state (`value`, `checked`, `selected`, …) is written as properties after the other attributes, so a range's `value={150}` isn't clipped to a `max` not set yet.
- A `<script>` built in the browser runs, so only data is taken there: `type="application/json"` with the data as its text. One with code, or with a `src`, is an error: load code with `import`.
- **Comings and goings.** Leaving content is marked `data-exiting`, made `inert`, and loses focus. omino then awaits its CSS animations (at most a fallback time) or its own `exit={(el, { signal, reducedMotion }) => promise}`, and only then removes it. New content gets `data-entering` and `enter` the same way; entries don't play on the first mount. `exit-timeout` caps the wait.

## Styles

```tsx
class Card extends Component {
  static styles = [
    tokens,
    button,
    css`
      :scope {
        padding: 1rem;
      }
      h2 {
        margin: 0;
      }
    `,
  ]
}
```

- `styles` is a list. Strings are the component's own CSS, page-wide sheets (glyph's tokens, themes and recipes, or any `{ name, css }`) go next to them.
- The component's own CSS goes once into `<head>` inside `@scope`, from its root (`data-scope="omino-scope-…"`) to the next styled component's root. It reaches only this component's markup, with no added specificity. `:scope` is the root itself. A root that is another component, a value that can change, or the children passed in gets no mark, so the CSS would match nothing: that is an error, which says to put the styles on that component or wrap the root in an element.
- The scope is named by the CSS (`omino-scope-` and a hash of it), not by the class: the server and the browser name it alike even when a build minifies the classes (two of them may both end up `e`), and two components with the same CSS share one sheet. The class's name appears only in error messages.
- `css` takes its text as written, so CSS escapes stay CSS's own: `content: "\201C"` keeps its backslash.
- A page-wide sheet goes once per page, as it is.
- In the browser (`mount`), a component's CSS and its page-wide sheets go in once per document too: a `<style>` the server already wrote stays the one (the same name with other CSS is an error, as on the server); anything else is adopted as a constructed sheet (`document.adoptedStyleSheets`), never inserted as a `<style>`, which a Content Security Policy limiting styles to the nonce would block. A constructed sheet drops an `@import`, so a sheet that starts with one throws, naming it: write the import as a `<link rel="stylesheet">`. Adopted sheets come after the page's own in the cascade: glyph's sheets sit in layers, so an app's unlayered stylesheet still wins over them, and a component's own CSS, unlayered, still wins over a layered rule.
- `static encapsulation = 'shadow'` puts the template in a shadow root instead (its template returns one element, the host), and `'none'` writes the CSS globally. A shadow component can't list page-wide sheets yet.

## Why it works this way

- **The server comes first.** A page is HTML from `render()`, and it works before any JS. The browser adds behaviour to what is there; it doesn't rebuild the page.
- **Fine-grained holes, no virtual DOM and no compiler.** `template()` runs once and only the marked places update. Re-running whole components with a virtual DOM wastes that precision, and building templates at compile time needs a compiler the plain JSX transform can't feed. `For` is the only place that reconciles, by key.
- **Reactivity arrives as a value.** omino imports no signals library, so it works alone and any library can drive it.
- **Platform names everywhere.** Events are `onclick`, styles use CSS's own property names, lifetimes are `AbortSignal`s, and a list's moves use `moveBefore` where the browser has it. Anything learned here is learned for the web.
- **`@scope` for styles, without rewriting selectors.** Native scoping keeps your CSS as written. Rewriting it per component needs a CSS parser; Shadow DOM repeats the CSS per instance and blocks global styles.
- **Exits are awaited, never skipped.** Leaving content stays until its animation ends, but can't be clicked or focused meanwhile. Reduced motion is passed to you rather than decided for you.
