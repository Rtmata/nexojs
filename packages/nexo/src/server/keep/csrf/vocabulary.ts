/**
 * The words keep's csrf check puts on the wire, in one place so the server, the
 * site's forms and the tests spell them the same way.
 */

export { PLAIN_COOKIE, SECURE_COOKIE } from '../../http/csrf-cookie'

/** The form field a site puts the token in: `<input type="hidden" name="_csrf" value={ctx.csrf.token} />`. */
export const FIELD = '_csrf'

/** The header a `fetch` without a form puts the token in. */
export const HEADER = 'x-csrf-token'
