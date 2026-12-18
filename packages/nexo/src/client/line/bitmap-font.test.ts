import { expect, test } from 'bun:test'
import { readBitmapFont, type BitmapFontSheet } from './bitmap-font'

const url = 'http://museo.test/fonts/arcade/arcade.fnt'

/** The same small font as BMFont writes it in text: a space, A, V and the pair AV kerned. */
const TEXT = `info face="Arcade Mono" size=-8 bold=0 italic=0 padding=0,0,0,0 spacing=1,1
common lineHeight=10 base=8 scaleW=64 scaleH=16 pages=1 packed=0
page id=0 file="../arcade.png"
chars count=3
char id=32   x=0  y=0 width=0 height=0 xoffset=0 yoffset=8 xadvance=4 page=0 chnl=15
char id=65   x=1  y=0 width=6 height=8 xoffset=1 yoffset=0 xadvance=7 page=0 chnl=15
char id=86   x=8  y=0 width=6 height=8 xoffset=0 yoffset=1 xadvance=7 page=0 chnl=15
kernings count=1
kerning first=65 second=86 amount=-2
`

/** And in XML, with a character named as XML escapes it. */
const XML = `<?xml version="1.0"?>
<font>
  <info face="Arcade Mono" size="-8" bold="0"/>
  <common lineHeight="10" base="8" scaleW="64" scaleH="16" pages="1"/>
  <pages><page id="0" file="../arcade.png"/></pages>
  <chars count="3">
    <char id="32" x="0" y="0" width="0" height="0" xoffset="0" yoffset="8" xadvance="4" page="0" chnl="15"/>
    <char id="65" x="1" y="0" width="6" height="8" xoffset="1" yoffset="0" xadvance="7" page="0" chnl="15"/>
    <char id="86" x="8" y="0" width="6" height="8" xoffset="0" yoffset="1" xadvance="7" page="0" chnl="15"/>
  </chars>
  <kernings count="1"><kerning first="65" second="86" amount="-2"/></kernings>
</font>
`

const READ: BitmapFontSheet = {
  image: 'http://museo.test/fonts/arcade.png',
  glyphs: {
    ' ': { rect: [0, 0, 0, 0], offset: [0, 8], advance: 4 },
    A: { rect: [1, 0, 6, 8], offset: [1, 0], advance: 7 },
    V: { rect: [8, 0, 6, 8], offset: [0, 1], advance: 7 },
  },
  kernings: { AV: -2 },
  fontSize: 8,
  lineHeight: 10,
  base: 8,
  distanceRange: null,
  fontFamily: 'Arcade Mono',
  origin: 'file',
}

test('a .fnt in its text form: characters, kerning pairs, the picture against the file, plain pixels', () => {
  expect(readBitmapFont(TEXT, url)).toStrictEqual(READ)
})

test('the same font in its XML form reads the same', () => {
  expect(readBitmapFont(XML, url)).toStrictEqual(READ)
  const escaped = XML.replace('../arcade.png', 'a&amp;b.png')
  expect(readBitmapFont(escaped, url).image).toBe(
    'http://museo.test/fonts/arcade/a&b.png',
  )
})

test('a file without base gives its line height: its lines are not moved, as Pixi', () => {
  const noBase = TEXT.replace(' base=8', '')
  expect(readBitmapFont(noBase, url).base).toBe(10)
})

test("a single-channel distance field gives its range; Windows' line ends read too", () => {
  const sdf = `${TEXT}distanceField fieldType=sdf distanceRange=4\n`
  const read = readBitmapFont(sdf.replaceAll('\n', '\r\n'), url)
  expect(read.distanceRange).toBe(4)
  expect(read.fontFamily).toBe('Arcade Mono')
  const xml = XML.replace(
    '</font>',
    '<distanceField fieldType="sdf" distanceRange="6"/></font>',
  )
  expect(readBitmapFont(xml, url).distanceRange).toBe(6)
})

test('a multi-channel distance field (msdf) is refused, saying what is read', () => {
  const msdf = `${TEXT}distanceField fieldType=msdf distanceRange=4\n`
  expect(() => readBitmapFont(msdf, url)).toThrow(
    `line: ${url}'s distance field is "msdf"; a bitmap font is drawn from plain pixels or a single-channel "sdf": export it as one of those (multi-channel msdf isn't read)`,
  )
})

test('a font over several pages, and a file that is no .fnt, say so', () => {
  expect(() => readBitmapFont(TEXT.replace('pages=1', 'pages=2'), url)).toThrow(
    `line: ${url} spreads its characters over 2 pages; pack the font into one page`,
  )
  expect(() => readBitmapFont('{"frames": {}}', url)).toThrow(
    `line: ${url} is not a BMFont .fnt file (text or XML): it has no info, common or page`,
  )
})

test("BMFont's invalid-character glyph (id -1) and a kerning with it are left out, as no character has that code", () => {
  const withInvalid = TEXT.replace(
    'chars count=3',
    'chars count=4\nchar id=-1 x=20 y=0 width=6 height=8 xoffset=0 yoffset=0 xadvance=7 page=0 chnl=15',
  ).replace(
    'kernings count=1',
    'kernings count=2\nkerning first=-1 second=65 amount=1',
  )
  expect(readBitmapFont(withInvalid, url)).toStrictEqual(READ)
})

test('a file without its line height, size or distance range says which, instead of drawing nothing', () => {
  expect(() => readBitmapFont(TEXT.replace(' lineHeight=10', ''), url)).toThrow(
    `line: ${url} has no lineHeight`,
  )
  expect(() => readBitmapFont(TEXT.replace(' size=-8', ''), url)).toThrow(
    `line: ${url} has no size`,
  )
  const sdf = `${TEXT}distanceField fieldType=sdf\n`
  expect(() => readBitmapFont(sdf, url)).toThrow(
    `line: ${url} has no distanceRange`,
  )
})

test('a line height that is empty or no number says what it is, instead of laying lines out on each other', () => {
  expect(() =>
    readBitmapFont(TEXT.replace('lineHeight=10', 'lineHeight=""'), url),
  ).toThrow(`line: ${url}'s lineHeight is ""; it's a number`)
  expect(() =>
    readBitmapFont(TEXT.replace('lineHeight=10', 'lineHeight=abc'), url),
  ).toThrow(`line: ${url}'s lineHeight is "abc"; it's a number`)
})

test('XML with its attributes in single quotes reads the same', () => {
  expect(readBitmapFont(XML.replaceAll('"', "'"), url)).toStrictEqual(READ)
})
