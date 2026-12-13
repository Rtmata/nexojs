/** The attributes that link a page to another URL, by the tag that has them. */
const LINKING: Readonly<Record<string, readonly string[]>> = {
  a: ['href'],
  area: ['href'],
  link: ['href'],
  script: ['src'],
  img: ['src', 'srcset'],
  source: ['src', 'srcset'],
  iframe: ['src'],
  embed: ['src'],
  audio: ['src'],
  video: ['src', 'poster'],
  track: ['src'],
  form: ['action'],
}

/** A start tag: its name, then its attributes (a quoted value may hold `>`). */
const TAG =
  /<([a-zA-Z][\w-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*\/?>/g

/** One attribute: its name and its value, double-quoted, single-quoted or bare. */
const ATTRIBUTE =
  /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g

/**
 * The URLs a page links to, as written in it: `href` (`a`, `area`,
 * `link`), `src` (`script`, `img`, `source`, `iframe`, `embed`, `audio`,
 * `video`, `track`), each URL of a `srcset`, `poster` and a form's
 * `action`. A small scan of the start tags, not a parser: comments and
 * what scripts and styles hold are skipped; a `<base>`, links a script
 * builds and `url()`s inside `style` are not seen.
 *
 *   linksIn('<a href="/en/games/pong">Pong</a>') // ['/en/games/pong']
 */
export function linksIn(html: string): string[] {
  const tags = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style)\b([^>]*)>[\s\S]*?<\/\1\s*>/gi, '<$1$2>')
  const links: string[] = []
  for (const [, name, attributes] of tags.matchAll(TAG)) {
    const wanted = LINKING[name!.toLowerCase()]
    if (!wanted || !attributes) continue
    for (const [, attribute, double, single, bare] of attributes.matchAll(
      ATTRIBUTE,
    )) {
      const value = double ?? single ?? bare
      const kind = attribute!.toLowerCase()
      if (value === undefined || !wanted.includes(kind)) continue
      const text = decodedEntities(value).trim()
      if (kind === 'srcset') links.push(...urlsOfSrcset(text))
      else links.push(text)
    }
  }
  return links
}

/**
 * `a.png 1x, b.png 2x` → `['a.png', 'b.png']`, read as HTML reads a
 * srcset: a URL runs to the next space, so a comma inside it stays
 * (`data:image/png;base64,AAAA 1x`); commas at its end close it; its
 * descriptors run to the next comma.
 */
function urlsOfSrcset(srcset: string): string[] {
  const urls: string[] = []
  let at = 0
  while (at < srcset.length) {
    // the URL: past spaces and commas, up to the next space; commas at its end close the candidate
    at += /^[\s,]*/.exec(srcset.slice(at))![0].length
    const url = /^\S*/.exec(srcset.slice(at))![0]
    at += url.length
    const trimmed = url.replace(/,+$/, '')
    if (trimmed !== '') urls.push(trimmed)
    if (trimmed !== url) continue

    // its descriptors (`2x`, `480w`), up to the next comma
    const comma = srcset.indexOf(',', at)
    at = comma === -1 ? srcset.length : comma + 1
  }
  return urls
}

/** The character references a URL in an attribute is likely to hold: `&amp;`, quotes, `&#…;`. */
function decodedEntities(value: string): string {
  return value.replace(
    /&(amp|quot|apos|lt|gt|#\d+|#x[0-9a-f]+);/gi,
    (reference, name: string) => {
      const lower = name.toLowerCase()
      if (lower.startsWith('#')) {
        const point = lower.startsWith('#x')
          ? parseInt(lower.slice(2), 16)
          : Number(lower.slice(1))
        return point <= LAST_CODE_POINT
          ? String.fromCodePoint(point)
          : reference // no character: as written, like a name it doesn't know
      }
      return NAMED[lower] ?? reference
    },
  )
}

/** Unicode's last code point: a reference past it names no character. */
const LAST_CODE_POINT = 0x10ffff

const NAMED: Readonly<Record<string, string>> = {
  amp: '&',
  quot: '"',
  apos: "'",
  lt: '<',
  gt: '>',
}
