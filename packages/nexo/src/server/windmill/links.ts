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

/** `a.png 1x, b.png 2x` → `['a.png', 'b.png']`. */
function urlsOfSrcset(srcset: string): string[] {
  return srcset
    .split(',')
    .map((candidate) => candidate.trim().split(/\s+/)[0]!)
    .filter((url) => url !== '')
}

/** The character references a URL in an attribute is likely to hold: `&amp;`, quotes, `&#…;`. */
function decodedEntities(value: string): string {
  return value.replace(
    /&(amp|quot|apos|lt|gt|#\d+|#x[0-9a-f]+);/gi,
    (reference, name: string) => {
      const lower = name.toLowerCase()
      if (lower.startsWith('#x'))
        return String.fromCodePoint(parseInt(lower.slice(2), 16))
      if (lower.startsWith('#'))
        return String.fromCodePoint(Number(lower.slice(1)))
      return NAMED[lower] ?? reference
    },
  )
}

const NAMED: Readonly<Record<string, string>> = {
  amp: '&',
  quot: '"',
  apos: "'",
  lt: '<',
  gt: '>',
}
