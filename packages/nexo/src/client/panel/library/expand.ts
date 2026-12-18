import type { Marks } from './marks'

/**
 * Expanding and collapsing nodes of a hierarchy, shared by grid's
 * treegrid rows and tree: `aria-expanded` on parents only, descendants of
 * a collapsed node hidden, `aria-level` kept. Which nodes are children is
 * the hierarchy's business (`Leveled`: flat nodes in document order, a
 * child is what follows with a deeper level).
 */
export interface Hierarchy<N extends HTMLElement> {
  all(): N[]
  children(node: N): N[]
}

export class Expansion<N extends HTMLElement> {
  readonly #tree: Hierarchy<N>
  readonly #marks: Marks
  readonly #shell: (node: N) => HTMLElement

  /**
   * `shell(node)` is what hides with the node: the node itself (a row), or
   * the list item around a link that is the treeitem (tree).
   */
  constructor(
    tree: Hierarchy<N>,
    marks: Marks,
    shell: (node: N) => HTMLElement = (node) => node,
  ) {
    this.#tree = tree
    this.#marks = marks
    this.#shell = shell
    for (const node of tree.all()) this.#prepare(node)
  }

  /** Parents say whether they're open (closed unless the author said otherwise); the rest stay hidden. */
  #prepare(node: N): void {
    if (!this.isParent(node)) return
    this.#marks.default(node, 'aria-expanded', 'false')
    if (!this.isOpen(node))
      for (const child of this.#tree.children(node)) this.#hide(child)
  }

  isParent(node: N): boolean {
    return this.#tree.children(node).length > 0
  }

  isOpen(node: N): boolean {
    return node.getAttribute('aria-expanded') === 'true'
  }

  /** Nodes that can be seen: every ancestor open. */
  visible(): N[] {
    return this.#tree.all().filter((node) => !this.#shell(node).hidden)
  }

  open(node: N): boolean {
    if (!this.isParent(node) || this.isOpen(node)) return false
    this.#marks.set(node, 'aria-expanded', 'true')
    for (const child of this.#tree.children(node)) this.#show(child)
    return true
  }

  close(node: N): boolean {
    if (!this.isOpen(node)) return false
    this.#marks.set(node, 'aria-expanded', 'false')
    for (const child of this.#tree.children(node)) this.#hide(child)
    return true
  }

  /** Shown with its open descendants, as they were before the parent closed. */
  #show(node: N): void {
    this.#marks.toggle(this.#shell(node), 'hidden', false)
    if (this.isOpen(node))
      for (const child of this.#tree.children(node)) this.#show(child)
  }

  #hide(node: N): void {
    this.#marks.toggle(this.#shell(node), 'hidden', true)
    for (const child of this.#tree.children(node)) this.#hide(child)
  }
}

/**
 * Flat nodes with `aria-level` in document order (treegrid rows): children
 * follow their parent, deeper, so they are found walking on from it with
 * `next` (the node after, in that order), not by reading every node again
 * for each one. A level that isn't 1, 2, 3… is an error naming the node:
 * a treegrid would lie flat without one.
 */
export class Leveled<N extends HTMLElement> implements Hierarchy<N> {
  readonly #nodes: () => N[]
  readonly #next: (node: N) => N | undefined

  constructor(nodes: () => N[], next: (node: N) => N | undefined) {
    this.#nodes = nodes
    this.#next = next
  }

  all(): N[] {
    return this.#nodes()
  }

  /** The nodes after it one level deeper, until one that isn't deeper. */
  children(node: N): N[] {
    const own = this.#level(node)
    const children: N[] = []
    for (
      let after = this.#next(node);
      after && this.#level(after) > own;
      after = this.#next(after)
    )
      if (this.#level(after) === own + 1) children.push(after)
    return children
  }

  #level(node: N): number {
    const written = node.getAttribute('aria-level')
    const level = Number(written ?? 1)
    if (Number.isInteger(level) && level >= 1) return level
    throw new Error(
      `panel: grid: aria-level="${written}" on <${node.localName}${node.id ? ` id="${node.id}"` : ''}> isn't a level; write 1, 2, 3…`,
    )
  }
}

/**
 * Nested lists (tree): a node is a list item's treeitem (the item, or the
 * link that starts it), its children the items of the list inside it.
 */
export class Nested<N extends HTMLElement> implements Hierarchy<N> {
  readonly #root: HTMLElement
  readonly #itemOf: (li: HTMLLIElement) => N

  constructor(root: HTMLElement, itemOf: (li: HTMLLIElement) => N) {
    this.#root = root
    this.#itemOf = itemOf
  }

  all(): N[] {
    return [...this.#root.querySelectorAll('li')].map(this.#itemOf)
  }

  children(node: N): N[] {
    const list = node.closest('li')?.querySelector(':scope > ul, :scope > ol')
    return [...(list?.querySelectorAll(':scope > li') ?? [])].map((li) =>
      this.#itemOf(li as HTMLLIElement),
    )
  }

  parent(node: N): N | undefined {
    const li = node.closest('li')?.parentElement?.closest('li')
    return li ? this.#itemOf(li) : undefined
  }
}
