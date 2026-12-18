/** Scenarios for library.browser.test.ts: markup in, panels attached. */
import { drag } from '../../theater/drag'
import { inView } from '../../theater/in-view'
import { parallax } from '../../theater/parallax'
import { pinch } from '../../theater/pinch'
import {
  activity,
  accordion,
  attach,
  carousel,
  splitter,
  tree,
  grid,
  switchControl,
  toast,
  toastRegion,
  tooltip,
  menu,
  combobox,
  listbox,
  confirmOnHold,
  decode,
  indicator,
  replay,
  sequence,
  tokens,
  typewriter,
  dialog,
  feed,
  focusgroup,
  gesture,
  hoverIntent,
  keymap,
  pressHold,
  registry,
  requestCloseTop,
  slider,
  tabs,
  revealPanel,
  parallaxPanel,
  dragPanel,
  pinchPanel,
  soundPanel,
} from '../index'
import { hasSwitch } from './switch'
import { hasInterest } from './tooltip'

/** What a fake trigger was asked to sound, in order: the cues' values. */
const sounded: string[] = []
const trigger = (cue: string) => void sounded.push(cue)

const panels = registry({
  dialog,
  feed,
  focusgroup,
  tabs,
  'press-hold': pressHold,
  'confirm-on-hold': confirmOnHold,
  gesture,
  slider,
  'hover-intent': hoverIntent,
  keymap,
  indicator,
  tokens,
  replay,
  activity,
  typewriter,
  decode,
  sequence,
  listbox,
  combobox,
  menu,
  tooltip,
  toast,
  accordion,
  switch: switchControl,
  grid,
  tree,
  carousel,
  splitter,
  reveal: revealPanel(inView),
  parallax: parallaxPanel(parallax),
  drag: dragPanel(drag),
  pinch: pinchPanel(pinch),
  sound: soundPanel(trigger, {
    primary: 'primary.ogg',
    secondary: 'secondary.ogg',
    icon: 'icon.ogg',
  }),
})

/** The cues sounded since the last call, taken out. */
export function takeSounded(): string[] {
  return sounded.splice(0)
}

/** The scenario's panels end, as a removed segment's do. */
export function endScenario(): void {
  current.abort()
}

/** The panels of the previous scenario end with it: no listener outlives its markup. */
let current = new AbortController()

export function setup(html: string): void {
  current.abort()
  current = new AbortController()
  document.body.innerHTML = html
  attach(document.body, panels, { signal: current.signal })
}

export function roles(): (string | null)[] {
  return [...document.querySelectorAll('[focusgroup]')].map((g) =>
    g.getAttribute('role'),
  )
}

/** The panels connected again on the page as it is, as a new scenario: the markup stays. */
export function reattach(): void {
  current.abort()
  current = new AbortController()
  attach(document.body, panels, { signal: current.signal })
}

export function plain(html: string): void {
  document.body.innerHTML = html
}

/** Each panel: shown or hidden, and the selected tabs. */
export function tabsState() {
  return {
    shown: [...document.querySelectorAll('section')]
      .filter((s) => !s.hidden)
      .map((s) => s.id),
    selected: [
      ...document.querySelectorAll('[role=tab][aria-selected=true]'),
    ].map((t) => t.id || t.textContent),
    hash: location.hash,
    roles: [...document.querySelectorAll('[role]')].map((e) =>
      e.getAttribute('role'),
    ),
  }
}

/** As an engine that lacks them: the platform's features taken away before connecting. */
export function withoutPlatform(html: string, missing: string[]): void {
  const prototypes: Record<string, object> = {
    command: HTMLButtonElement.prototype,
    closedBy: HTMLDialogElement.prototype,
  }
  for (const name of missing)
    delete (prototypes[name] as Record<string, unknown>)[name]
  setup(html)
}

export function dialogState() {
  const d = document.querySelector('dialog')!
  return {
    open: d.open,
    labelledby: d.getAttribute('aria-labelledby'),
    focused: document.activeElement?.id ?? null,
  }
}

export function feedState() {
  const articles = [...document.querySelectorAll('article')]
  return {
    role: document.querySelector('[data-panel=feed]')!.getAttribute('role'),
    numbers: articles.map(
      (a) =>
        `${a.getAttribute('aria-posinset')}/${a.getAttribute('aria-setsize')}`,
    ),
    focused: document.activeElement?.id ?? null,
  }
}

/** How many attribute writes follow a change of `selector`'s text (the panels' observers included). */
export async function attributeWritesAfter(
  selector: string,
  text: string,
): Promise<number> {
  let writes = 0
  const counter = new MutationObserver((records) => {
    writes += records.length
  })
  counter.observe(document.body, { attributes: true, subtree: true })
  document.querySelector(selector)!.textContent = text
  await new Promise((done) => setTimeout(done, 0))
  counter.disconnect()
  return writes
}

/** What bridge's append swap does: more articles at the end. */
export async function moreArticles(): Promise<void> {
  const shelf = document.querySelector('[data-panel=feed]')!
  shelf.insertAdjacentHTML('beforeend', '<article id="g4"><h3>D</h3></article>')
  await new Promise((done) => setTimeout(done, 0))
}

export function closeTop() {
  const result = requestCloseTop()
  const open = [...document.querySelectorAll('dialog, [popover]')]
    .filter((el) => (el as HTMLElement).matches(':modal, :popover-open'))
    .map((el) => el.id)
  return { result, open }
}

/** Every panel event and click on the page, in order; listening starts once. */
export function record(): void {
  const w = window as any
  w.events = []
  if (w.listening) return
  w.listening = true
  for (const name of [
    'press-hold:press',
    'confirm-on-hold:confirm',
    'click',
    'gesture:tap',
    'gesture:swipe',
    'hover-intent:enter',
    'hover-intent:leave',
    'keymap:action',
    'activity:change',
    'typewriter:done',
    'decode:done',
    'sequence:phase',
    'sequence:done',
    'listbox:change',
    'combobox:change',
    'menu:select',
    'interest',
    'loseinterest',
    'toast:dismiss',
    'accordion:toggle',
    'grid:toggle',
    'tree:toggle',
    'tree:select',
    'carousel:change',
    'splitter:resize',
    'change',
  ])
    document.addEventListener(name, (e) => w.events.push(describeEvent(e)), {
      capture: NOT_BUBBLING.has(name),
    })
}

/** The platform's interest events don't bubble: heard in the capture phase. */
const NOT_BUBBLING = new Set(['interest', 'loseinterest'])

/** What each recorded event says after its name, by its name; none for the rest. */
const SAYS: Record<string, (e: any) => string | undefined> = {
  'press-hold:press': (e) => e.detail.pointerType,
  'gesture:swipe': (e) => e.detail.direction,
  'keymap:action': (e) => e.detail.action,
  'activity:change': (e) => e.detail.state,
  'sequence:phase': (e) => e.detail.phase,
  'listbox:change': (e) => e.detail.values.join(','),
  'combobox:change': (e) => e.detail.text,
  'menu:select': (e) =>
    e.detail.checked === undefined
      ? e.detail.value
      : `${e.detail.value}=${e.detail.checked}`,
  'toast:dismiss': (e) => `${e.detail.text} ${e.detail.reason}`,
  'accordion:toggle': (e) => `${e.detail.id}=${e.detail.open}`,
  'grid:toggle': (e) => `${e.detail.id}=${e.detail.expanded}`,
  'tree:toggle': (e) => `${e.detail.id}=${e.detail.expanded}`,
  'tree:select': (e) => e.detail.value,
  'carousel:change': (e) => String(e.detail.index),
  'splitter:resize': (e) => `${e.detail.size}px ${e.detail.value}%`,
  change: (e) => e.target.value,
}

function describeEvent(e: Event): string {
  const extra = SAYS[e.type]?.(e)
  return extra ? `${e.type} ${extra}` : e.type
}

export function events(): string[] {
  return (window as any).events
}

export function liveText(): string {
  return document.querySelector('[aria-live]')?.textContent ?? ''
}

export function styleOf(selector: string, name: string): string {
  return (
    document.querySelector(selector) as HTMLElement
  ).style.getPropertyValue(name)
}

export function attributes(
  selector: string,
  names: string[],
): Record<string, string | null> {
  const el = document.querySelector(selector)!
  return Object.fromEntries(names.map((n) => [n, el.getAttribute(n)]))
}

/** Attach, then end the panels: what they leave behind. */
export function setupAndEnd(html: string): void {
  document.body.innerHTML = html
  const controller = new AbortController()
  attach(document.body, panels, { signal: controller.signal })
  controller.abort()
}

export function animationTime(selector: string): number {
  const [animation] = document.querySelector(selector)!.getAnimations()
  return Number(animation?.currentTime ?? -1)
}

/** What a screen reader gets, and what the eye gets (the aria-hidden copy). */
export function texts(selector: string) {
  const el = document.querySelector(selector)!
  const shown = el.querySelector('[aria-hidden=true]')
  const spoken = [...el.childNodes].filter((n) => n !== shown)
  return {
    spoken: spoken.map((n) => n.textContent).join(''),
    shown: shown?.textContent ?? null,
  }
}

/** Starts a sequence with a `--start` command button, waiting 80 ms more in its "step" phase, as a page load would. */
export function startSequence(selector: string): void {
  const el = document.querySelector(selector)!
  el.addEventListener('sequence:phase', (e) => {
    const { phase, waitUntil } = (e as CustomEvent).detail
    if (phase === 'step') waitUntil(new Promise((done) => setTimeout(done, 80)))
  })
  const button = document.createElement('button')
  button.setAttribute('command', '--start') // the platform's custom command (Invoker Commands)
  button.setAttribute('commandfor', el.id)
  document.body.append(button)
  button.click()
}

export function phaseOf(selector: string): string | null {
  return document.querySelector(selector)!.getAttribute('data-phase')
}

/** The listbox as a screen reader would get it. */
export function listboxState(selector = '[data-panel=listbox]') {
  const list = document.querySelector(selector)!
  const active = list.querySelector('[data-active]')
  const options = [...list.querySelectorAll('[role=option]')]
  return {
    role: list.getAttribute('role'),
    multi: list.getAttribute('aria-multiselectable'),
    selected: options
      .filter((o) => o.getAttribute('aria-selected') === 'true')
      .map((o) => o.textContent),
    active: active?.textContent ?? null,
    named: active
      ? list.getAttribute('aria-activedescendant') === active.id
      : null,
  }
}

/** The message a panel refuses some markup with: `attach` reports it as an uncaught error. */
export function setupError(html: string): string {
  let message = 'no error'
  const caught = (event: ErrorEvent) => {
    message = event.error?.message ?? event.message
    event.preventDefault()
  }
  window.addEventListener('error', caught)
  setup(html)
  window.removeEventListener('error', caught)
  return message
}

/** What the server would send back as the visitor types: titles containing the text. */
export function suggestOnInput(
  input: string,
  list: string,
  titles: string[],
): void {
  const field = document.querySelector<HTMLInputElement>(input)!
  const popup = document.querySelector(list)!
  field.addEventListener('input', () => {
    const text = field.value.toLowerCase()
    const found = text
      ? titles.filter((t) => t.toLowerCase().includes(text))
      : []
    popup.replaceChildren(
      ...found.map((t) =>
        Object.assign(document.createElement('li'), { textContent: t }),
      ),
    )
  })
}

/** The combobox as a screen reader gets it, and what its list shows. */
export function comboState(input = '[role=combobox]') {
  const field = document.querySelector<HTMLInputElement>(input)!
  const list = document.getElementById(field.getAttribute('aria-controls')!)!
  const active = list.querySelector('[data-active]')
  return {
    value: field.value,
    expanded: field.getAttribute('aria-expanded'),
    shown: [...list.querySelectorAll<HTMLElement>('[role=option]')]
      .filter((o) => !list.hidden && !o.hidden)
      .map((o) => o.textContent),
    active: active?.textContent ?? null,
    named: active
      ? field.getAttribute('aria-activedescendant') === active.id
      : null,
  }
}

export function selectState(selector: string) {
  const select = document.querySelector<HTMLSelectElement>(selector)!
  const label = document.querySelector(`label[for]`)
  const input = document.querySelector('[role=combobox]')
  return {
    value: select.value,
    hidden: select.getAttribute('aria-hidden') === 'true',
    labelled: label?.getAttribute('for') === input?.id,
  }
}

export function selectedText(): string {
  const field = document.activeElement as HTMLInputElement
  return field.value.slice(field.selectionStart ?? 0, field.selectionEnd ?? 0)
}

/** What has focus, which menus are open, and what the triggers say. */
export function menuState() {
  const focused = document.activeElement
  return {
    focused: focused?.id || focused?.textContent?.trim() || null,
    open: [...document.querySelectorAll('[popover]')]
      .filter((p) => p.matches(':popover-open'))
      .map((p) => p.id),
    expanded: [...document.querySelectorAll('[aria-haspopup]')].map(
      (t) =>
        `${t.id || t.textContent?.trim()}:${t.getAttribute('aria-expanded')}`,
    ),
  }
}

export function rolesOf(selector: string): (string | null)[] {
  return [...document.querySelectorAll(selector)].map((e) =>
    e.getAttribute('role'),
  )
}

/** A frame or two: the popover `toggle` event is queued as a task. */
export function settled(): Promise<void> {
  return new Promise((done) => setTimeout(done, 30))
}

/** Whether this engine has interest invokers (the panel then does nothing). */
export function nativeInterest(): boolean {
  return hasInterest()
}

export function tipState(tip = '#tip', invoker = '#info') {
  const t = document.querySelector(tip)!
  const i = document.querySelector(invoker)!
  return {
    open: t.matches(':popover-open'),
    role: t.getAttribute('role'),
    describedby: i.getAttribute('aria-describedby'),
    details: i.getAttribute('aria-details'),
    expanded: i.getAttribute('aria-expanded'),
  }
}

/** What the app does to say something: a message into the region in use. */
export function say(html: string): void {
  toastRegion()!.insertAdjacentHTML('beforeend', `<p>${html}</p>`)
}

export function messages(selector = '[data-panel~=toast]'): string[] {
  return [...document.querySelector(selector)!.children].map((m) => {
    const copy = m.cloneNode(true) as HTMLElement
    const close = copy.querySelector('[data-toast-dismiss]')
    const label = close?.getAttribute('aria-label')
    close?.remove()
    return `${copy.textContent!.trim()}${label ? ` [${label}]` : ''}`
  })
}

export function regionInUse(): string | null {
  return toastRegion()?.id ?? null
}

export function openModal(id: string): void {
  ;(document.getElementById(id) as HTMLDialogElement).showModal()
}

export function openSections(): string[] {
  return [...document.querySelectorAll('details')]
    .filter((d) => d.open)
    .map((d) => d.id)
}

export function toggleSection(id: string): void {
  const details = document.getElementById(id) as HTMLDetailsElement
  details.open = !details.open
}

export function sessionValue(key: string): string | null {
  return sessionStorage.getItem(key)
}

export function nativeSwitch(): boolean {
  return hasSwitch()
}

/** Like `withoutPlatform`, for a property that lives on an input. */
export function withoutSwitch(html: string): void {
  delete (HTMLInputElement.prototype as unknown as Record<string, unknown>)
    .switch
  setup(html)
}

/** Where focus is in a grid: "row:cell" indexes, or the text of a focused widget. */
export function gridFocus(): string | null {
  const active = document.activeElement as HTMLElement | null
  const cell = active?.closest<HTMLTableCellElement>('td, th')
  const row = active?.closest<HTMLTableRowElement>('tr')
  if (!row) return null
  const place = cell
    ? `${row.rowIndex}:${cell.cellIndex}`
    : `row ${row.rowIndex}`
  return active !== cell && active !== row
    ? `${place} ${active!.textContent?.trim() || active!.localName}`
    : place
}

export function visibleRows(): string[] {
  return [...document.querySelectorAll<HTMLTableRowElement>('tbody tr')]
    .filter((r) => !r.hidden)
    .map((r) => r.id)
}

export function tabStops(): string[] {
  return [...document.querySelectorAll<HTMLElement>('[tabindex="0"]')].map(
    (e) => e.id || e.textContent!.trim(),
  )
}

export function treeFocus(): string | null {
  const active = document.activeElement as HTMLElement | null
  if (!active?.closest('[role=tree]')) return null
  const text = [...active.childNodes]
    .filter((n) => n.nodeType === Node.TEXT_NODE)
    .map((n) => n.textContent!.trim())
    .join('')
  return `${active.localName} ${text || active.textContent!.trim()}`
}

export function visibleItems(): string[] {
  return [...document.querySelectorAll<HTMLElement>('[role=treeitem]')]
    .filter(
      (i) =>
        !i.closest('li')!.hidden &&
        !i.closest('li')!.parentElement!.closest('li')?.hidden,
    )
    .map((i) => i.id)
}

export function carouselState() {
  const slides = [
    ...document.querySelectorAll<HTMLElement>('[data-carousel-slides] > *'),
  ]
  const toggle = document.querySelector('[data-carousel-toggle]')
  const status = document.querySelector('[data-panel~=carousel] [role=status]')
  return {
    current: slides.findIndex((s) => s.hasAttribute('data-current')),
    labels: slides.map((s) => s.getAttribute('aria-label')),
    toggle: toggle?.getAttribute('aria-label') ?? null,
    live: status?.getAttribute('aria-live') ?? null,
    status: status?.textContent ?? null,
    scrollLeft: document.querySelector('[data-carousel-slides]')!.scrollLeft,
  }
}

export function splitterState() {
  const sep = document.querySelector<HTMLElement>('[data-panel=splitter]')!
  return {
    role: sep.getAttribute('role'),
    now: sep.getAttribute('aria-valuenow'),
    size: sep.parentElement!.style.getPropertyValue('--splitter-size'),
    width: Math.round(
      document
        .getElementById(sep.getAttribute('aria-controls')!)!
        .getBoundingClientRect().width,
    ),
    collapsed: sep.hasAttribute('data-collapsed'),
  }
}

/**
 * Layer 0 back: the markup after a panel connected and ended, compared
 * with what the server sent, attributes in any order.
 */
export function roundTrip(html: string): {
  same: boolean
  before: string
  after: string
} {
  document.body.innerHTML = html
  const before = canonical(document.body)
  setupAndEnd(html)
  const after = canonical(document.body)
  return { same: before === after, before, after }
}

function canonical(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE)
    return JSON.stringify(node.textContent!.trim())
  if (!(node instanceof Element)) return ''
  const attributes = [...node.attributes]
    .map((a) => `${a.name}=${JSON.stringify(a.value)}`)
    .sort()
  const children = [...node.childNodes].map(canonical).filter(Boolean)
  return `<${node.localName} ${attributes.join(' ')}>${children.join('')}</${node.localName}>`
}

/** A click on something inside a panel reaches it (gesture must not capture the pointer). */
export function clicksInside(selector: string): boolean {
  let clicked = false
  const target = document.querySelector<HTMLElement>(selector)!
  target.addEventListener(
    'click',
    () => {
      clicked = true
    },
    { once: true },
  )
  ;(window as any).__clickCheck = () => clicked
  return true
}

export function wasClicked(): boolean {
  return (window as any).__clickCheck()
}

/** A select changed by other hands (the app sets a value and fires change, as the platform asks). */
export function setSelect(selector: string, value: string): void {
  const select = document.querySelector<HTMLSelectElement>(selector)!
  select.value = value
  select.dispatchEvent(new Event('change', { bubbles: true }))
}

export function hiddenFlags(selector: string): boolean[] {
  const options = [...document.querySelectorAll<HTMLElement>(selector)]
  return options.map((o) => o.hidden === true)
}

export function appendOption(selector: string, text: string): void {
  document
    .querySelector(selector)!
    .insertAdjacentHTML('beforeend', `<li>${text}</li>`)
}

export function focusedId(): string | null {
  return document.activeElement?.id ?? null
}

/** attach with a signal already aborted connects nothing. */
export function attachAborted(html: string): { connected: boolean } {
  document.body.innerHTML = html
  const controller = new AbortController()
  controller.abort()
  attach(document.body, panels, { signal: controller.signal })
  return { connected: document.body.querySelector('[role]') !== null }
}

export function openPopover(id: string): void {
  ;(document.getElementById(id) as HTMLElement).showPopover()
}

export function closeTopIds(): string[] {
  requestCloseTop()
  return [...document.querySelectorAll('dialog, [popover]')]
    .filter((el) => (el as HTMLElement).matches(':modal, :popover-open'))
    .map((el) => el.id)
}

/** A click with no pointer behind it, as assistive technology sends it. */
export function syntheticClick(selector: string): void {
  document.querySelector<HTMLElement>(selector)!.click()
}
