import { Attributes } from './attributes'
import {
  isComponentClass,
  isSlotClass,
  notAComponent,
  type ComponentClass,
} from './component'
import {
  OminoElement,
  Fragment,
  Scoped,
  type Child,
  type Scope,
} from './element'
import { assertTag, escapeHtml, RAW_TEXT_ELEMENTS, VOID_ELEMENTS } from './html'
import { isNothing, rawOf, textOf } from './leaf'
import { RawText } from './raw-text'
import type { RenderContext } from './render'
import type { SegmentPicker } from './segment'
import { For } from './for'
import { isHole, readOnce } from './hole'
import {
  childrenOf,
  componentProps,
  isSkipped,
  SlotResolver,
  type Placed,
} from './slots'
import {
  PageSheets,
  stylesOf,
  styledTree,
  type ComponentStyles,
} from './styles'

/** What a renderer shares with the ones it makes for parts of the page, and what changes there. */
interface RendererOptions {
  slots?: SlotResolver
  /**
   * Inside <svg> or <math>, the browser reads XML rules: <style> and
   * <script> there are no raw text, so their text is escaped like any.
   */
  foreign?: boolean
  /** Set by `render(page, { only })`: collects the segments asked for. */
  picker?: SegmentPicker
  /** The page's component styles, each once. */
  sheets?: PageSheets
  /** Inside a `<select bind:value>`: the values whose `<option>` shows selected. */
  selected?: readonly string[]
}

/**
 * Turns one page's tree into HTML text, one method per kind of node. One
 * renderer per page: it holds the page's context, the same for every
 * component.
 */
export class Renderer {
  private readonly attributes = new Attributes()
  private readonly rawText: RawText
  private readonly slots: SlotResolver
  private readonly foreign: boolean
  private readonly picker: SegmentPicker | undefined
  readonly sheets: PageSheets
  private readonly selected: readonly string[] | undefined
  /** The renderers for inside <svg>/<math> and back out, made the first time needed. */
  private foreignRenderer: Renderer | undefined
  private htmlRenderer: Renderer | undefined

  constructor(
    private readonly context: RenderContext,
    options: RendererOptions = {},
  ) {
    this.slots = options.slots ?? new SlotResolver()
    this.foreign = options.foreign ?? false
    this.picker = options.picker
    this.sheets = options.sheets ?? new PageSheets()
    this.selected = options.selected
    this.rawText = new RawText(this.slots)
  }

  /** The page's HTML. */
  async page(tree: Child): Promise<string> {
    return this.child(tree, { children: undefined })
  }

  /** Leaves answer at once; only elements and lists may wait. */
  private child(child: Child, scope: Scope): string | Promise<string> {
    if (isHole(child)) return this.child(readOnce(child) as Child, scope) // the server reads a hole once
    const html = leafHtml(child)
    return html ?? this.branch(child, scope)
  }

  private branch(child: Child, scope: Scope): string | Promise<string> {
    // `this.props.children` rendered directly is the default slot.
    if (child instanceof Scoped)
      return this.all(this.slots.flatten(child, scope))
    if (Array.isArray(child))
      return this.all(child.map((c) => ({ child: c, scope })))
    if (child instanceof OminoElement) return this.element(child, scope)
    throw new Error(
      `omino: can't render ${Object.prototype.toString.call(child)}. Children are text, numbers, elements, raw() or lists of them; turn other values into text first`,
    )
  }

  /**
   * Siblings render concurrently, so async components load in parallel.
   * Each one is awaited as a promise, so one failing at once still lets
   * `Promise.all` see (and handle) the others failing later.
   */
  private async all(items: readonly Placed[]): Promise<string> {
    const parts = await Promise.all(
      items.map(async ({ child, scope }) => this.child(child, scope)),
    )
    return parts.join('')
  }

  private element(
    element: OminoElement,
    scope: Scope,
  ): Promise<string> | string {
    if (isSkipped(element)) return ''
    const { type, props } = element
    if (type === Fragment) return this.child(props.children as Child, scope)
    if (type === For)
      return this.child(new For(props as never).template(), scope)
    if (isSlotClass(type)) return this.slot(type, props, scope)
    if (typeof type === 'string') return this.tag(type, props, scope)
    if (isComponentClass(type)) return this.component(type, props, scope)
    throw notAComponent(type)
  }

  private async tag(
    tag: string,
    props: Record<string, unknown>,
    scope: Scope,
  ): Promise<string> {
    assertTag(tag)
    const { children, if: _if, ...rest } = props
    const name = tag.toLowerCase() // HTML tag names ignore case: <BR> is <br>
    // bind:value, as it starts: a <textarea> shows it as its text, a <select> marks the options it names (the browser binds it once it mounts)
    const bound = 'bind:value' in rest
    const boundValue = bound ? readOnce(rest['bind:value']) : undefined
    const shownChildren =
      name === 'textarea' && bound
        ? String(boundValue ?? '')
        : (children as Child)
    const selectedValues = name === 'option' ? this.selected : undefined
    const optionValue = selectedValues
      ? optionValueOf(rest.value, children)
      : undefined
    const attributes =
      selectedValues && optionValue !== undefined
        ? { ...rest, selected: selectedValues.includes(optionValue) }
        : rest
    const open = `<${tag}${this.attributes.render(tag, attributes)}>`
    const items = () => this.slots.flatten(children as Child, scope)
    if (VOID_ELEMENTS.has(name)) return this.voidTag(tag, open, items())
    if (RAW_TEXT_ELEMENTS.has(name) && !this.foreign)
      return this.rawTag(tag, open, rest, items())
    const renderer =
      name === 'select' && bound
        ? this.sharing({ selected: textsOf(boundValue) })
        : this.inside(name)
    const inner = await renderer.child(shownChildren, scope)
    return open + keepFirstNewline(name, inner) + `</${tag}>`
  }

  /** <script> or <style>: their text written by its own rules. */
  private rawTag(
    tag: string,
    open: string,
    props: Record<string, unknown>,
    items: readonly Placed[],
  ): string {
    const name = tag.toLowerCase() as 'script' | 'style'
    return open + this.rawText.render(name, props, items) + `</${tag}>`
  }

  /** Who renders an element's children: crossing into or out of <svg>/<math> changes the rules. */
  private inside(name: string): Renderer {
    if (name === 'foreignobject' && this.foreign)
      return (this.htmlRenderer ??= this.sharing({ foreign: false }))
    if (!FOREIGN_ROOTS.has(name) || this.foreign) return this
    return (this.foreignRenderer ??= this.sharing({ foreign: true }))
  }

  /** A renderer for a part of this page: the same slots, segments and sheets, with these changes. */
  private sharing(changes: RendererOptions): Renderer {
    const { slots, foreign, picker, sheets } = this
    return new Renderer(this.context, {
      slots,
      foreign,
      picker,
      sheets,
      ...changes,
    })
  }

  /** Children that render nothing (`null`, `false`, `''`, `[]`) are fine. */
  private voidTag(tag: string, open: string, items: readonly Placed[]): string {
    if (items.length === 0) return open
    throw new Error(
      `omino: <${tag}> can't have children: HTML has no closing tag for it. Put the content next to it instead`,
    )
  }

  private async component(
    type: ComponentClass,
    props: Record<string, unknown>,
    scope: Scope,
  ) {
    const instance = new type(componentProps(props, scope))
    const own = this.keepSheets(type) // before the template waits: the head's order is the tree's, not which template finishes first
    const made = await instance.template(this.context, SERVER_RUN)
    const tree = own ? styledTree(made, own, this.sheets.nonce) : made // its root marked as this component's
    const html = await this.child(tree, {
      children: childrenOf(instance.props),
    })
    this.picker?.offer(instance, html)
    return html
  }

  /** The component's CSS kept for the page's head; its own styles returned, to mark its root with. */
  private keepSheets(type: ComponentClass): ComponentStyles | undefined {
    const listed = stylesOf(type)
    if (!listed) return undefined
    for (const sheet of listed.sheets) this.sheets.addPageWide(sheet)
    const { own } = listed
    if (own && own.encapsulation !== 'shadow') this.sheets.add(own)
    return own
  }

  /** A <Slot> (or a subclass of it, defaults included) shows what its scope gives it. */
  private slot(
    type: ComponentClass,
    props: Record<string, unknown>,
    scope: Scope,
  ) {
    const { children, if: _if, ...rest } = props
    const own = new type({ ...rest, children }).props as Record<string, unknown>
    return this.all(this.slots.content(own, scope))
  }
}

/** The server renders once: a component's lifetime never ends there. */
const SERVER_RUN = { signal: new AbortController().signal }

/** Where a browser takes over XML rules for the elements inside. */
const FOREIGN_ROOTS = new Set(['svg', 'math'])

/** Elements whose first newline the HTML parser drops: one more keeps the author's. */
const NEWLINE_EATERS = new Set(['pre', 'textarea', 'listing'])

/** An `<option>`'s value as the browser reads it: its `value`, else its text when written as is (`<option>M</option>`), spaces collapsed; `undefined` when the text only comes out of rendering (a component, an expression). */
function optionValueOf(value: unknown, children: unknown): string | undefined {
  if (value !== undefined) return String(readOnce(value))
  if (typeof children !== 'string' && typeof children !== 'number')
    return undefined
  return String(children)
    .split(/[\t\n\f\r ]+/)
    .filter(Boolean)
    .join(' ')
}

/** A bound select's value as the texts its options are compared with: a list (`multiple`), one value, or none. */
function textsOf(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String)
  return value == null ? [] : [String(value)]
}

function keepFirstNewline(name: string, inner: string): string {
  return NEWLINE_EATERS.has(name) && inner.startsWith('\n')
    ? '\n' + inner
    : inner
}

/** The HTML of a leaf: nothing, escaped text, or `raw()` as is. */
function leafHtml(child: Child): string | undefined {
  if (isNothing(child)) return ''
  const text = textOf(child)
  return text !== undefined ? escapeHtml(text) : rawOf(child)
}
