# glyph

Styles for Nexo: tokens, themes, recipes and fonts, written in TypeScript and emitted as plain CSS you can read and override. Nothing applies until a `styles` list names it.

## At a glance

```tsx
import { Component } from '@nexoamigos/nexo/omino'
import {
  defineTokens,
  defineTheme,
  recipe,
  reset,
} from '@nexoamigos/nexo/glyph'

const tokens = defineTokens({
  color: {
    surface: '#fff',
    text: '#222',
    primary: '#1d4ed8',
    'on-primary': '#fff',
  },
  space: { s: '0.5rem', m: '1rem' },
})

const night = defineTheme(tokens, 'night', {
  colorScheme: 'dark',
  color: { surface: '#111', text: '#eee' },
})

const button = recipe('button', {
  vars: {
    bg: tokens.color.surface,
    fg: tokens.color.text,
    pad: tokens.space.m,
  },
  base: (v) => ({ background: v.bg, color: v.fg, padding: v.pad }),
  variants: {
    intent: {
      primary: { bg: tokens.color.primary, fg: tokens.color['on-primary'] },
      quiet: {},
    },
    size: { small: { pad: tokens.space.s }, medium: {} },
  },
  defaultVariants: { intent: 'primary', size: 'medium' },
})

class Buy extends Component {
  static styles = [reset, tokens, night, button]
  template() {
    return <button class={button({ size: 'small' })}>Buy</button>
  }
}
// <button class="button button--intent-primary button--size-small">Buy</button>
// <section data-theme="night">…</section> shows the same page in the night theme
```

## Setup

Every piece has its own import path, so you load only what you use: `@nexoamigos/nexo/glyph/recipe`, `@nexoamigos/nexo/glyph/define-tokens`, … The index `@nexoamigos/nexo/glyph` lists them all. What needs the browser (`adoptTheme`, `loadFont`, `measureFont`, `checkRecipes`) lives in `@nexoamigos/nexo/glyph/client`.

A sheet reaches the page through an omino component's `styles` list. omino puts each sheet in the page once, however many components list it. Without omino, a sheet is a plain `{ name, css }`: write its `css` into a `<style>` yourself.

## Tokens

```ts
const tokens = defineTokens({
  color: { primary: '#1d4ed8', text: { light: '#222', dark: '#eee' } },
  space: { m: '1rem' },
})
tokens.color.primary // 'var(--color-primary)'
tokens.css // :root { color-scheme: light dark; --color-primary: #1d4ed8; … }
```

- One rule names every custom property: `--<group>-<name>`.
- The known groups and their types: `color` (`color`), `space`, `size` and `radius` (`dimension`, a length), `font` (`fontFamily`), `weight` (`fontWeight`), `shadow` (`shadow`), `duration` (`duration`, milliseconds as numbers), `easing` (`easing`) and `z` (`number`). Any other group says its type: `brand: typed('color', { … })`, `fs: typed('dimension', { meta: '0.75rem' })`. The types are `color`, `dimension`, `fontFamily`, `fontWeight`, `shadow`, `duration`, `easing` and `number`.
- A token may point to another: `primary: palette.blue[700]` writes `--color-primary: var(--blue-700)`. When the other token lives in another token object (a palette), name it: `defineTokens({ … }, { refersTo: [palette] })`. References that loop back (`a` → `b` → `a`) throw where the tokens are defined, naming the loop. A `var(--…)` inside quotes or a comment is text, not a reference.
- The tokens keep a copy of what they were given: changing that object afterwards changes nothing. A value that would end its declaration (`;`, `{`, `}`, a line break) throws, naming the token, as does a number that isn't finite. Two groups that would write the same custom property (`color` + `surface-dark` and `color-surface` + `dark` both write `--color-surface-dark`) throw, naming both.
- A colour may be `{ light, dark }`: it becomes `light-dark()`, following the page's `color-scheme`.
- A colour may be CSS's own `color-mix()`, of colours and other colour tokens: `` soft: `color-mix(in srgb, ${palette.blue[500]} 16%, white)` ``, or `'color-mix(in oklch, var(--color-primary) 80%, black)'` for a token of the same object. The percent is the first colour's; the second gets the rest. It is written to the CSS as it is, so the browser mixes it where it is used and a theme or an accent that changes `primary` changes the mix too. glyph computes it as well, in `srgb`, `oklab` or `oklch` (premultiplied alpha, the hue the shorter way round unless `longer hue`, `increasing hue` or `decreasing hue` says otherwise; a hue method fits only a space with a hue, so `in srgb longer hue` is not a colour, as for CSS, and neither is a mix of two sides at 0%), so contrast pairs measure it and `resolve` gives the colour it makes. A mix in another space, or of `currentColor`, still works in the browser; glyph can't measure it, and `resolve` leaves it as written.
- A length may be fluid: `space: { page: 'clamp(1rem, 4vw, 3rem)' }`, `size: { measure: 'min(65ch, 100%)' }`. The browser works it out against the viewport wherever it is used, inside any theme too, so one token covers every width without a media query.
- `colorScheme: 'dark'` (or `'light'`) fixes the page's scheme on `:root`: native controls and `light-dark()` colours show that side, and contrast is measured in it alone. Without it, `:root` gets `light dark` when a colour is `{ light, dark }`, else nothing.
- `contrastChecks: [['on-primary', 'primary', 'text']]` checks WCAG 2.2 contrast now and in every theme: `text` needs 4.5:1, `ui` 3:1. A pair names a token of `color` (`text`) or of another colour group (`brand.ink`). A pair that falls short throws, naming it and by how much.
- `colorMix(a, b, percent)` gives what the browser's `color-mix(in oklch, …)` shows, as a value: `percent` of `a`, the rest of `b`. `colorMix(a, b, percent, { in: 'srgb' })` mixes in `srgb` or `oklab` instead; `oklch` stays the default (CSS's own `color-mix()` defaults to `oklab`, so write the space in CSS). It answers as the browser writes a computed mix: `oklch(…)`, `oklab(…)` or `color(srgb …)`. `readableOn(background, candidates)` picks the candidate with the best contrast.

## Themes

```ts
const night = defineTheme(tokens, 'night', {
  colorScheme: 'dark',
  color: { surface: '#111' },
})
const dusk = defineTheme(tokens, 'dusk', {
  from: night,
  color: { surface: '#223' },
})
```

- A theme applies to any element with `data-theme="<name>"`, and themes nest. You write only the values that change; glyph adds the base's to them, and the theme's CSS repeats the value of every token, changed or not, so the theme looks the same wherever it sits, inside another theme too. A theme that changes four colours of a hundred tokens still writes all hundred. It also sets `color` and `background-color` from `color.text` and `color.surface`, so a nested room shows its own text. To change a few tokens and keep the room around them, use an accent.
- `colorScheme` is `'light'`, `'dark'`, or `'inherit'` (take the scheme of the room around it). Without it, the theme keeps its base's: `from`'s, else the tokens' own `colorScheme`; when neither says, it follows the system.
- `from` builds on another theme of the same tokens: its values, scheme and contrast pairs.
- Any text names a theme (`'modo noche'`).
- **Accents:** `defineAccent(tokens, 'red', { color: { primary: '#b91c1c' } })` is a partial theme, on any element with `data-theme="red"`. It writes only the tokens it changes and every token that points to one of them, at any depth, again with its reference: a custom property is worked out where it is declared, so `ring: 'var(--color-primary)'` on `:root` would keep the old colour unless the accent declares it again. It sets no `color-scheme`, `color` or `background-color`, so inside a dark theme it keeps that theme's surface and text and changes only the accent. Which tokens point to a changed one is read from the tokens' own values, and a theme can break that: `night` may set `ring: '#ff0'`, its own colour. List the themes it may sit in, of the same tokens, as `within: [night, dusk]`: for each one the accent writes, in an `@scope` of that theme, the same tokens worked out from that theme's values, so inside `night` the ring stays yellow, and when listed themes nest the nearest one decides, whatever their order in the sheet. A theme not listed counts as the tokens' own values. Its contrast pairs are measured against the tokens' own values and against each theme in `within`.
- **Themes a person writes:** `themeFrom(tokens, json)` checks a JSON value and gives `{ ok: true, theme }` or `{ ok: false, errors }`. Each error carries `path` (`'color.surface'`), `code` (`'notAColor'`), `data` and an English `message`, so an app can mark the field and say it in its own language. Values are read by each type's grammar, so only what is a colour, a length, a shadow… passes; `var(--token)` of the same type is allowed. A number is as CSS writes it (`1.5`, `.5`, never `1.`), a JSON number must be finite, `;`, `{`, `}`, `<`, `>`, `\` and line breaks (a form feed too) are refused, and a `color-mix()` or math nested more than 32 deep is an error, not a frozen page. `defineTheme` and `defineAccent` run the same checks on code, in the same order, and throw.
- `adoptTheme(theme, { signal })` puts such a theme on the page while the signal lives.
- `resolve(source, { colorScheme: 'dark' })` gives the final values of a theme or of the tokens themselves, with references followed and the side picked, for what the page's CSS doesn't reach: an iframe, a canvas, an email. Without `colorScheme`, it is the scheme the source fixes, else `'light'`. It returns `values`, each token by its property name without `--` (`values['color-surface']`), the `colorScheme` it used, and `.css({ selector })`, which writes them under `:root` or any selector, such as `:host`. A value keeps the notation it was written in (a hex colour stays hex), and a `color-mix()` glyph computes comes out as the browser writes a computed mix, in its own space: `color(srgb 0.877 0.9216 0.9944)`, `oklch(…)` or `oklab(…)`.
- `toHex(color)` writes any colour glyph reads as hex, `#rrggbb`, or `#rrggbbaa` when its alpha is below 1: `toHex(night.values['color-soft'])`, for a contrast table, a design tool or an email. Hex is sRGB, so a colour outside it (a vivid `oklch()`) throws, naming the colour; `toHex(color, { clip: true })` clips each channel to sRGB, as browsers show it.

## Recipes

```ts
button() // 'button button--intent-primary button--size-medium'
button({ intent: 'quiet' }) // 'button button--intent-quiet button--size-medium'
```

```ts
const box = recipe('box', {
  vars: { fill: tokens.color.surface },
  base: (v) => ({ background: v.fill }),
})
const sheet = recipe('sheet', {
  base: () => ({ display: 'grid' }),
  inside: [{ recipe: box, vars: { fill: '#f4f4f4' } }],
})
// .sheet .box { --box-fill: #f4f4f4; }
```

- `vars` are the recipe's own custom properties with their defaults (`--button-bg`). `base` and each part read them as `v.bg`. A recipe with none leaves `vars` out.
- Properties are CSS's own names in kebab-case, quoted: `'align-items': 'center'`, `'border-radius': v.radius`. TS marks `alignItems` as an error that says so, before it runs.
- **A variant only changes vars.** It never writes properties, so it wins over the base without fighting specificity.
- Nest CSS's own selectors anywhere: `'&:hover': { … }`, `'@media (width > 60rem)': { … }`. In a variant, a nested selector is a condition on the root itself (`&:hover`, `&:nth-child(2n)`), written inside `:where()` (`&:where(:hover)`): every variant weighs one class, so of two groups that set the same var the one declared later wins. A selector past the root (`& .icon`) or a pseudo-element (`&::before`, which `:where()` can't hold) throws: what is inside reads the vars by inheritance.
- `when: [{ intent: 'quiet', size: 'small', set: { pad: '0' } }]` changes vars when several values meet.
- `parts: { icon: (v) => ({ … }) }` makes the call return `{ root, icon }`, each part reading the root's vars by inheritance. A part's class is `<recipe>__<part>` (`button__icon`), for markup written by hand. Parts sit above the base, so a part's rule wins over a rule of the base that reaches it (`'& p.card__title'`), whatever that selector weighs. Written into text (`` `${card()}` ``), the result is the root's classes; so no part can be called `root` or `toString`.
- A value may be a number: with `variants: { cols: { 2: {…}, 12: {…} } }`, `grid({ cols: 12 })` and `grid({ cols: '12' })` both give the class `grid--cols-12`.
- `inside: [{ recipe: box, vars: { fill: '#f4f4f4' } }]` sets another recipe's vars where it sits inside this one: `@scope (.sheet) { .box { --box-fill: #f4f4f4; } }`. It wins over the inner recipe's own variants, and when two recipes set the same var on one inside both, the nearer one wins, whatever the order of their sheets. TS checks each var against the inner recipe's; a var it doesn't have, or something that isn't a recipe, throws.
- **A state is a variant group** (`open: { yes: {…}, no: {…} }`), and what is inside reads its vars by inheritance. To change it on an element already on the page, `menu.apply(el, { open: 'yes' })` swaps that group's class for the value's and leaves every other class alone; TS checks the group and the value. A group given `undefined` takes its default, as a call does, and without one loses its class. Every group and value is checked before a class changes, so a mistake leaves the element as it was. It changes only classes, so it runs wherever there is a `classList`.
- **Without the recipe in the script:** `menu.apply` brings the recipe, and with it glyph, into the browser's script. A panel kept in its own file (`menu.panel.ts`) so its bundle carries no glyph changes the state with `applyVariants<typeof menu>(el, 'menu', { open: 'yes' })` from `@nexoamigos/nexo/glyph/apply-variants`, with the recipe imported as a type only (`import type { menu } from './menu'`): TS checks the groups and the values as for `apply`, and the script gains about 0.6 KB minified. For each group given it removes every `menu--<group>-…` class and adds the value's; a group given `undefined` only loses its classes, since without the recipe there is no default to take. At run time it checks only that each group and value can stand in a class (text with no spaces; a value may be a number), before a class changes. Use `apply` where the recipe is already in the script or the choice comes from outside the code (it checks the groups and values when it runs, and knows the defaults); use `applyVariants` in a panel's own file. A group can't be named another group's name and a dash (`tone` and `tone-dark`): `recipe` throws, since changing `tone` here would take `tone-dark`'s classes too.
- TS checks every var, group, value and property name. A typo is an error before it runs. A group can't be called `set` (`when` keeps it), and a recipe's name, which starts every class, can't start with a digit or with `-` and a digit (`.3d` is no selector the browser reads).
- Inside `glyph.recipes` every recipe writes four sublayers, lowest first: `base, parts, variants, inside`.
- **Two recipes on one element** share the same layers (`glyph.recipes` and its sublayers), so where both set the same property, the sheet the page has later wins. omino writes page-wide sheets in the order it first meets them while rendering, so that order is no contract: when one recipe adjusts another, write it as a condition on the other's class in its base (`'&.button': { 'box-shadow': … }`), which weighs more.
- **Keyframes** don't go in a recipe: write them in a sheet of your own, `{ name: 'app.motion', css: '@keyframes rise { … }' }`, listed in the same `styles` list, and name them in the recipe (`animation: 'rise 300ms ease-out'`). For when a CSS animation is enough and when to reach for theater, see theater's README.
- In development, `checkRecipes({ signal })` from `glyph/client` warns once for a recipe that is used but listed in no `styles` list.

## Fonts

```ts
const fonts = defineFonts({
  body: {
    family: 'Inter',
    files: [{ src: '/fonts/inter.woff2', weight: '100 900' }],
    fallback: 'sans-serif',
    metrics: { local: 'Arial', sizeAdjust: 1.07, ascent: 0.9, descent: 0.22 },
  },
})
const tokens = defineTokens({ font: { body: fonts.body.stack } }) // '"Inter", "Inter fallback", sans-serif'
```

- Each of `files` is one `@font-face`: `src` (your file's path or URL), and optionally `weight` (`400`, or `'100 900'` for a variable font; each number from 1 to 1000) and `style` (`'normal'`, `'italic'` or `'oblique'`). An italic in its own file is another entry: `{ src: '/fonts/inter-italic.woff2', weight: '100 900', style: 'italic' }`. `display` (`font-display`) is `'swap'` unless given.
- `fonts` is the sheet of `@font-face` rules. With `metrics`, it adds a fallback face from a font on the device, sized to match, so the page doesn't move when the font arrives, and `stack` names it (`"Inter", "Inter fallback", sans-serif`). Without `metrics` there is no such face: `stack` is the font and your `fallback` (`"Inter", sans-serif`).
- `preloadFont(fonts.body)` gives the `<link rel="preload">` HTML for the head (in omino: `raw(…)`), for one file: the one that draws 400 normal, what body text shows; `preloadFont(fonts.body, { weight: 700, style: 'italic' })` for another face. A file without a weight draws any, a range the weights inside it; no file that draws the face asked throws. Only one, since every preload competes with the page's first image and CSS: the faces shown lower load when the text asks for them.
- `measureFont(fonts.body)` (development, in the browser) prints the `metrics` line to copy.
- `loadFont({ family, files: [{ src }] }, { signal })` loads a font a person brings (a URL or its bytes) and gives its `@font-face` text for an iframe. In a worker it adds the font to the worker's own fonts (`self.fonts`), where text drawn on an `OffscreenCanvas` finds it. The person's `weight`, `style` and `display` pass `defineFonts`' checks first, since they go into that CSS as they are. A file that doesn't load rejects naming it and quoting the browser: browsers give the same error for a missing file and a file that isn't a font, so the message says what to check for each. The `Sheet` type it gives can be imported from its piece.
- `defineFonts` takes `style` as `normal`, `italic` or `oblique` and `display` as `auto`, `block`, `swap`, `fallback` or `optional`; anything else throws.

## Reset, base and the cascade

- `reset` is a small reset. `base(tokens)` styles text, links, forms (a file input's button too, as the other buttons) and tables from your tokens, with no classes. Both are optional.
- `elements('app', 'h1 { font-size: 2.5rem; }')` is a sheet of your own element styles in `glyph.elements`: it always wins over glyph's `base`, and a recipe's class always wins over it, whichever sheet the page meets first. Its `css` is written as it is; the name keeps two such sheets apart.
- `base` reads `color.text`, `color.surface`, `color.primary`, `color['on-primary']`, `color.border`, `font.body` and `font.mono`. TS asks for them; tokens without one of them throw at setup, naming each that is missing. Tokens of other names need a base of your own.
- glyph's CSS lives in layers, written once at the top of every sheet: `glyph.reset, glyph.base, glyph.elements, glyph.tokens, glyph.themes, glyph.recipes`. **Your own CSS, outside any layer, always wins**, whatever its specificity.

## DTCG

`writeDtcg(palette, tokens)` gives `{ tokens, resolver? }` as DTCG 2025.10 JSON, for Figma, Style Dictionary and other tools; `{ light, dark }` colours also go into a resolver. `readDtcg(json)` reads such a file back into tokens. What one side can't express (`1em`, `steps()`, `$extends`, a gradient) is an error that names it.

- Token objects that share a group, a palette's `color` and the meanings' `color`, write one DTCG group, so a reference between them always finds its token. The same token in two of the objects is an error naming both.
- A colour sRGB shows is written in `srgb` with its 6-digit `hex`. A colour outside sRGB (a vivid `oklch()`) keeps its own space, `oklch` or `oklab`, without a `hex`: a hex would be another, clipped colour. `readDtcg` reads either back. Reading, a colour comes from its `colorSpace` and `components`, which a `hex` only stands in for: a Figma `oklch` with a `hex` beside it reads as that `oklch`, not as the clipped hex. The `hex` is read where glyph doesn't know the space, and where it is the same sRGB colour as the components to the byte (then it is kept as written).
- Weights are numbers from 1 to 1000; a shadow is two to four lengths and a colour per layer.
- The resolver `writeDtcg` writes says `version: '2025.10'`, the Resolver Module of DTCG 2025.10; `readDtcg` takes that and the date older drafts wrote, `'2025-10-01'`, and any other version is an error. `readDtcg` reads a resolver in its `resolutionOrder`: each set or context overrides what came before, in light and in dark, so a set after the modifier wins in both. A source may point to a set. glyph holds one modifier, with only `light` and `dark` contexts; another modifier, another context, an empty order, a value that isn't an object in a group, two paths that make one name (`blue-500` and `blue.500`) and an alpha outside 0–1 are errors.

## Why it works this way

- **Plain CSS you can read.** Classes are sentences (`button button--size-small`), variables follow one rule (`--color-primary`, `--button-bg`), and nothing is hashed. Anyone can override from a stylesheet without JS. Utility classes in markup, and recipes that make one generated class per variant, were set aside: the first needs a scanner and a large vocabulary, the second fights specificity.
- **Variants change variables, not properties** (daisyUI's mechanism). A variant can't lose to the base, and each component's look stays in one recipe you build yourself. glyph ships no components of its own.
- **Layers, with yours outside.** Overrides never depend on load order or `!important`.
- **Your element styles get a layer of their own**, between glyph's base and the tokens (as Tailwind's `@layer base`): they beat the defaults and lose to components, by layer, not by load order.
- **A theme repeats everything; an accent writes only what moves** (as Radix's nested accent colours). A theme must look the same wherever it sits, so it carries every value; an accent must keep the room around it, so it carries only its changes and the tokens that read them.
- **Nothing happens on import.** A sheet reaches the page only where a `styles` list names it, so where every rule comes from is visible. Registering CSS on import, or scanning code at build time, would hide that.
- **Light and dark are `light-dark()` + `color-scheme`, not two themes.** Each colour is written once, and native controls follow.
- **Contrast is checked from explicit pairs.** No naming convention guesses which colours meet. Mistakes in code throw; mistakes in a person's JSON come back as errors to show.
- **One source for each name.** A font's family goes into a token through `stack`, and themes are built on the same tokens object, so names can't drift apart.
