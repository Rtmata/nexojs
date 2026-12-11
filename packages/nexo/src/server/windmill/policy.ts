import { createHash } from 'node:crypto'
import { HEADER_ONLY_DIRECTIVES } from '../http/csp'

/** What a page built ahead of time becomes: its HTML, and what of its policy still goes in the header. */
export interface BuiltPage {
  /** The page without nonces, with its policy in a `<meta>` when it had one. */
  html: string
  /** What a `<meta>` can't carry (`frame-ancestors 'none'`), for keep and a static host to send; `null` when nothing is left. */
  header: string | null
}

/**
 * A rendered page made the same for every visitor: a nonce is minted per
 * answer, so each `nonce` attribute is taken off, and the policy the page
 * was answered with (`policy`, its `Content-Security-Policy` header) goes
 * into a `<meta http-equiv>` at the top of `<head>`, each nonce in it
 * replaced by the hashes of the page's own inline scripts (in the script
 * directives) and styles (in the style directives; both in
 * `default-src`). What a `<meta>` can't carry stays out of it, in
 * `header`. Without a policy only the nonces go.
 *
 *   policyInPage('<script nonce="ab12">go()</script>', "script-src 'nonce-ab12'")
 *   // { html: '<meta http-equiv="Content-Security-Policy" content="script-src \'sha256-…\'"><script>go()</script>', header: null }
 */
export function policyInPage(html: string, policy: string | null): BuiltPage {
  // every start tag without its nonce, and the text of each inline script and style hashed (comments left as they are)
  const scripts: string[] = []
  const styles: string[] = []
  const bare = html.replace(
    PIECES,
    (piece, raw?: string, attributes?: string, text?: string) => {
      if (piece.startsWith('<!--')) return piece
      if (raw === undefined) return withoutNonce(piece)
      const name = raw.toLowerCase()
      if (name === 'style') styles.push(hashOf(text!))
      else if (!/\ssrc\s*=/i.test(attributes!)) scripts.push(hashOf(text!))
      return `<${raw}${withoutNonce(attributes!)}>${text}</${raw}>`
    },
  )
  if (policy === null) return { html: bare, header: null }

  // the policy split: what a <meta> carries, with the hashes for the nonce, and what only a header can
  const inMeta: string[] = []
  const inHeader: string[] = []
  for (const written of policy.split(';')) {
    const [name, ...sources] = written.trim().split(/\s+/)
    if (!name) continue
    if (HEADER_ONLY_DIRECTIVES.has(name)) {
      inHeader.push(written.trim())
      continue
    }
    const hashes = [
      ...(name.startsWith('script') || name === 'default-src' ? scripts : []),
      ...(name.startsWith('style') || name === 'default-src' ? styles : []),
    ]
    const nonce = sources.findIndex((source) => source.startsWith("'nonce-"))
    const kept = sources.filter((source) => !source.startsWith("'nonce-"))
    if (nonce !== -1) kept.splice(nonce, 0, ...new Set(hashes))
    inMeta.push([name, ...kept].join(' '))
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
  }
}

/** One attribute, as `linksIn` reads them: its name, then a value double-quoted, single-quoted or bare. */
const ATTRIBUTE = String.raw`\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>\x60]+))?`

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

/** A CSP hash source for an inline script's or style's text, as browsers compute it: sha256 of its UTF-8 bytes, base64. */
function hashOf(text: string): string {
  return `'sha256-${createHash('sha256').update(text).digest('base64')}'`
}

function escapeAttribute(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
}
