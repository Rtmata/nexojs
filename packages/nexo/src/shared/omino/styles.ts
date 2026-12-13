import { nameFromText } from '../markup/name-from-text'
import { COMPONENT_STYLE, PAGE_SHEET } from '../markup/vocabulary'
import { OminoElement, Fragment, Scoped, type Child } from './element'
import { isHole } from './hole'
import { escapeHtml } from './html'

/**
 * How a component's styles reach only its own markup:
 * `scope` (the default) with the platform's `@scope`; `shadow` in a shadow
 * root; `none` global, as written.
 */
export type Encapsulation = 'scope' | 'shadow' | 'none'

/** The root of a component with styles carries its scope's name. */
export const SCOPE_ATTRIBUTE = 'data-scope'

/**
 * CSS as a plain string; the tag is there for editors to highlight it. The
 * text is taken as written (`strings.raw`), so CSS escapes stay CSS's own:
 * `content: "\201C"` keeps its backslash, as in a stylesheet.
 *
 *   static styles = [css`:scope { padding: 1rem } h2 { margin: 0 }`]
 */
export function css(
  strings: TemplateStringsArray,
  ...values: (string | number)[]
): string {
  return strings.raw.reduce(
    (text, part, i) => text + String(values[i - 1]) + part,
  )
}

/** A component's own CSS, its name and encapsulation. */
export interface ComponentStyles {
  /**
   * Made from the CSS and the encapsulation (`omino-scope-1x2y3z`), so the
   * server and the browser name it alike: a build that minifies the client
   * renames classes, and two of them may end up both called `e`.
   */
  name: string
  /** The class's name, for error messages only. */
  component: string
  css: string
  encapsulation: Encapsulation
}

/**
 * A page-wide sheet in a `styles` list: any value with a name and its CSS
 * (glyph's tokens, themes, recipes). omino puts it once per page as
 * it is, with no scope: it brings its own classes and layers.
 */
export interface PageSheet {
  readonly name: string
  readonly css: string
  /**
   * In the browser, taken out of the document once the last component
   * listing it ends (`withRules`: its rules belong to the markup it wraps,
   * and a value that changes would otherwise leave a sheet behind for each).
   */
  readonly whileUsed?: boolean
}

/** What a component's `styles` list holds, split: its own CSS, and the page-wide sheets. */
export interface ListedStyles {
  readonly own?: ComponentStyles
  readonly sheets: readonly PageSheet[]
}

interface StyledClass {
  name: string
  styles?: unknown
  encapsulation?: Encapsulation
}

/** Each class's list, read and checked once: the result depends only on the class. */
const stylesByClass = new WeakMap<
  object,
  { listed: ListedStyles | undefined }
>()

/**
 * The list read: strings are the component's own CSS, joined in order;
 * `{ name, css }` values are page-wide sheets.
 *
 *   static styles = [tokens, button, css`:scope { display: grid }`]
 */
export function stylesOf(type: unknown): ListedStyles | undefined {
  const cached = stylesByClass.get(type as object)
  if (cached) return cached.listed
  const listed = readStyles(type)
  stylesByClass.set(type as object, { listed })
  return listed
}

function readStyles(type: unknown): ListedStyles | undefined {
  const { name, styles, encapsulation = 'scope' } = type as StyledClass
  if (styles === undefined) return undefined
  const { texts, sheets } = split(listOf(name, styles))
  if (sheets.length > 0 && encapsulation === 'shadow')
    throw sheetsInShadow(name)
  const css = texts.join('\n')
  ensureClosed(name, [css, ...sheets.map((s) => s.css)])
  if (texts.length === 0) return { sheets }
  const scope = nameFromText(`omino-${encapsulation}`, css)
  return { own: { name: scope, component: name, css, encapsulation }, sheets }
}

/** The component's own CSS texts, and the page-wide sheets, in their order. */
function split(items: (string | PageSheet)[]) {
  return {
    texts: items.filter((item) => typeof item === 'string'),
    sheets: items.filter((item) => typeof item !== 'string'),
  }
}

function ensureClosed(name: string, texts: readonly string[]): void {
  for (const text of texts) ensureNoClosingTag(name, text)
}

/** Every item a string or a `{ name, css }`, or an error that says what was given. */
function listOf(name: string, styles: unknown): (string | PageSheet)[] {
  if (!Array.isArray(styles))
    throw new Error(
      `omino: ${name}.styles is a list: static styles = [css\`…\`], with any sheets beside it`,
    )
  for (const item of styles) if (!isStyle(item)) throw notAStyle(name, item)
  return styles as (string | PageSheet)[]
}

function isStyle(item: unknown): item is string | PageSheet {
  if (typeof item === 'string') return true
  const sheet = item as PageSheet | null
  return typeof sheet?.name === 'string' && typeof sheet.css === 'string'
}

function notAStyle(name: string, item: unknown): Error {
  return new Error(
    `omino: ${name}.styles holds ${typeof item === 'object' ? JSON.stringify(item) : String(item)}; each item is CSS text or a sheet with a name and its css`,
  )
}

/** Page-wide sheets don't reach into a shadow root: a recipe's classes wouldn't apply inside. */
function sheetsInShadow(name: string): Error {
  return new Error(
    `omino: ${name} lists page-wide sheets but has encapsulation 'shadow'; they reach the document only, not a shadow root. Use 'scope', or ask for shadow support`,
  )
}

/**
 * The CSS as it goes into the page: inside `@scope`, from this component's
 * root to the next component's (`to`), so it never leaks into children.
 * Bare selectors add no specificity there (MDN).
 */
export function pageCss(styles: ComponentStyles): string {
  if (styles.encapsulation === 'none') return styles.css
  const root = `[${SCOPE_ATTRIBUTE}="${styles.name}"]`
  return `@scope (${root}) to ([${SCOPE_ATTRIBUTE}]) {\n${styles.css}\n}`
}

/** The template's tree, its root marked as this component's (`scope`) or hosting a shadow root (`shadow`, its `<style>` with the page's `nonce` on the server). */
export function styledTree(
  tree: Child,
  styles: ComponentStyles,
  nonce?: string,
): Child {
  if (styles.encapsulation === 'none') return tree
  if (styles.encapsulation === 'shadow') return shadowHost(tree, styles, nonce)
  return stamp(tree, styles)
}

/**
 * Every top-level element gets `data-scope`; fragments and lists are
 * looked through. A top-level component renders markup of its own, out of
 * this component's reach, and so do a value that can change and the
 * children passed in: the CSS would match nothing, so they are errors.
 */
function stamp(tree: Child, styles: ComponentStyles): Child {
  const { component } = styles
  if (Array.isArray(tree)) return tree.map((child) => stamp(child, styles))
  if (isHole(tree))
    throw new Error(
      `omino: ${component} has styles, but its template's root is a value that can change, which gets no ${SCOPE_ATTRIBUTE}: wrap it in an element`,
    )
  if (tree instanceof Scoped)
    throw new Error(
      `omino: ${component} has styles, but its template's root is its children, which get no ${SCOPE_ATTRIBUTE}: wrap them in an element`,
    )
  if (!(tree instanceof OminoElement)) return tree
  if (tree.type === Fragment)
    return new OminoElement(Fragment, {
      ...tree.props,
      children: stamp(tree.props.children as Child, styles),
    })
  if (typeof tree.type !== 'string') {
    const root = (tree.type as { name: string }).name
    throw new Error(
      `omino: ${component} has styles, but its template's root is the component ${root}, which gets no ${SCOPE_ATTRIBUTE}: put the styles on ${root}, or wrap the root in an element`,
    )
  }
  return new OminoElement(tree.type, {
    ...tree.props,
    [SCOPE_ATTRIBUTE]: styles.name,
  })
}

/**
 * `shadow`: the template's one root element hosts a shadow root holding its
 * children and the styles (declarative shadow DOM on the server).
 */
function shadowHost(
  tree: Child,
  styles: ComponentStyles,
  nonce: string | undefined,
): Child {
  if (!(tree instanceof OminoElement) || typeof tree.type !== 'string')
    throw new Error(
      `omino: ${styles.component} has encapsulation 'shadow': its template must return one element, the shadow root's host`,
    )
  const { children, ...props } = tree.props
  return new OminoElement(tree.type, {
    ...props,
    children: new ShadowContent(children as Child, styles, nonce),
  })
}

/** A shadow root as the server writes it (its `<style>` with the page's nonce, when given), and as the client builds it. */
export class ShadowContent extends OminoElement {
  constructor(
    readonly content: Child,
    readonly styles: ComponentStyles,
    nonce?: string,
  ) {
    super('template', {
      shadowrootmode: 'open',
      children: [
        new OminoElement('style', { nonce, children: styles.css }),
        content,
      ],
    })
  }
}

/** A `</style>` inside would end the element early. */
function ensureNoClosingTag(name: string, css: string): void {
  if (!/<\/style/i.test(css)) return
  throw new Error(
    `omino: ${name}.styles contains "</style", which would end the <style> early`,
  )
}

/**
 * The page's sheets on the server: each component's CSS once, into `<head>`,
 * or in front when there's none (a segment), each `<style>` with the
 * page's `nonce` when it has one (`render(page, { nonce: ctx.nonce })`),
 * so a Content Security Policy that names it lets them in.
 */
export class PageSheets {
  private readonly sheets = new Map<string, ComponentStyles>()
  private readonly pageWide = new Map<string, PageSheet>()

  constructor(readonly nonce?: string) {}

  add(styles: ComponentStyles): void {
    const known = this.sheets.get(styles.name)
    if (known && known.css !== styles.css) throw sameScope(styles)
    this.sheets.set(styles.name, styles)
  }

  /** Once per page by name; one name with two different CSS is an error. */
  addPageWide(sheet: PageSheet): void {
    const known = this.pageWide.get(sheet.name)
    if (known && known.css !== sheet.css) throw samePageSheet(sheet.name)
    this.pageWide.set(sheet.name, sheet)
  }

  into(html: string): string {
    if (this.sheets.size === 0 && this.pageWide.size === 0) return html
    const at = html.search(/<\/head>/i)
    if (at < 0) return this.html() + html
    return html.slice(0, at) + this.html() + html.slice(at)
  }

  /** The page-wide sheets first: a component's own CSS is unlayered and wins anyway. */
  private html(): string {
    const nonce =
      this.nonce === undefined ? '' : ` nonce="${escapeHtml(this.nonce)}"`
    const pageWide = [...this.pageWide.values()].map(
      (sheet) =>
        `<style${nonce} ${PAGE_SHEET}="${escapeHtml(sheet.name)}">${sheet.css}</style>`,
    )
    const own = [...this.sheets.values()].map(
      (styles) =>
        `<style${nonce} ${COMPONENT_STYLE}="${escapeHtml(styles.name)}">${pageCss(styles)}</style>`,
    )
    return [...pageWide, ...own].join('')
  }
}

export function samePageSheet(name: string): Error {
  return new Error(
    `omino: two sheets named "${name}" have different CSS; a page holds one per name, so give one another name`,
  )
}

/** Two different CSS texts hashed to one name: about once in four billion, but never silent. */
export function sameScope(styles: ComponentStyles): Error {
  return new Error(
    `omino: ${styles.component}'s styles got the scope name "${styles.name}", which other styles already have (two CSS texts with one hash). Change either a little, a comment will do`,
  )
}
