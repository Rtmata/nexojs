/**
 * What can be interacted with, one list for every panel that asks (toast,
 * grid, tabs, focusgroup, feed): tabbable's candidates, with two of its
 * filters written in, a hidden input and a `<details>` whose own
 * `<summary>` is the control. Each panel filters on top what it needs
 * (feed: only what Tab reaches). `client/focus` keeps its own copy of the
 * same list, since modules don't import each other.
 */
export const INTERACTIVE = [
  'input:not([type=hidden])',
  'select',
  'textarea',
  'a[href]',
  'area[href]',
  'button',
  '[tabindex]',
  'audio[controls]',
  'video[controls]',
  '[contenteditable=""]',
  '[contenteditable="true" i]',
  '[contenteditable="plaintext-only" i]',
  'details > summary:first-of-type',
  'details:not(:has(> summary))',
].join(', ')

/** Rendered now: not `display: none` itself or inside, so it can take focus. */
export function isRendered(el: HTMLElement): boolean {
  return el.checkVisibility?.() ?? el.getClientRects().length > 0
}
