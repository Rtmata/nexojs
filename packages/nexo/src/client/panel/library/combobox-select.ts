import { uniqueId } from './ids'
import type { Marks } from './marks'
import { after } from './after'
import { VISUALLY_HIDDEN } from './visually-hidden'

/** The select's own changes and its options': which are, which is chosen, which can be. */
const OPTION_CHANGES: MutationObserverInit = {
  childList: true,
  subtree: true,
  attributes: true,
  attributeFilter: ['selected', 'disabled', 'value'],
}

/**
 * The filterable select (GOV.UK accessible-autocomplete's
 * progressive enhancement): layer 0 is the `<select>`, which sends the
 * option's value without JS. The panel puts a text input and a list made
 * from its options after it, hides it, and writes every choice back to it.
 */
export class SelectSource {
  readonly input: HTMLInputElement
  readonly list: HTMLUListElement
  private ours = false

  constructor(
    readonly select: HTMLSelectElement,
    marks: Marks,
    signal: AbortSignal,
  ) {
    this.input = inputFor(select, marks)
    this.list = listFor(select)
    select.after(this.input, this.list)
    hideSelect(select, marks) // not `hidden`: a `required` select hidden that way blocks the submit with no message (Chromium)
    signal.addEventListener('abort', () => this.remove(), { once: true })
  }

  /** The select's chosen option's text: what the input shows. */
  shown(): string {
    return this.select.selectedOptions[0]?.text ?? ''
  }

  /** A choice made in the combobox becomes the select's, with its events. */
  choose(value: string): void {
    if (this.select.value === value) return
    this.ours = true
    this.select.value = value
    this.select.dispatchEvent(new Event('input', { bubbles: true }))
    this.select.dispatchEvent(new Event('change', { bubbles: true }))
    this.ours = false
  }

  /**
   * The select changing by other hands: its own `change` (the app's, after
   * a programmatic `select.value = …` as the platform asks), a form reset,
   * options added, removed or re-selected, or the select disabled.
   */
  onChanged(fn: () => void, signal: AbortSignal): void {
    const theirs = () => {
      if (!this.ours) fn()
    }
    this.select.addEventListener('change', theirs, { signal })
    const reset = () => after(fn, signal)
    this.select.form?.addEventListener('reset', reset, { signal })
    const options = new MutationObserver(fn)
    options.observe(this.select, OPTION_CHANGES)
    signal.addEventListener('abort', () => options.disconnect(), { once: true })
  }

  /** The list again from the options as they are now. */
  rebuild(): void {
    this.list.replaceChildren(...[...this.select.options].map(itemFor))
  }

  /** Gone with the panel; a visitor focused on the input lands on the select, back in view. */
  private remove(): void {
    const focused = this.input.contains(document.activeElement)
    this.input.remove()
    this.list.remove()
    if (focused) this.select.focus()
  }
}

/** A text input named as the select was: its label now points here. */
function inputFor(select: HTMLSelectElement, marks: Marks): HTMLInputElement {
  const input = document.createElement('input')
  input.type = 'text'
  input.id = uniqueId(`${select.id || 'combobox'}-input`)
  input.value = select.selectedOptions[0]?.text ?? ''
  input.disabled = select.disabled
  for (const name of ['aria-label', 'aria-labelledby', 'aria-describedby'])
    if (select.hasAttribute(name))
      input.setAttribute(name, select.getAttribute(name)!)
  for (const label of select.labels) marks.set(label, 'for', input.id)
  return input
}

/** One list item per option: its value, its text, disabled kept. */
function listFor(select: HTMLSelectElement): HTMLUListElement {
  const list = document.createElement('ul')
  list.id = uniqueId(`${select.id || 'combobox'}-list`)
  list.hidden = true
  for (const option of select.options) list.append(itemFor(option))
  return list
}

function itemFor(option: HTMLOptionElement): HTMLLIElement {
  const item = document.createElement('li')
  item.dataset.value = option.value
  item.textContent = option.text
  if (option.disabled) item.setAttribute('aria-disabled', 'true')
  return item
}

/** Out of sight and out of the accessibility tree, still in the form and focusable by the browser's validation. */
function hideSelect(select: HTMLSelectElement, marks: Marks): void {
  for (const [name, value] of Object.entries(HIDDEN_SELECT))
    marks.style(select, name, value)
  marks.set(select, 'aria-hidden', 'true')
  marks.set(select, 'tabindex', '-1')
}

/** Visually hidden, and never in a pointer's way (it stays in the form). */
const HIDDEN_SELECT: Record<string, string> = {
  ...VISUALLY_HIDDEN,
  opacity: '0',
  'pointer-events': 'none',
}
