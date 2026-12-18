import { emit, panel } from '../panel'
import { Expansion, Nested } from './expand'
import { Marks } from './marks'
import { collapsed } from './options'
import { Typeahead } from './typeahead'

declare global {
  interface GlobalEventHandlersEventMap {
    /** A parent opened or closed. */
    'tree:toggle': CustomEvent<{ id: string; expanded: boolean }>
    /** An item selected: its `data-value`, else its own label. */
    'tree:select': CustomEvent<{ id: string; value: string }>
  }
}

/**
 * Tree (WAI-ARIA APG Tree View) on plain nested lists: without JS
 * it's an outline with everything shown. As APG's examples, the treeitem
 * is the `<li>`, or the link that starts it (then the `<li>` is `none`);
 * a list inside an item is its `group`.
 *
 *   <ul data-panel="tree" aria-label="Contents">
 *     <li>Part I
 *       <ul><li><a href="#c1">Chapter 1</a></li><li><a href="#c2">Chapter 2</a></li></ul>
 *     </li>
 *   </ul>
 *
 * Parents get `aria-expanded` (closed unless written `aria-expanded="true"`)
 * and their groups hide while closed. One tab stop; ↑ ↓ between visible
 * items, → opens or goes to the first child, ← closes or goes to the
 * parent, Home / End, `*` opens every sibling, typeahead. Enter on a link
 * follows it (the platform's click); on another item, Enter, Space or a
 * click selects it (`aria-selected`, one at a time). A click on a
 * parent's own line toggles it, a link too (it also follows its href), so
 * a pointer reaches every child. An item's label is its own content
 * without its group (`<span>Part I</span>` counts). `tree:toggle` carries
 * `{ id, expanded }`, `tree:select` `{ id, value }` (`data-value`, else
 * the label).
 */
export const tree = panel({
  connect: (el, _params, { signal }) => new Tree(el as HTMLElement, signal),
})

class Tree {
  private readonly marks = new Marks()
  private readonly nodes: Nested<HTMLElement>
  private readonly expansion: Expansion<HTMLElement>
  private readonly typeahead: Typeahead

  constructor(
    private readonly root: HTMLElement,
    signal: AbortSignal,
  ) {
    this.nodes = new Nested(root, itemOf)
    this.typeahead = new Typeahead(signal, typeaheadLabel)
    this.prepare()
    this.expansion = new Expansion(this.nodes, this.marks, (node) =>
      node.closest('li')!,
    )
    this.settle(this.start())
    this.listen(signal)
    signal.addEventListener('abort', () => this.marks.restore(), { once: true })
  }

  private prepare(): void {
    this.marks.set(this.root, 'role', 'tree')
    for (const list of this.root.querySelectorAll('ul, ol'))
      this.marks.set(list, 'role', 'group')
    for (const li of this.root.querySelectorAll('li')) this.prepareItem(li)
  }

  private prepareItem(li: HTMLLIElement): void {
    const item = itemOf(li)
    this.marks.set(item, 'role', 'treeitem')
    if (item !== li) this.marks.set(li, 'role', 'none')
    this.marks.set(item, 'tabindex', '-1')
  }

  /** The tab stop to start on: the current page, else the selected item, else the first. */
  private start(): HTMLElement | undefined {
    const items = this.expansion.visible()
    return (
      items.find((i) => i.hasAttribute('aria-current')) ??
      items.find(isSelected) ??
      items[0]
    )
  }

  private settle(current: HTMLElement | undefined): void {
    for (const item of this.nodes.all())
      item.tabIndex = item === current ? 0 : -1
  }

  private listen(signal: AbortSignal): void {
    const on = { signal }
    this.root.addEventListener('keydown', (e) => this.key(e), on)
    this.root.addEventListener('click', (e) => this.clicked(e), on)
    this.root.addEventListener('focusin', (e) => this.focused(e), on)
  }

  /** Focus on an item: the tab stop; on something else inside (a button beside a link): nothing moves. */
  private focused(event: FocusEvent): void {
    const item = this.itemAround(event.target as Element)
    if (item) this.settle(item)
  }

  private itemAround(target: Element): HTMLElement | undefined {
    const item = target.closest<HTMLElement>('[role=treeitem]')
    return item && this.root.contains(item) ? item : undefined
  }

  private key(event: KeyboardEvent): void {
    const item = this.itemAround(event.target as Element)
    if (!item || event.altKey || event.ctrlKey || event.metaKey) return
    if (this.actOn(item, event.key)) event.preventDefault()
  }

  /** One key on one item (APG Tree View); says whether it was the tree's. */
  private actOn(item: HTMLElement, key: string): boolean {
    const visible = this.expansion.visible()

    // ↑ ↓: the visible item before or after
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      const by = key === 'ArrowDown' ? 1 : -1
      return this.go(visible[visible.indexOf(item) + by])
    }

    // →: a closed parent opens; an open one hands focus to its first child; a leaf does nothing
    if (key === 'ArrowRight') {
      if (!this.expansion.isParent(item)) return false
      return this.setOpen(item, true) || this.go(this.nodes.children(item)[0])
    }

    // ←: an open parent closes; anything else goes up to its parent
    if (key === 'ArrowLeft')
      return this.setOpen(item, false) || this.go(this.nodes.parent(item))

    // Home / End
    if (key === 'Home') return this.go(visible[0])
    if (key === 'End') return this.go(visible.at(-1))

    // *: every sibling opens (the parent's children, or the root items)
    if (key === '*') {
      const parent = this.nodes.parent(item)
      const siblings = parent
        ? this.nodes.children(parent)
        : this.nodes.all().filter((i) => !this.nodes.parent(i))
      for (const sibling of siblings) this.setOpen(sibling, true)
      return true
    }

    // Enter / Space select; on a link, Enter is the link's
    if (key === 'Enter' || key === ' ')
      return item instanceof HTMLAnchorElement ? false : this.select(item)

    // Typeahead
    return this.go(this.typeahead.find(key, visible, item))
  }

  /** A click on an item: a parent's own line toggles it; anything else selects (links navigate on their own). */
  private clicked(event: MouseEvent): void {
    const item = this.itemAround(event.target as Element)
    if (!item) return
    if (this.togglesByClick(item, event.target as Element)) this.toggle(item)
    else if (!(item instanceof HTMLAnchorElement)) this.select(item)
  }

  /** A click on a parent item's own line (not inside its group) opens or closes it, a link's too. */
  private togglesByClick(item: HTMLElement, target: Element): boolean {
    const ownLine = target.closest('li') === item.closest('li')
    return ownLine && this.expansion.isParent(item)
  }

  private go(item: HTMLElement | undefined): boolean {
    if (!item) return false
    this.settle(item)
    item.focus()
    return true
  }

  private setOpen(item: HTMLElement, open: boolean): boolean {
    const changed = open
      ? this.expansion.open(item)
      : this.expansion.close(item)
    if (changed) emit(this.root, 'tree:toggle', { id: item.id, expanded: open })
    return changed
  }

  private toggle(item: HTMLElement): boolean {
    return this.setOpen(item, !this.expansion.isOpen(item))
  }

  /** Single selection: this item and no other; `tree:select` when it changed. */
  private select(item: HTMLElement): boolean {
    if (isSelected(item)) return true
    for (const other of this.nodes.all())
      this.marks.set(other, 'aria-selected', String(other === item))
    const value =
      item.getAttribute('data-value') ??
      (ownLabel(item) || item.textContent!.trim())
    emit(this.root, 'tree:select', { id: item.id, value })
    return true
  }
}

/** The treeitem of a list item: the link that starts it (APG's navigation tree), else the item. */
function itemOf(li: HTMLLIElement): HTMLElement {
  const first = li.firstElementChild
  return first instanceof HTMLAnchorElement && first.hasAttribute('href')
    ? first
    : li
}

/** For typeahead: an item's own label, lower case. */
function typeaheadLabel(item: Element): string {
  return ownLabel(item as HTMLElement).toLowerCase()
}

/** An item's own label: all it holds but its group (`<span>Part I</span>`, `<em>Ys</em> II`), whitespace collapsed. */
function ownLabel(item: HTMLElement): string {
  const own = [...item.childNodes].filter(
    (n) => !(n instanceof HTMLUListElement || n instanceof HTMLOListElement),
  )
  return collapsed(own.map((n) => n.textContent).join(''))
}

function isSelected(item: Element): boolean {
  return item.getAttribute('aria-selected') === 'true'
}
