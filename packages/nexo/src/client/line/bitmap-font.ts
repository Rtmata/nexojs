/** One character in a bitmap font's picture: where, how far it sits from the pen, and how far it moves it. */
export interface Glyph {
  /** `[x, y, width, height]` in the picture's pixels; width 0 for a blank (a space). */
  readonly rect: readonly [number, number, number, number]
  /** From the pen on the line's top to the rect's top left, in the font's pixels. */
  readonly offset: readonly [number, number]
  /** How far the pen moves on, in the font's pixels. */
  readonly advance: number
}

/**
 * A bitmap font as plain data: its characters in one picture, and what
 * each needs to be laid out. island's `bitmapFont` makes one in the
 * browser, line's `loadBitmapFont` reads one from a `.fnt` file; island's
 * `bitmapText` draws either.
 */
export interface BitmapFont {
  /**
   * The characters' picture. With a `distanceRange`, signed distances in
   * the red channel, 0.5 at the glyph's edge; without one, plain pixels.
   */
  readonly atlas: OffscreenCanvas | HTMLCanvasElement | ImageBitmap
  readonly glyphs: Readonly<Record<string, Glyph>>
  /** How much the pen moves on between two characters, past the first's advance, by the two together (`'AV'`): in the font's pixels. */
  readonly kernings: Readonly<Record<string, number>>
  /** The size the glyphs were drawn at, in pixels. */
  readonly fontSize: number
  readonly lineHeight: number
  /**
   * From a line's top to its baseline, in the font's pixels, as BMFont's
   * `base`. Lines are moved down by `lineHeight - base`, as Pixi places a
   * font file's lines. A file without it, and a font island draws, give
   * their `lineHeight`: lines not moved.
   */
  readonly base: number
  /**
   * How many pixels of distance the picture holds on each side of an
   * edge: drawn sharp at any size. `null`: a picture of plain pixels (a
   * pixel font), drawn as it is, crisp at whole sizes.
   */
  readonly distanceRange: number | null
  /**
   * Where the font came from: `file`, read from a `.fnt` (`loadBitmapFont`);
   * `drawn`, drawn by island's `bitmapFont`. Pixi centres a file's glyphs
   * in its own line height, which a drawn font's isn't made for.
   */
  readonly origin: 'file' | 'drawn'
  /** The font's name, to name it in messages. */
  readonly fontFamily: string
  /** Ends the font: the textures made from its picture are freed. */
  readonly signal: AbortSignal
}

/** What a `.fnt` file says: where its picture is, and the font without it. */
export interface BitmapFontSheet extends Omit<BitmapFont, 'atlas' | 'signal'> {
  /** The picture's URL, resolved against the font file's own. */
  readonly image: string
}

/**
 * An AngelCode BMFont file, in its text or its XML form, read into a
 * font: its one page, characters, kerning pairs and distance field. A
 * font of several pages is refused (one picture per font), and so is a
 * multi-channel distance field (msdf): only plain pixels and a single
 * channel (sdf) are drawn.
 */
export function readBitmapFont(text: string, url: string): BitmapFontSheet {
  const tags = tagsOf(text)
  const one = (name: string) => tags.find((tag) => tag.name === name)?.values
  const [info, common, page] = [one('info'), one('common'), one('page')]
  if (!info || !common || !page)
    throw new Error(
      `line: ${url} is not a BMFont .fnt file (text or XML): it has no info, common or page`,
    )
  const pages = Number(common.pages ?? 1)
  if (pages > 1)
    throw new Error(
      `line: ${url} spreads its characters over ${pages} pages; pack the font into one page`,
    )
  const glyphs: Record<string, Glyph> = {}
  const kernings: Record<string, number> = {}
  for (const { name, values } of tags) {
    const n = (key: string) => Number(values[key] ?? 0)
    // BMFont's glyph for characters the font lacks is id -1, no character:
    // left out, and its kernings too
    if (name === 'char' && n('id') >= 0)
      glyphs[String.fromCodePoint(n('id'))] = {
        rect: [n('x'), n('y'), n('width'), n('height')],
        offset: [n('xoffset'), n('yoffset')],
        advance: n('xadvance'),
      }
    if (name === 'kerning' && n('first') >= 0 && n('second') >= 0) {
      const pair = String.fromCodePoint(n('first'), n('second'))
      kernings[pair] = n('amount')
    }
  }
  const lineHeight = required(common, 'lineHeight', url)
  return {
    image: new URL(page.file ?? '', url).href,
    glyphs,
    kernings,
    fontSize: Math.abs(required(info, 'size', url)), // BMFont writes a negative size when it matched the character height
    lineHeight,
    base: common.base === undefined ? lineHeight : Number(common.base),
    distanceRange: distanceRangeOf(one('distanceField'), url),
    fontFamily: info.face ?? url,
    origin: 'file',
  }
}

/** A single-channel distance field's range; none for plain pixels; anything else refused. */
function distanceRangeOf(
  field: Record<string, string> | undefined,
  url: string,
): number | null {
  if (!field || field.fieldType === 'none') return null
  if (field.fieldType === 'sdf') return required(field, 'distanceRange', url)
  throw new Error(
    `line: ${url}'s distance field is "${field.fieldType}"; a bitmap font is drawn from plain pixels or a single-channel "sdf": export it as one of those (multi-channel msdf isn't read)`,
  )
}

/** A number the font can't be laid out without: a file missing it, or with no number there, throws, naming it. */
function required(
  values: Record<string, string>,
  key: string,
  url: string,
): number {
  const written = values[key]
  if (written === undefined) throw new Error(`line: ${url} has no ${key}`)
  const value = Number(written)
  // Number('') is 0: an empty value is no number either
  if (written.trim() !== '' && Number.isFinite(value)) return value
  throw new Error(`line: ${url}'s ${key} is "${written}"; it's a number`)
}

/** One line of the text form, or one element of the XML form: its name and its `key=value` pairs. */
interface Tag {
  readonly name: string
  readonly values: Record<string, string>
}

/** Both forms are a name and `key=value` pairs: the text form one per line, the XML one per element. */
function tagsOf(text: string): Tag[] {
  const xml = text.trimStart().startsWith('<')
  const pattern = xml ? /<(\w+)([^>]*)>/g : /^(\w+)(.*)$/gm
  return [...text.matchAll(pattern)].map(([, name, rest]) => ({
    name: name!,
    values: Object.fromEntries(
      [...rest!.matchAll(/(\w+)=(?:"([^"]*)"|'([^']*)'|(\S+))/g)].map(
        ([, key, quoted, singleQuoted, bare]) => {
          const value = quoted ?? singleQuoted ?? bare!
          return [key!, xml ? unescaped(value) : value]
        },
      ),
    ),
  }))
}

/** XML's five named characters, as a file or a face name may hold them. */
function unescaped(value: string): string {
  const named: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
  }
  return value.replace(/&(amp|lt|gt|quot|apos);/g, (_, name) => named[name]!)
}
