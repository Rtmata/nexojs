import { createHash } from 'node:crypto'
import {
  HEADER_ONLY_DIRECTIVES,
  nonceToHashes,
  type PageHashes,
} from '../http/csp'

/** What a page built ahead of time becomes: its HTML, what of its policy still goes in the header, and its hashes. */
export interface BuiltPage {
  /** The page without nonces, each built script with its `integrity`, the policy in a `<meta>` when it had one. */
  html: string
  /** What a `<meta>` can't carry (`frame-ancestors 'none'`), for keep and a static host to send; `null` when nothing is left. */
  header: string | null
  /** What the page names by hash: its inline scripts and built scripts, its inline styles. */
  hashes: PageHashes
}

/**
 * A rendered page made the same for every visitor: a nonce is minted per
 * answer, so each `nonce` attribute is taken off, each `<script src>` that
 * names a built file gets the `integrity` its bytes give (`integrityOf`),
 * and the policy the page was answered with (`policy`, its
 * `Content-Security-Policy` header) goes into a `<meta http-equiv>` at the
 * top of `<head>`, each nonce in it replaced by the page's hashes (see
 * `nonceToHashes`): so `'strict-dynamic'`, which ignores `'self'`, still
 * lets the page's own scripts run. What a `<meta>` can't carry stays out of
 * it, in `header`. Without a policy only the nonces go.
 *
 *   policyInPage('<script nonce="ab12">go()</script>', "script-src 'nonce-ab12'", () => null)
 *   // { html: '<meta http-equiv="Content-Security-Policy" content="script-src \'sha256-…\'"><script>go()</script>', header: null, hashes: … }
 */
export function policyInPage(
  html: string,
  policy: string | null,
  integrityOf: (src: string) => string | null,
): BuiltPage {
  // every start tag without its nonce, each built script with its integrity, and the text of each inline script and style hashed (comments left as they are)
  const scripts: string[] = []
  const styles: string[] = []
  const bare = html.replace(
    PIECES,
    (piece, raw?: string, attributes?: string, text?: string) => {
      if (piece.startsWith('<!--')) return piece
      if (raw === undefined) return withoutNonce(piece)
      let written = withoutNonce(attributes!)
      const src = SRC.exec(attributes!)
      const integrity = src && integrityOf(src[1] ?? src[2] ?? src[3]!)
      if (raw.toLowerCase() === 'style') styles.push(hashOf(text!))
      else if (!src)
        scripts.push(hashOf(text!)) // an inline script
      else if (integrity && !/\sintegrity\s*=/i.test(attributes!)) {
        // a built script: named by the hash its integrity checks
        scripts.push(integrity)
        written = `${written.trimEnd()} integrity="${integrity}"`
      }
      return `<${raw}${written}>${text}</${raw}>`
    },
  )
  const hashes = { scripts, styles }
  if (policy === null) return { html: bare, header: null, hashes }

  // the policy split: what a <meta> carries, with the hashes for the nonce, and what only a header can
  const inMeta: string[] = []
  const inHeader: string[] = []
  for (const written of nonceToHashes(policy, hashes)) {
    if (HEADER_ONLY_DIRECTIVES.has(written.split(' ')[0]!))
      inHeader.push(written)
    else inMeta.push(written)
  }
  const meta = `<meta http-equiv="Content-Security-Policy" content="${escapeAttribute(inMeta.join('; '))}">`

  // the <meta> before anything it covers: after <meta charset> (which must stay in the first 1024 bytes), else at the top of <head>, else first (the parser opens <head> for it)
  const charset = /<meta\s[^>]*charset\s*=[^>]*>/i.exec(bare)
  const head = /<head(\s[^>]*)?>/i.exec(bare)
  const doctype = /^\s*<!doctype[^>]*>/i.exec(bare)
  const at = charset
    ? charset.index + charset[0].length
    : head
      ? head.index + head[0].length
      : (doctype?.[0].length ?? 0)
  return {
    html: bare.slice(0, at) + meta + bare.slice(at),
    header: inHeader.length > 0 ? inHeader.join('; ') : null,
    hashes,
  }
}

/** One attribute, as `linksIn` reads them: its name, then a value double-quoted, single-quoted or bare. */
const ATTRIBUTE = String.raw`\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>\x60]+))?`

/** A `src` attribute among a tag's attributes, its value double-quoted, single-quoted or bare. */
const SRC = /\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>\x60]+))/i

/** A comment, a `<script>` or `<style>` with its text, or any other start tag. */
const PIECES = new RegExp(
  String.raw`<!--[\s\S]*?-->|<(script|style)((?:${ATTRIBUTE})*\s*)>([\s\S]*?)<\/\1\s*>|<[a-zA-Z][\w-]*(?:${ATTRIBUTE})*\s*\/?>`,
  'gi',
)

/** A start tag (or its attributes) without its `nonce` attribute: read attribute by attribute, so a value that holds the word stays. */
function withoutNonce(tag: string): string {
  return tag.replace(new RegExp(ATTRIBUTE, 'g'), (attribute) =>
    /^\s+nonce(?![^\s=])/i.test(attribute) ? '' : attribute,
  )
}

/** A CSP hash for an inline script's or style's text, as browsers compute it: sha256 of its UTF-8 bytes, base64. */
function hashOf(text: string): string {
  return `sha256-${createHash('sha256').update(text).digest('base64')}`
}

function escapeAttribute(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
}
