import { panel } from '../panel'
import { INTERACTIVE, isRendered } from '../../focus/focusable'
import { Marks } from './marks'
import { takesText } from './typing'

/**
 * `focusgroup` (Open UI scoped-focusgroup explainer; shipped in Chrome 150):
 * arrow keys move focus among the group's items, the group is ONE tab stop,
 * and it remembers the last item on re-entry.
 *
 *   <div data-panel="focusgroup" focusgroup="toolbar inline wrap">…</div>
 *
 * GAP BRIDGE: Chromium 150+ does this natively (with the implied role in
 * its accessibility tree), Safari, Firefox and WebKitGTK don't (2026-12).
 * `'focusGroup' in HTMLElement.prototype` (camelCase) tells them apart
 * (measured: true in Chromium 156, false in WebKit 27.2 and Firefox 157),
 * so where it is true the panel does nothing; elsewhere it reads the same
 * standard attribute and handles the keys. Delete this panel when every
 * engine ships it; the markup stays.
 */
export const focusgroup = panel({
  connect(el, _params, { signal }) {
    if (hasFocusGroup()) return
    new FocusGroup(el as HTMLElement, readSpec(el), signal)
  },
})

/** Whether the platform has focusgroup itself: then no `FocusGroup` is built. */
export function hasFocusGroup(): boolean {
  return 'focusGroup' in HTMLElement.prototype
}

const BEHAVIORS = [
  'toolbar',
  'tablist',
  'radiogroup',
  'listbox',
  'menu',
  'menubar',
] as const

/** What `focusgroup="<behavior> [inline|block] [wrap|nowrap] [nomemory]"` asks for. */
export interface FocusSpec {
  /** Also the group's role where it has none: each behavior's minimum role is its own name. */
  behavior: (typeof BEHAVIORS)[number]
  axis: 'inline' | 'block' | 'both'
  wrap: boolean
  memory: boolean
}

export function readSpec(el: Element): FocusSpec {
  const words = (el.getAttribute('focusgroup') ?? '').split(/\s+/)
  const behavior = BEHAVIORS.find((b) => words.includes(b)) ?? 'toolbar'
  const memory = !words.includes('nomemory')
  return { behavior, axis: axisOf(words), wrap: wraps(behavior, words), memory }
}

function axisOf(words: string[]): FocusSpec['axis'] {
  if (words.includes('inline')) return 'inline'
  return words.includes('block') ? 'block' : 'both'
}

/** tablist and radiogroup wrap by default (APG); others only when asked. */
function wraps(behavior: string, words: string[]): boolean {
  if (words.includes('nowrap')) return false
  return (
    words.includes('wrap') ||
    behavior === 'tablist' ||
    behavior === 'radiogroup'
  )
}

const BLOCK: Record<string, number> = { ArrowUp: -1, ArrowDown: 1 }
const EDGES: Record<string, number> = { Home: -Infinity, End: Infinity }

/**
 * One group: its items, one tab stop among them, arrow keys between them.
 * Items that come later, or that show, hide or are disabled later, get
 * into the roving order or out of it (a MutationObserver). Where the
 * platform has focusgroup (`hasFocusGroup()`), don't build one: the
 * platform's own does this.
 */
export class FocusGroup {
  private readonly marks = new Marks()
  private current?: HTMLElement

  constructor(
    private readonly el: HTMLElement,
    private readonly spec: FocusSpec,
    signal: AbortSignal,
  ) {
    this.marks.default(el, 'role', spec.behavior) // each behavior's minimum role is its own name; never over native or explicit roles
    this.settle(this.start())
    el.addEventListener('keydown', (e) => this.key(e), { signal })
    el.addEventListener('focusin', (e) => this.focused(e), { signal })
    el.addEventListener('focusout', (e) => this.left(e), { signal })
    this.watch(signal)
  }

  private watch(signal: AbortSignal): void {
    const observer = new MutationObserver((records) => {
      this.marks.restoreRemoved(records, this.el)
      this.settle(this.current)
    })
    observer.observe(this.el, {
      childList: true,
      subtree: true,
      attributeFilter: ['hidden', 'disabled', 'inert', 'class', 'style'],
    })
    signal.addEventListener(
      'abort',
      () => {
        observer.disconnect()
        this.marks.restore()
      },
      { once: true },
    )
  }

  /** Items: focusable, enabled, not inside a nested group that opts out or is its own. */
  items(): HTMLElement[] {
    return [...this.el.querySelectorAll<HTMLElement>(INTERACTIVE)].filter(
      (item) => this.owns(item),
    )
  }

  /** Owned, enabled (a disabled fieldset included) and rendered: a hidden item would take the tab stop and lose the focus. */
  private owns(item: HTMLElement): boolean {
    if (item.matches(':disabled') || item.closest('[inert]')) return false
    if (!isRendered(item)) return false
    const group = item.parentElement?.closest('[focusgroup]')
    return group === this.el
  }

  /** On first entry: `focusgroupstart`, else the first item. */
  private start(): HTMLElement | undefined {
    const items = this.items()
    return items.find((i) => i.hasAttribute('focusgroupstart')) ?? items[0]
  }

  /**
   * The one tab stop: `tabindex=0` on it, `-1` on the rest (roving
   * tabindex). Written only where it changes: each write is a mutation, and
   * a panel that observes this subtree (indicator) and writes the group's
   * style, which this one observes, would wake the other forever.
   */
  settle(current: HTMLElement | undefined): void {
    const items = this.items()
    this.current = current && items.includes(current) ? current : items[0]
    for (const item of items) {
      const tabindex = item === this.current ? '0' : '-1'
      if (item.getAttribute('tabindex') !== tabindex)
        this.marks.set(item, 'tabindex', tabindex)
    }
  }

  private focused(event: FocusEvent): void {
    const item = this.itemAround(event.target as Element)
    if (item) this.settle(item)
  }

  /** Leaving the group with `nomemory`: the next entry starts over. */
  private left(event: FocusEvent): void {
    if (this.el.contains(event.relatedTarget as Node | null)) return
    if (!this.spec.memory) this.settle(this.start())
  }

  /** The item of this group the target is (or is inside); none for a nested group's. */
  private itemAround(target: Element): HTMLElement | undefined {
    const group = target.closest('[focusgroup]')
    if (group !== this.el) return undefined
    return this.items().find((item) => item.contains(target))
  }

  private key(event: KeyboardEvent): void {
    const from = this.itemAround(event.target as Element)
    const step = this.stepFor(event.key)
    if (!from || step === undefined || takesText(event.target)) return
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const next = this.target(step, from)
    if (!next) return
    event.preventDefault()
    this.settle(next)
    next.focus()
  }

  /** -1 / +1 for arrows on the group's axis, ±Infinity for Home / End. */
  private stepFor(key: string): number | undefined {
    return this.arrows()[key] ?? EDGES[key]
  }

  /** The axis's arrows; inline ones turn around right-to-left. */
  private arrows(): Record<string, number> {
    const rtl = getComputedStyle(this.el).direction === 'rtl'
    const inline = { ArrowLeft: rtl ? 1 : -1, ArrowRight: rtl ? -1 : 1 }
    if (this.spec.axis === 'inline') return inline
    return this.spec.axis === 'block' ? BLOCK : { ...inline, ...BLOCK }
  }

  private target(step: number, from: HTMLElement): HTMLElement | undefined {
    const items = this.items()
    if (step === -Infinity) return items[0]
    if (step === Infinity) return items.at(-1)
    const at = items.indexOf(from) + step
    if (at >= 0 && at < items.length) return items[at]
    return this.spec.wrap
      ? items[(at + items.length) % items.length]
      : undefined
  }
}
