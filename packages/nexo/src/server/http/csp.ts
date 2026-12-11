/**
 * What a policy written into a page's `<meta http-equiv="Content-Security-Policy">`
 * can't hold: windmill's build leaves these out of the `<meta>` of the
 * pages it renders, and keep sends only these in the header of those
 * pages. Browsers ignore them in a `<meta>` (CSP Level 3, "the meta
 * element"): who may frame the page, where violations are reported, and
 * a sandbox.
 */
export const HEADER_ONLY_DIRECTIVES: ReadonlySet<string> = new Set([
  'frame-ancestors',
  'report-to',
  'report-uri',
  'sandbox',
])
