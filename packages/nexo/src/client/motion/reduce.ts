import { followed } from './followed'

/** The visitor's motion preference, as the browser states it. */
export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'

/**
 * Whether the visitor asked for less motion, read now (it can change while
 * the page is open). WAAPI animations and theater's own ignore CSS
 * `@media`, so theater asks when each animation starts. In a worker,
 * where there is no `matchMedia`, it is what the page last posted
 * (`followMotion`), or no until it posts.
 *
 *   if (reducedMotion()) …
 */
export function reducedMotion(): boolean {
  if (typeof matchMedia === 'undefined') return followed.reduced
  return matchMedia(REDUCED_MOTION_QUERY).matches
}
