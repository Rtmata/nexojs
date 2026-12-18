import { emit, panel } from '../panel'
import { oneOf } from '../params'
import { SelectSource } from './combobox-select'
import { Marks } from './marks'
import { Options } from './options'
import { collapsed } from './text'

declare global {
  interface GlobalEventHandlersEventMap {
    /** A different option became the value: its value and its text. */
    'combobox:change': CustomEvent<{ value: string; text: string }>
  }
}

const FILTERS = ['contains', 'starts', 'none'] as const

type Filter = (typeof FILTERS)[number]

/**
 * Combobox (WAI-ARIA APG Combobox). The element decides:
 * - `<input type="text">`: free text with suggestions in the list its
 *   `aria-controls` names; the app or bridge may fill that list as the
 *   visitor types (then `data-combobox-filter="none"`). Layer 0 sends the
 *   typed text.
 * - `<select>`: a filterable select. Layer 0 is the select; the panel adds
 *   an input and a list from its options and keeps the select in sync.
 *
 * `aria-autocomplete` picks APG's variant: `none`, `list` (default) or
 * `both` (inline completion; the highlighted suggestion is taken when
 * focus leaves). Focus stays in the input (`aria-activedescendant`).
 * While an input method composes (Japanese, Chinese, Korean), its keys
 * and text are its own: nothing is completed or chosen. A disabled select
 * makes a disabled input, and the input follows it. `combobox:change`
 * carries `{ value, text }`.
 *
 *   <input name="q" data-panel="combobox" aria-controls="titles" aria-label="Search">
 *   <ul id="titles" hidden></ul>
 */
export const combobox = panel({
  params: { filter: oneOf(FILTERS, 'contains') },
  connect: (el, { filter }, { signal }) => start(el, filter, signal),
})

function start(el: Element, filter: Filter, signal: AbortSignal): void {
  const marks = new Marks()
  signal.addEventListener('abort', () => marks.restore(), { once: true })
  const setup: Setup = { el, filter, marks }
  if (el instanceof HTMLSelectElement) return fromSelect(el, setup, signal)
  const input = textInput(el)
  new Combobox(input, popupOf(input), setup, signal)
}

function fromSelect(
  select: HTMLSelectElement,
  setup: Setup,
  signal: AbortSignal,
): void {
  const source = new SelectSource(select, setup.marks, signal)
  new Combobox(source.input, source.list, { ...setup, source }, signal)
}

/** ARIA in HTML: only `type=text` may be a combobox (`search` must stay `searchbox`). */
function textInput(el: Element): HTMLInputElement {
  if (el instanceof HTMLInputElement && el.type === 'text') return el
  throw new Error(
    `panel: combobox: data-panel="combobox" goes on <input type="text"> or <select>, not ${describe(el)}`,
  )
}

function describe(el: Element): string {
  return el instanceof HTMLInputElement
    ? `<input type="${el.type}">`
    : `<${el.localName}>`
}

function popupOf(input: HTMLInputElement): HTMLElement {
  const id = input.getAttribute('aria-controls') ?? ''
  const list = document.getElementById(id)
  if (list) return list
  throw new Error(
    `panel: combobox: aria-controls="${id}" names no element; it should name the suggestions list`,
  )
}

interface Setup {
  el: Element
  filter: Filter
  marks: Marks
  source?: SelectSource
}

type Keys = Record<string, (box: Combobox, event: KeyboardEvent) => boolean>

const KEYS: Keys = {
  ArrowDown: (box, e) => box.down(e.altKey),
  ArrowUp: (box) => box.up(),
  Enter: (box) => box.enter(),
  Escape: (box) => box.escape(),
}

class Combobox {
  readonly #input: HTMLInputElement
  readonly #list: HTMLElement
  readonly #setup: Setup
  readonly #options: Options
  readonly #marks: Marks
  #chosen?: string

  constructor(
    input: HTMLInputElement,
    list: HTMLElement,
    setup: Setup,
    signal: AbortSignal,
  ) {
    this.#input = input
    this.#list = list
    this.#setup = setup
    this.#marks = setup.marks
    this.#options = new Options(list, input, this.#marks)
    this.#chosen = setup.source?.select.value
    this.#prepare()
    this.#listen(signal)
  }

  get #mode(): string {
    return this.#input.getAttribute('aria-autocomplete') ?? 'list'
  }

  #prepare(): void {
    const input = this.#input
    const list = this.#list
    const marks = this.#marks
    marks.set(input, 'role', 'combobox')
    marks.set(input, 'aria-expanded', 'false')
    marks.default(input, 'aria-controls', list.id)
    marks.default(input, 'aria-autocomplete', 'list')
    marks.default(input, 'autocomplete', 'off')
    marks.set(list, 'role', 'listbox')
    this.#roles()
  }

  /** Every item of the list is an option, those the app adds later too. */
  #roles(): void {
    for (const child of this.#list.children)
      if (!child.hasAttribute('role')) this.#marks.set(child, 'role', 'option')
  }

  #listen(signal: AbortSignal): void {
    const on = { signal }
    const source = this.#setup.source
    source?.onChanged(() => this.#synced(source), signal)
    this.#input.addEventListener('input', (e) => this.#typed(e), on)
    this.#input.addEventListener('keydown', (e) => this.#key(e), on)
    this.#input.addEventListener('focusout', (e) => this.#left(e), on)
    this.#list.addEventListener('pointerdown', (e) => e.preventDefault(), on)
    this.#list.addEventListener('click', (e) => this.#picked(e), on)
    const added = new MutationObserver((records) => {
      this.#marks.restoreRemoved(records, this.#list)
      this.#arrived()
    })
    added.observe(this.#list, { childList: true })
    signal.addEventListener('abort', () => added.disconnect(), { once: true })
  }

  /** 229: Safari's confirming Enter can come after the composition ended, under that code. */
  #key(event: KeyboardEvent): void {
    if (event.isComposing || event.keyCode === 229) return
    if (KEYS[event.key]?.(this, event)) event.preventDefault()
  }

  /** ↓ opens (every option, whatever was typed) and moves into the list; Alt+↓ only opens (APG). */
  down(altKey: boolean): boolean {
    const wasOpen = this.#isOpen()
    if (!wasOpen) this.#unfilter()
    this.#open()
    if (!altKey)
      this.#options.activate(
        wasOpen ? this.#options.step(1) : this.#firstActive(),
      )
    return true
  }

  up(): boolean {
    if (!this.#isOpen()) this.#unfilter()
    this.#open()
    this.#options.activate(
      this.#options.step(this.#options.active ? -1 : Infinity),
    )
    return true
  }

  /** Enter takes the active suggestion; with none, the form submits as usual. */
  enter(): boolean {
    const active = this.#isOpen() ? this.#options.active : undefined
    if (active) this.#accept(active)
    return active !== undefined
  }

  /** Escape closes; closed, it clears the text (free text only, APG's option). */
  escape(): boolean {
    if (this.#isOpen()) {
      this.#close()
      return true
    }
    if (this.#setup.source || !this.#input.value) return false
    this.#input.value = ''
    this.#refresh()
    return true
  }

  /** Completed only once the input method is done composing. */
  #typed(event: InputEvent): void {
    this.#refresh()
    if (event.isComposing) return
    if (this.#mode === 'both' && event.inputType?.startsWith('insert'))
      this.#complete()
  }

  /** The select changed on its own (a form reset, the app, new options, disabled): the input follows. */
  #synced(source: SelectSource): void {
    source.rebuild()
    this.#roles()
    this.#chosen = source.select.value
    this.#input.value = source.shown()
    this.#input.disabled = source.select.disabled
  }

  /** The list was filled (by the app, or bridge): roles, then shown if it has any. */
  #arrived(): void {
    this.#roles()
    if (document.activeElement === this.#input) this.#refresh()
  }

  /** Filtered to the text, open when anything is left. */
  #refresh(): void {
    this.#filter()
    this.#options.clear()
    if (this.#options.enabled().length && this.#input.value) this.#open()
    else this.#close()
  }

  #filter(): void {
    const { filter } = this.#setup
    if (filter === 'none' || this.#mode === 'none') return
    const text = this.#input.value.trim().toLowerCase()
    for (const option of this.#options.all())
      this.#marks.toggle(option, 'hidden', !matches(option, text, filter))
  }

  #unfilter(): void {
    for (const option of this.#options.all())
      this.#marks.toggle(option, 'hidden', false)
  }

  /** `both`: the rest of the first suggestion, written in and selected (APG). */
  #complete(): void {
    const typed = this.#input.value
    const first = this.#options
      .enabled()
      .find((o) => optionText(o).toLowerCase().startsWith(typed.toLowerCase()))
    if (!first) return
    this.#options.activate(first)
    this.#input.value = typed + optionText(first).slice(typed.length)
    this.#input.setSelectionRange(typed.length, this.#input.value.length)
  }

  #picked(event: Event): void {
    const option = (event.target as Element).closest<HTMLElement>(
      '[role=option]',
    )
    if (option && option.getAttribute('aria-disabled') !== 'true')
      this.#accept(option)
  }

  /** The option is the value now; `combobox:change` only when it's a different one. */
  #accept(option: HTMLElement): void {
    const value = Options.valueOf(option)
    this.#input.value = optionText(option)
    this.#setup.source?.choose(value)
    this.#close()
    if (value === this.#chosen) return
    this.#chosen = value
    emit(this.#setup.el, 'combobox:change', { value, text: this.#input.value })
  }

  /** Leaving: closed; `both` takes the highlighted suggestion; a select never keeps a stray text. */
  #left(event: FocusEvent): void {
    if (this.#list.contains(event.relatedTarget as Node | null)) return
    const active =
      this.#mode === 'both' && this.#isOpen() ? this.#options.active : undefined
    if (active) return this.#accept(active)
    this.#close()
    this.#settleSelect()
  }

  /** A select's input shows a real choice: the exact name typed, else the select's own. */
  #settleSelect(): void {
    const source = this.#setup.source
    if (!source) return
    const typed = this.#input.value.trim().toLowerCase()
    const named = this.#options
      .all()
      .find((o) => optionText(o).toLowerCase() === typed)
    if (named && named.getAttribute('aria-disabled') !== 'true')
      this.#accept(named)
    else this.#input.value = source.shown()
  }

  /** The suggestion ↓ starts on: the chosen one, else the first. */
  #firstActive(): HTMLElement | undefined {
    const text = this.#input.value.trim().toLowerCase()
    return (
      this.#options
        .enabled()
        .find((o) => optionText(o).toLowerCase() === text) ??
      this.#options.step(1)
    )
  }

  #isOpen(): boolean {
    return !this.#list.hidden
  }

  #open(): void {
    if (!this.#options.enabled().length) return
    this.#marks.toggle(this.#list, 'hidden', false)
    this.#input.setAttribute('aria-expanded', 'true')
  }

  #close(): void {
    this.#marks.toggle(this.#list, 'hidden', true)
    this.#input.setAttribute('aria-expanded', 'false')
    this.#options.clear()
  }
}

/** What an option says, whitespace collapsed (not lower-cased: that is each comparison's). */
function optionText(option: Element): string {
  return collapsed(option.textContent)
}

function matches(option: Element, text: string, filter: Filter): boolean {
  const name = optionText(option).toLowerCase()
  return filter === 'starts' ? name.startsWith(text) : name.includes(text)
}
