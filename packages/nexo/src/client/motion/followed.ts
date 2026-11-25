/**
 * The page's motion as a worker last heard it: theater's `followMotion`
 * writes it from what the page's `forwardMotion` posts, and theater reads
 * it where there is no page to read (no `document`, no `matchMedia`).
 * Module-level on purpose: one per worker, as a page has one `<html>`
 * and one preference. Speed 1 and no reduced motion until the first
 * message, as a page where nobody set either.
 */
export const followed = { speed: 1, reduced: false }
