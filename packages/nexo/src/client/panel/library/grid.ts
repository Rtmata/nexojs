import { emit, panel } from '../panel'
import { number } from '../params'
import { Expansion, Leveled } from './expand'
import { INTERACTIVE } from '../../focus/focusable'
import { Marks } from './marks'
import { takesKeys } from './typing'

declare global {
  interface GlobalEventHandlersEventMap {
    /** A treegrid's parent row opened or closed. */
    'grid:toggle': CustomEvent<{ id: string; expanded: boolean }>
  }
}

/**
 * Grid (WAI-ARIA APG Grid and Treegrid) on a native `<table>`:
 * layer 0 is the table, every row shown. The panel makes it one tab stop
 * and gives it APG's keys: arrows between cells (stopping at the edges:
 * a data grid never wraps), Home / End in the row, Ctrl+Home / End in the
 * grid, Page Up / Down by `page` rows (5). A cell with one simple widget
 * (a link, a button, a checkbox) focuses the widget; Enter or F2 enters a
 * cell with more, Escape leaves it; a click into a field of a cell enters
 * it too, so the arrows move its caret. Rows with `aria-level` make it a
 * treegrid: parent rows (those followed by deeper rows) get
 * `aria-expanded`, ← and → close and open them (on the row) and their
 * children hide while closed; `grid:toggle` carries `{ id, expanded }`.
 *
 *   <table data-panel="grid" aria-label="Series">
 *     <thead><tr><th>Title</th><th>Year</th></tr></thead>
 *     <tbody>
 *       <tr aria-level="1" aria-expanded="true"><td>Ys</td><td>1987</td></tr>
 *       <tr aria-level="2"><td>Ys II</td><td>1988</td></tr>
 *     </tbody>
 *   </table>
 *
 * Not built (APG "if supported"): selection (`aria-selected`, Shift/Ctrl
 * keys), `aria-rowcount` for virtual rows, sorting.
 */
export const grid = panel({
  params: { page: number(5) },
  connect(el, { page }, { signal }) {
    if (!(el instanceof HTMLTableElement))
      throw new Error(
        `panel: grid: data-panel="grid" goes on a <table>, not <${el.localName}>`,
      )
    new Grid(el, page, signal)
  },
})

class Grid {
  readonly #table: HTMLTableElement
  readonly #page: number
  readonly #marks = new Marks()
  /**
   * A treegrid's parent rows, opening and closing. A plain grid has none:
   * finding them walks every row for each (240 of its 266 ms to connect
   * at 1,000 rows, measured in Chromium 156).
   */
  readonly #expansion?: Expansion<HTMLTableRowElement>
  readonly #treegrid: boolean
  #editing?: HTMLTableCellElement
  /** The one element with tabindex 0. */
  #tabStop?: HTMLElement

  constructor(table: HTMLTableElement, page: number, signal: AbortSignal) {
    this.#table = table
    this.#page = page
    // Restored on abort from the first mark: building the expansion marks rows, and a bad aria-level found later throws.
    signal.addEventListener('abort', () => this.#marks.restore(), {
      once: true,
    })
    this.#treegrid = table.querySelector('tr[aria-level]') !== null
    if (this.#treegrid)
      this.#expansion = new Expansion(
        new Leveled(() => this.#bodyRows(), nextBodyRow),
        this.#marks,
      )
    this.#prepare()
    this.#listen(signal)
  }

  #bodyRows(): HTMLTableRowElement[] {
    return [
      ...this.#table.querySelectorAll<HTMLTableRowElement>(
        ':scope > tbody > tr, :scope > tr',
      ),
    ]
  }

  /** The rows that can be seen, the head's too: what the keys move among (a closed parent's children are hidden). */
  #shownRows(): HTMLTableRowElement[] {
    return [...this.#table.rows].filter((row) => !row.hidden)
  }

  #prepare(): void {
    this.#marks.set(this.#table, 'role', this.#treegrid ? 'treegrid' : 'grid')
    for (const row of this.#table.rows) this.#prepareRow(row)
    this.#settle(this.#stops()[0])
  }

  #prepareRow(row: HTMLTableRowElement): void {
    this.#marks.set(row, 'role', 'row')
    if (this.#treegrid && row.hasAttribute('aria-level'))
      this.#marks.set(row, 'tabindex', '-1')
    for (const cell of row.cells) {
      this.#marks.set(cell, 'role', cellRole(cell))
      this.#marks.set(this.#stopOf(cell), 'tabindex', '-1')
      for (const widget of widgetsOf(cell))
        this.#marks.set(widget, 'tabindex', '-1')
    }
  }

  /** What takes focus for a cell: its one simple widget (a link, a button, a checkbox), else the cell. */
  #stopOf(cell: HTMLTableCellElement): HTMLElement {
    const widgets = widgetsOf(cell)
    const simple = widgets.length === 1 && !takesKeys(widgets[0]!) // a widget that takes the keys: the cell stays the stop and Enter goes in
    return simple ? widgets[0]! : cell
  }

  #stops(): HTMLElement[] {
    return this.#shownRows().flatMap((row) =>
      [...row.cells].map((c) => this.#stopOf(c)),
    )
  }

  /**
   * One tab stop (roving tabindex): `current`, be it a cell, its widget or
   * a row. Every stop starts at -1 (`prepareRow`), so only the one before
   * goes back: a whole table walked on each key took 10 ms at 1,000 rows.
   */
  #settle(current: HTMLElement | undefined): void {
    if (this.#tabStop) this.#tabStop.tabIndex = -1
    if (current) current.tabIndex = 0
    this.#tabStop = current
  }

  #listen(signal: AbortSignal): void {
    const on = { signal }
    this.#table.addEventListener('keydown', (e) => this.#key(e), on)
    this.#table.addEventListener('focusin', (e) => this.#focused(e), on)
  }

  /**
   * Focus landing outside the cell being edited ends the editing. A field
   * of a cell reached without Enter (a click) starts it: its keys are its
   * own then, the caret's arrows included.
   */
  #focused(event: FocusEvent): void {
    const target = event.target as HTMLElement
    if (this.#editing?.contains(target)) return
    const cell = target.closest<HTMLTableCellElement>('td, th')
    if (cell && target !== cell && takesKeys(target)) {
      this.#edit(cell)
      this.#settle(cell)
      return
    }
    this.#edit(undefined)
    const stop = target.closest<HTMLElement>('td, th, tr')
    this.#settle(this.#stopFor(target) ?? stop ?? undefined)
  }

  /** Editing a cell: its widgets join the Tab order (APG: Tab moves among them); out, they leave it. */
  #edit(cell: HTMLTableCellElement | undefined): void {
    const was = this.#editing
    this.#editing = cell
    if (was)
      for (const w of widgetsOf(was)) this.#marks.set(w, 'tabindex', '-1')
    if (cell)
      for (const w of widgetsOf(cell)) this.#marks.set(w, 'tabindex', '0')
  }

  #stopFor(target: HTMLElement): HTMLElement | undefined {
    const cell = target.closest<HTMLTableCellElement>('td, th')
    if (cell && this.#stopOf(cell) === target) return target
    if (cell) return this.#stopOf(cell)
    return target instanceof HTMLTableRowElement ? target : undefined
  }

  /** One key, APG Grid and Treegrid, resolved against where focus is: a cell, or a treegrid's row. */
  #key(event: KeyboardEvent): void {
    if (this.#editing) return this.#editingKey(event)
    if (event.altKey || event.metaKey) return
    const where = this.#where()
    if (!where) return
    const handled = where.cell
      ? this.#cellKey(event, where.cell, where.row)
      : this.#rowKey(event, where.row)
    if (handled) event.preventDefault()
  }

  /** Inside a cell (Enter / F2, or a click into a field): Tab moves among its widgets; Escape comes back. */
  #editingKey(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return
    event.preventDefault()
    const cell = this.#editing!
    this.#edit(undefined)
    this.#go(cell)
  }

  /** The focused cell, or the row (treegrid row focus). */
  #where():
    { row: HTMLTableRowElement; cell?: HTMLTableCellElement } | undefined {
    const active = document.activeElement as HTMLElement | null
    const row = active?.closest<HTMLTableRowElement>('tr')
    if (!row || !this.#table.contains(row)) return undefined
    return {
      row,
      cell: active?.closest<HTMLTableCellElement>('td, th') ?? undefined,
    }
  }

  /** A key on a cell; says whether it was the grid's. */
  #cellKey(
    event: KeyboardEvent,
    cell: HTMLTableCellElement,
    row: HTMLTableRowElement,
  ): boolean {
    const { key } = event

    // Arrows stop at the edges; ← in a treegrid's first cell goes back to the row, when rows take focus
    const move = MOVES[key]
    if (move) {
      const [dx, dy] = move
      if (dx < 0 && cell.cellIndex === 0 && row.hasAttribute('tabindex'))
        return this.#go(row)
      return this.#go(this.#cellAt(cell, dx, dy))
    }

    // Home / End in the row; with Ctrl, the first / last cell of the grid
    if (key === 'Home' || key === 'End') {
      const rows = this.#shownRows()
      const last = key === 'End'
      const edge = event.ctrlKey ? (last ? rows.at(-1) : rows[0]) : row
      return this.#go(
        last ? edge?.cells[edge.cells.length - 1] : edge?.cells[0],
      )
    }

    // Enter / F2: a widget's own on a widget; on a cell it goes in, or toggles a parent row from its first cell (APG)
    if (key === 'Enter' || key === 'F2') {
      if (document.activeElement !== cell) return false
      if (this.#enter(cell)) return true
      if (cell.cellIndex !== 0 || !this.#expansion?.isParent(row)) return false
      return this.#setOpen(row, !this.#expansion.isOpen(row))
    }

    // Page Down / Up
    const by = pageBy(key, this.#page)
    return by ? this.#go(this.#cellAt(cell, 0, by)) : false
  }

  /** A key on a treegrid's row; says whether it was the grid's. */
  #rowKey(event: KeyboardEvent, row: HTMLTableRowElement): boolean {
    const { key } = event

    // ← / → close and open; → on an open or leaf row enters its first cell
    if (key === 'ArrowRight')
      return this.#setOpen(row, true) || this.#go(row.cells[0])
    if (key === 'ArrowLeft') return this.#setOpen(row, false)

    // ↑ ↓, Home / End, Page keys: among the rows that take focus
    const rows = this.#shownRows().filter((r) => r.hasAttribute('tabindex'))
    const at = rows.indexOf(row)
    if (key === 'ArrowDown' || key === 'ArrowUp')
      return this.#go(
        rows[clamp(at + (key === 'ArrowDown' ? 1 : -1), rows.length)],
      )
    if (key === 'Home') return this.#go(rows[0])
    if (key === 'End') return this.#go(rows.at(-1))
    const by = pageBy(key, this.#page)
    return by ? this.#go(rows[clamp(at + by, rows.length)]) : false
  }

  #go(target: HTMLElement | undefined): boolean {
    if (!target) return false
    const stop =
      target instanceof HTMLTableCellElement ? this.#stopOf(target) : target
    this.#settle(stop)
    stop.focus()
    return true
  }

  /** The cell `dx` columns and `dy` shown rows away, stopping at the edges. */
  #cellAt(
    from: HTMLTableCellElement,
    dx: number,
    dy: number,
  ): HTMLTableCellElement | undefined {
    const rows = this.#shownRows()
    const at = rows.indexOf(from.parentElement as HTMLTableRowElement)
    const row = rows[clamp(at + dy, rows.length)]
    return row?.cells[clamp(from.cellIndex + dx, row.cells.length)]
  }

  /** ← / → on a parent row: closed or opened; says whether anything changed (in a plain grid, nothing can). */
  #setOpen(row: HTMLTableRowElement, open: boolean): boolean {
    const expansion = this.#expansion
    if (!expansion) return false
    const changed = open ? expansion.open(row) : expansion.close(row)
    if (changed)
      emit(this.#table, 'grid:toggle', { id: row.id, expanded: open })
    return changed
  }

  /** Enter / F2 on a cell whose widgets take keys (several, or a field): focus goes in; the grid's keys pause. */
  #enter(cell: HTMLTableCellElement): boolean {
    const widgets = widgetsOf(cell)
    if (this.#stopOf(cell) !== cell || widgets.length === 0) return false
    this.#edit(cell)
    widgets[0]!.focus()
    return true
  }
}

/**
 * The body row after `row` in document order, across tbodies (a parent's
 * children may start in the next one): what `bodyRows` lists, one at a
 * time.
 */
function nextBodyRow(
  row: HTMLTableRowElement,
): HTMLTableRowElement | undefined {
  const next = row.nextElementSibling
  if (next instanceof HTMLTableRowElement) return next
  const section = row.parentElement
  let part =
    section instanceof HTMLTableSectionElement
      ? section.nextElementSibling
      : next
  for (; part; part = part.nextElementSibling) {
    if (part instanceof HTMLTableRowElement) return part
    if (part.localName !== 'tbody') continue // thead, tfoot, caption
    const first = part.querySelector<HTMLTableRowElement>(':scope > tr')
    if (first) return first
  }
  return undefined
}

function widgetsOf(cell: HTMLTableCellElement): HTMLElement[] {
  return [...cell.querySelectorAll<HTMLElement>(INTERACTIVE)]
}

const MOVES: Record<string, [number, number]> = {
  ArrowRight: [1, 0],
  ArrowLeft: [-1, 0],
  ArrowDown: [0, 1],
  ArrowUp: [0, -1],
}

/** Page Down / Up: `page` rows, as a signed count; 0 for any other key. */
function pageBy(key: string, page: number): number {
  if (key === 'PageDown') return page
  if (key === 'PageUp') return -page
  return 0
}

/** A header's role from where it sits: column headers in the head, row headers by scope. */
function cellRole(cell: HTMLTableCellElement): string {
  if (cell.localName !== 'th') return 'gridcell'
  if (cell.scope === 'row') return 'rowheader'
  return cell.closest('thead') || cell.scope === 'col'
    ? 'columnheader'
    : 'rowheader'
}

function clamp(at: number, length: number): number {
  return Math.min(length - 1, Math.max(0, at))
}
