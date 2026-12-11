/**
 * The names of the cookie keep's csrf check keeps its token in: keep
 * reads and writes it, and windmill's build sends it with each page it
 * renders, a token of its own in it, to find a page that writes the token.
 */

/** When the connection is secure (`__Host-`: no subdomain can plant it). */
export const SECURE_COOKIE = '__Host-csrf'

/** Over plain HTTP (a LAN address in development), where browsers refuse `__Host-`. */
export const PLAIN_COOKIE = 'csrf'
