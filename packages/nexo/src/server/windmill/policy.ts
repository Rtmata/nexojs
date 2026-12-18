import { createHash } from 'node:crypto'
import {
  HEADER_ONLY_DIRECTIVES,
  nonceToHashes,
  type PageHashes,
} from '../http/csp'

/** What a page built ahead of time becomes: its HTML, what of its policy still goes in the header, and the hashes of its report-only policy. */
export interface BuiltPage {
  /** The page without nonces, each built script with its `integrity`, the policy in a `<meta>` when it had one. */
  html: string
  /** What a `<meta>` can't carry (`frame-ancestors 'none'`), for keep and a static host to send; `null` when nothing is left. */
  header: string | null
  /** What the report-only policy names by hash, for keep to write its header with: the inline scripts and styles that carried its own nonce, the built scripts and their chunks, the import map. */
  reportOnlyHashes: PageHashes
}

/** The policies a page was answered with, each `null` when it had none. */
export interface AnsweredPolicies {
  /** Its `Content-Security-Policy` header. */
  enforced: string | null
  /** Its `Content-Security-Policy-Report-Only` header, which stays a header (a `<meta>` can't report only). */
  reportOnly: string | null
}

/** What the build knows of the scripts it made, by the URL a page names them at (`/_built/client-5f3a9c.js`). */
export interface BuiltScripts {
  /** The `integrity` its bytes give (`sha256-…`), the hash a policy names it by too; `null` for anything the build didn't make. */
  integrityOf(src: string): string | null
  /** The chunks it imports, statically or with `import()`, at any depth. */
  chunksOf(src: string): readonly string[]
}

/**
 * A rendered page made the same for every visitor: a nonce is minted per
 * answer, so each `nonce` attribute is taken off, each `<script src>` that
 * names a built file gets the `integrity` its bytes give, and the policy
 * the page was answered with (its `Content-Security-Policy` header) goes
 * into a `<meta http-equiv>` at the top of `<head>`, each nonce in it
 * replaced by the page's hashes (see `nonceToHashes`): the inline scripts
 * and styles that carried that policy's nonce (one without it was blocked
 * live and stays blocked; one with the report-only policy's nonce only is
 * named by that policy alone), and each built script by its integrity. So
 * `'strict-dynamic'`, which ignores `'self'`, still lets the page's own
 * scripts run. When a policy names scripts by hash — the enforced one or
 * the report-only one, whose report then shows what enforcing it would
 * do — an import map right after the `<meta>` gives the `integrity` of
 * every chunk those scripts import, and the hashes name each chunk and the
 * map: under `'strict-dynamic'` a module loaded by `import … from` or
 * `import()` runs only with an integrity the policy names, and an import
 * map is the one place that gives it (a browser that doesn't read the
 * map's `integrity` loads the chunks without it). An import map the app
 * wrote itself is merged into that one and taken out of its place: its
 * `imports` and `scopes` as written, the chunks' integrity added where it
 * gives none (one it gave stays); a second one stays where it was (more
 * than one map is new and uneven in browsers). What a `<meta>` can't
 * carry stays out of it, in `header`. Without a policy only the nonces
 * go. Throws when the app's import map isn't a JSON object, its
 * `integrity` (if any) an object.
 *
 *   policyInPage('<script nonce="ab12">go()</script>', { enforced: "script-src 'nonce-ab12'", reportOnly: null }, scripts)
 *   // { html: '<meta http-equiv="Content-Security-Policy" content="script-src \'sha256-…\'"><script>go()</script>', header: null, reportOnlyHashes: … }
 */
export function policyInPage(
  html: string,
  { enforced, reportOnly }: AnsweredPolicies,
  built: BuiltScripts,
): BuiltPage {
  const scriptsByHash = [enforced, reportOnly].some(
    (policy) => policy !== null && namesScriptsByNonce(policy),
  )
  const nonces = new Set(
    [enforced, reportOnly].flatMap((policy) => noncesIn(policy ?? '')),
  )

  // every start tag without its nonce, each built script with its integrity, and the text of each inline script and style that carried the answer's nonce hashed (one without it was blocked live, and stays blocked), kept with that nonce; comments left as they are; under script hashes, the app's import map taken out, to be merged
  const scripts: Hashed[] = []
  const styles: Hashed[] = []
  const chunks = new Set<string>()
  const ownMaps: string[] = []
  const bare = html.replace(
    PIECES,
    (piece, tagName?: string, attributes?: string, text?: string) => {
      if (piece.startsWith('<!--')) return piece
      if (tagName === undefined) return withoutNonce(piece)
      const isImportMap =
        attributeOf(attributes!, 'type')?.trim().toLowerCase() === 'importmap'
      if (scriptsByHash && isImportMap && ownMaps.length === 0) {
        ownMaps.push(text!)
        return ''
      }
      let cleanAttributes = withoutNonce(attributes!)
      const url = attributeOf(attributes!, 'src')
      const integrity = url && built.integrityOf(url)
      const nonce = attributeOf(attributes!, 'nonce') ?? ''
      const carriesNonce = nonces.has(nonce)
      if (tagName.toLowerCase() === 'style') {
        if (carriesNonce) styles.push({ hash: hashOf(text!), nonce })
      } else if (url === null) {
        if (carriesNonce) scripts.push({ hash: hashOf(text!), nonce }) // an inline script
      } else if (integrity) {
        // a built script: named by the hash its integrity checks, the app's own if it wrote one
        for (const chunk of built.chunksOf(url)) chunks.add(chunk)
        const written = attributeOf(attributes!, 'integrity')
        if (written === null) {
          scripts.push({ hash: integrity, nonce: null })
          cleanAttributes = `${cleanAttributes.trimEnd()} integrity="${integrity}"`
        } else
          for (const hash of written.trim().split(/\s+/))
            scripts.push({ hash, nonce: null })
      }
      return `<${tagName}${cleanAttributes}>${text}</${tagName}>`
    },
  )
  // under script hashes, one import map: the app's own (if any) with the chunks' integrity added where it gives none, each chunk and the map named by hash; `<` written as \u003c, so a `</script>` in a URL can't end the element
  let importMap = ''
  if (scriptsByHash && (chunks.size > 0 || ownMaps.length > 0)) {
    const map = ownMaps.length > 0 ? importMapOf(ownMaps[0]!) : {}
    const integrity = { ...map.integrity }
    for (const chunk of [...chunks].sort()) {
      integrity[chunk] ??= built.integrityOf(chunk)!
      scripts.push({ hash: integrity[chunk], nonce: null })
    }
    const text = JSON.stringify({ ...map, integrity }).replaceAll(
      '<',
      '\\u003c',
    )
    scripts.push({ hash: hashOf(text), nonce: null })
    importMap = `<script type="importmap">${text}</script>`
  }
  // what each policy names by hash: an inline piece only for the policy whose nonce it carried (another policy's nonce never gets in by the hash); the built scripts, chunks and map for both
  const hashesOf = (policy: string | null): PageHashes => {
    const own = new Set(noncesIn(policy ?? ''))
    const named = (list: Hashed[]) =>
      list
        .filter(({ nonce }) => nonce === null || own.has(nonce))
        .map(({ hash }) => hash)
    return { scripts: named(scripts), styles: named(styles) }
  }

  // the enforced policy split: what a <meta> carries, with the hashes for the nonce, and what only a header can
  const inMeta: string[] = []
  const inHeader: string[] = []
  const directives =
    enforced === null ? [] : nonceToHashes(enforced, hashesOf(enforced))
  for (const written of directives) {
    if (HEADER_ONLY_DIRECTIVES.has(written.split(' ')[0]!))
      inHeader.push(written)
    else inMeta.push(written)
  }
  const meta =
    enforced === null
      ? ''
      : `<meta http-equiv="Content-Security-Policy" content="${escapeAttribute(inMeta.join('; '))}">`

  // the <meta> before anything it covers, the import map before any module: after <meta charset> (which must stay in the first 1024 bytes), else at the top of <head>, else first (the parser opens <head> for it)
  const charset = /<meta\s[^>]*charset\s*=[^>]*>/i.exec(bare)
  const head = /<head(\s[^>]*)?>/i.exec(bare)
  const doctype = /^\s*<!doctype[^>]*>/i.exec(bare)
  const at = charset
    ? charset.index + charset[0].length
    : head
      ? head.index + head[0].length
      : (doctype?.[0].length ?? 0)
  return {
    html: bare.slice(0, at) + meta + importMap + bare.slice(at),
    header: inHeader.length > 0 ? inHeader.join('; ') : null,
    reportOnlyHashes: hashesOf(reportOnly),
  }
}

/** One attribute, as `linksIn` reads them: its name, then a value double-quoted, single-quoted or bare. */
const ATTRIBUTE = String.raw`\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>\x60]+))?`

/** The value of an attribute among a tag's attributes (double-quoted, single-quoted or bare), or `null` without it. */
function attributeOf(attributes: string, name: string): string | null {
  const found = new RegExp(
    String.raw`\s${name}\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>\x60]+))`,
    'i',
  ).exec(attributes)
  return found && (found[1] ?? found[2] ?? found[3]!)
}

/** Whether a policy lets scripts run by a nonce, in a script directive or `default-src`: built, they run by hash instead. */
function namesScriptsByNonce(policy: string): boolean {
  return policy.split(';').some((directive) => {
    const [name, ...sources] = directive.trim().split(/\s+/)
    return (
      (name!.startsWith('script') || name === 'default-src') &&
      sources.some((source) => source.startsWith("'nonce-"))
    )
  })
}

/** A hash the page names, with the nonce its inline script or style carried; `null` for a built script, a chunk or the import map, which every policy names. */
interface Hashed {
  hash: string
  nonce: string | null
}

/** The nonces a policy names (`'nonce-ab12'` → `ab12`). */
function noncesIn(policy: string): string[] {
  return [...policy.matchAll(/'nonce-([^']*)'/g)].map((found) => found[1]!)
}

/** An import map as the build reads one: its `integrity` by URL, the rest (`imports`, `scopes`) passed on as written. */
interface ImportMap {
  integrity?: Record<string, string>
  [key: string]: unknown
}

/** The app's own import map read: a JSON object, its `integrity` (if any) an object of texts. */
function importMapOf(text: string): ImportMap {
  let map: unknown
  try {
    map = JSON.parse(text)
  } catch {
    map = null
  }
  if (!isImportMap(map))
    throw new Error(
      `has an import map that isn't a JSON object (its integrity, if it gives one, an object of texts); write it as one, and the build adds each chunk's integrity to it: ${text.trim().slice(0, 80)}`,
    )
  return map
}

function isImportMap(value: unknown): value is ImportMap {
  const isObject = (it: unknown): it is Record<string, unknown> =>
    typeof it === 'object' && it !== null && !Array.isArray(it)
  if (!isObject(value)) return false
  const { integrity } = value
  if (integrity === undefined) return true
  return (
    isObject(integrity) &&
    Object.values(integrity).every((hash) => typeof hash === 'string')
  )
}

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
