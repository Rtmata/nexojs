import { emit, panel } from '../panel'
import { boolean } from '../params'
import { Marks } from './marks'
import { Options } from './options'
import { Typeahead } from './typeahead'

declare global {
  interface GlobalEventHandlersEventMap {
    /** The option the change was about (none for Ctrl+A), and every selected one's value. */
    'listbox:change': CustomEvent<{
      value: string | undefined
      values: string[]
    }>
  }
}

/**
 * Listbox (WAI-ARIA APG Listbox) over a plain list, for choices that
 * aren't a form's (in a form, native radios or checkboxes). Options
 * are `[role=option]`, else the list's children. Focus stays on the list
 * (`aria-activedescendant`); `[data-active]` marks the active option for
 * CSS. Single: selection follows the arrows. Multiple
 * (`data-listbox-multiple` or `aria-multiselectable="true"`): APG's
 * recommended keys — Space, Shift+arrows, Shift+Space, Ctrl+Shift+Home/End,
 * Ctrl+A. Typeahead in both. `listbox:change` carries `{ value, values }`
 * (`data-value`, else the text).
 *
 *   <ul data-panel="listbox" aria-label="Platform"><li>SNES</li><li>Mega Drive</li></ul>
 */
export const listbox = panel({
  params: { multiple: boolean() },
  connect: (el, { multiple }, { signal }) =>
    new Listbox(el as HTMLElement, multiple, signal),
  events: {
    keydown: (e, list) => list.key(e),
    'click [role=option]': (e, list, option) =>
      list.clicked(e, option as HTMLElement),
    focus: (_e, list) => list.focused(),
  },
})

/** A key's handler; `false` when it didn't apply (the key goes on to typeahead). */
type Keys = Record<
  string,
  (list: Listbox, event: KeyboardEvent) => boolean | void
>

const MOVES: Record<string, number> = {
  ArrowDown: 1,
  ArrowUp: -1,
  Home: -Infinity,
  End: Infinity,
}

/** APG's recommended multi-select model, by key. */
const MULTI: Keys = {
  ' ': (list, e) => (e.shiftKey ? list.selectRange() : list.toggleActive()),
  a: (list, e) => {
    if (!e.ctrlKey && !e.metaKey) return false
    list.toggleAll()
  },
}

class Listbox {
  readonly multiple: boolean
  private readonly explicit: boolean
  private readonly marks = new Marks()
  private readonly options: Options
  private readonly typeahead: Typeahead
  private anchor?: HTMLElement

  constructor(
    private readonly el: HTMLElement,
    multiple: boolean,
    signal: AbortSignal,
  ) {
    this.multiple =
      multiple || el.getAttribute('aria-multiselectable') === 'true'
    this.options = new Options(el, el, this.marks)
    this.typeahead = new Typeahead(signal)
    this.explicit = el.querySelector('[role=option]') !== null
    this.prepare()
    this.watch(signal)
    signal.addEventListener('abort', () => this.marks.restore(), { once: true })
  }

  /** Options that arrive later (bridge appending) get their roles; a gone active one is forgotten. */
  private watch(signal: AbortSignal): void {
    const observer = new MutationObserver((records) => {
      this.marks.restoreRemoved(records, this.el)
      this.prepare()
      if (this.options.active === undefined) this.options.clear()
    })
    observer.observe(this.el, { childList: true })
    signal.addEventListener('abort', () => observer.disconnect(), {
      once: true,
    })
  }

  /**
   * Children to make options: every one without a role, unless the author
   * marked options by hand at the start (then the others, a heading say,
   * are theirs to leave alone).
   */
  private roleless(): Element[] {
    if (this.explicit) return []
    return [...this.el.children].filter((c) => !c.hasAttribute('role'))
  }

  /** Roles and states on layer 0's plain list. */
  private prepare(): void {
    this.marks.set(this.el, 'role', 'listbox')
    this.marks.default(this.el, 'tabindex', '0')
    if (this.multiple) this.marks.set(this.el, 'aria-multiselectable', 'true')
    for (const child of this.roleless()) this.marks.set(child, 'role', 'option')
    for (const option of this.options.all())
      this.marks.default(option, 'aria-selected', 'false')
  }

  focused(): void {
    if (this.options.active) return
    const selected = this.options.enabled().find(isSelected)
    this.options.activate(selected ?? this.options.step(1))
  }

  key(event: KeyboardEvent): void {
    const handled = this.handle(event)
    if (handled) event.preventDefault()
  }

  private handle(event: KeyboardEvent): boolean {
    const by = MOVES[event.key]
    if (by !== undefined) return this.moved(by, event)
    const multi = this.multiple ? MULTI[event.key] : undefined
    if (multi && multi(this, event) !== false) return true
    if (event.ctrlKey || event.altKey || event.metaKey) return false
    return this.typed(event.key)
  }

  private typed(key: string): boolean {
    const { options } = this
    const found = this.typeahead.find(key, options.enabled(), options.active)
    if (found) this.go(found)
    return found !== undefined
  }

  /** Arrows and Home/End; with Shift (multiple), they select on the way. */
  private moved(by: number, event: KeyboardEvent): boolean {
    const from = this.options.active
    const to = this.options.step(by)
    if (!to) return false
    if (to === from) return true // the edge: the key is ours, nothing changes
    this.options.activate(to)
    if (!this.multiple) this.choose([to], to)
    else if (event.shiftKey) this.extend(from, to, event)
    return true
  }

  private extend(
    from: HTMLElement | undefined,
    to: HTMLElement,
    event: KeyboardEvent,
  ): void {
    if (event.ctrlKey && Math.abs(MOVES[event.key]!) === Infinity)
      this.rangeFrom(from ?? to, to)
    else this.toggle(to)
  }

  private go(option: HTMLElement): void {
    this.options.activate(option)
    if (!this.multiple) this.choose([option], option)
  }

  clicked(event: MouseEvent, option: HTMLElement): void {
    if (option.getAttribute('aria-disabled') === 'true') return
    this.options.activate(option)
    if (!this.multiple) return this.choose([option], option)
    if (event.shiftKey) this.selectRange()
    else this.toggle(option)
  }

  /** Space: the active option in or out of the selection. */
  toggleActive(): void {
    const active = this.options.active
    if (active) this.toggle(active)
  }

  /** Shift+Space: everything from the last toggled option to the active one. */
  selectRange(): void {
    const active = this.options.active
    if (active) this.rangeFrom(this.anchor ?? active, active)
  }

  /** Ctrl+A: every option, or none when every one already is. */
  toggleAll(): void {
    const enabled = this.options.enabled()
    const every = enabled.every(isSelected)
    this.choose(every ? [] : enabled, this.options.active)
  }

  /** One option in or out; it is where the next range starts. */
  private toggle(option: HTMLElement): void {
    this.anchor = option
    const others = this.selected().filter((o) => o !== option)
    this.choose(isSelected(option) ? others : [...others, option], option)
  }

  /** From `from` to `to`; a `from` no longer among the enabled (disabled, gone since) starts it at `to`. */
  private rangeFrom(from: HTMLElement, to: HTMLElement): void {
    const enabled = this.options.enabled()
    const start = enabled.includes(from) ? from : to
    const [startAt, toAt] = [enabled.indexOf(start), enabled.indexOf(to)]
    const span = enabled.slice(
      Math.min(startAt, toAt),
      Math.max(startAt, toAt) + 1,
    )
    this.choose([...new Set([...this.selected(), ...span])], to)
  }

  private selected(): HTMLElement[] {
    return this.options.all().filter(isSelected)
  }

  /** The selection is now exactly `chosen`; `listbox:change` when it changed. */
  private choose(chosen: HTMLElement[], about: HTMLElement | undefined): void {
    const before = this.selected()
    for (const option of this.options.all())
      this.marks.set(option, 'aria-selected', String(chosen.includes(option)))
    if (sameSet(before, chosen)) return
    const values = this.selected().map(Options.valueOf)
    const value = about ? Options.valueOf(about) : undefined
    emit(this.el, 'listbox:change', { value, values })
  }
}

function isSelected(option: Element): boolean {
  return option.getAttribute('aria-selected') === 'true'
}

function sameSet(a: Element[], b: Element[]): boolean {
  return a.length === b.length && a.every((x) => b.includes(x))
}
