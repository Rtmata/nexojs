/** splitBitmapText without a GPU: the parts draw the same glyphs where the whole text drew them. */
import { expect, test } from 'bun:test'
import { add } from '../line/tree'
import type { QuadBackend } from './backend'
import { draw } from './draw'
import type { BitmapFont } from './font/bitmap-font'
import { bitmapText } from './font/bitmap-text'
import { group as makeGroup } from './nodes'
import { renderer } from './renderer'
import { splitBitmapText } from './split-text'
import { WITHOUT_GPU_FILTERS } from './test-backend.fixture'

const life = { signal: new AbortController().signal }

const font = {
  atlas: { width: 64, height: 64 },
  glyphs: {
    a: { rect: [0, 0, 6, 8], offset: [1, 2], advance: 8 },
    b: { rect: [8, 0, 7, 9], offset: [0, 1], advance: 10 },
    ' ': { rect: [0, 0, 0, 0], offset: [0, 0], advance: 4 },
  },
  fontSize: 16,
  lineHeight: 20,
  base: 20,
  distanceRange: 4,
  kernings: {},
  fontFamily: 'test',
  signal: life.signal,
  PLACEHOLDER_origin: 'drawn',
} as unknown as BitmapFont

/** Every glyph quad a draw hands the backend, its corners rounded. */
function quadsOf(node: Parameters<typeof draw>[1]) {
  const corners: number[][] = []
  const backend = {
    ...WITHOUT_GPU_FILTERS,
    batch: () => ({}),
    addQuad: (_b: unknown, _t: unknown, quad: { corners: number[] }) =>
      void corners.push(quad.corners.map((v) => Math.round(v * 1e6) / 1e6 + 0)),
    addTriangles: () => {},
    flush: () => {},
    texture: () => font.atlas,
    upload: () => {},
    SDF_FRAGMENT: '',
  } as unknown as QuadBackend<null>
  draw(renderer(null, { ...life, backend }), node)
  return corners
}

/** Two lines, centred, anchored in the middle, placed, turned and scaled. */
const whole = () =>
  bitmapText(font, 'ab  ba\nab', {
    fontSize: 32,
    fill: 0xffffff,
    align: 'center',
    anchor: [0.5, 0.5],
    x: 100,
    y: 50,
    rotation: 0.3,
    scaleX: 1.5,
  })

test('every character drawn by itself lands where the whole text drew it, whatever the anchors', () => {
  const expected = quadsOf(whole())
  for (const anchors of [
    {},
    { charAnchor: [0.5, 1], wordAnchor: [0.5, 0.5], lineAnchor: [1, 0] },
  ] as const) {
    const split = splitBitmapText(whole(), { add, ...life, ...anchors })
    expect(quadsOf(split.group)).toEqual(expected)
  }
})

test('kerned, every character still lands where the whole text drew it', () => {
  const kerned = { ...font, kernings: { ab: -3, ba: 2, ' b': 1 } }
  const make = () =>
    bitmapText(kerned, 'ab  ba\nab', {
      fontSize: 32,
      fill: 0xffffff,
      align: 'right',
    })
  const expected = quadsOf(make())
  const split = splitBitmapText(make(), { add, ...life, charAnchor: [1, 1] })
  expect(quadsOf(split.group)).toEqual(expected)
})

test('chars, words and lines are the parts, in reading order; spaces have no node', () => {
  const { group, chars, words, lines } = splitBitmapText(whole(), {
    add,
    ...life,
  })
  expect(chars.map((c) => c.content).join('')).toBe('abbaab')
  expect(words.map((w) => w.children.length)).toEqual([2, 2, 2])
  expect(lines.map((l) => l.children.length)).toEqual([2, 1])
  expect(group.children).toEqual(lines)
  expect(chars.every((c) => c.kind === 'bitmapText' && c.font === font)).toBe(
    true,
  )
})

test('the group stands where the text stood; the text is left as it was', () => {
  const node = whole()
  const before = JSON.stringify(node)
  const { group } = splitBitmapText(node, { add, ...life })
  expect(JSON.stringify(node)).toBe(before)
  expect(group).toMatchObject({ x: 100, y: 50, rotation: 0.3, scaleX: 1.5 })
  expect(group.listeners).not.toBe(node.listeners)
})

test('a part’s anchor is the point at its x, y: a character turns around it', () => {
  const { chars } = splitBitmapText(
    bitmapText(font, 'a', { fontSize: 16, fill: 0xffffff }),
    { add, ...life, charAnchor: [0.5, 1] },
  )
  expect(chars[0]!.anchor).toEqual([0.5, 1])
  expect([chars[0]!.x, chars[0]!.y]).toEqual([4, 20]) // the middle of its 8 wide advance, the bottom of its 20 high line
})

test('the parts go in their groups with line’s add: one is in a group, until the signal takes it out', () => {
  const stop = new AbortController()
  const { chars, words } = splitBitmapText(whole(), {
    add,
    signal: stop.signal,
  })
  expect(() => add(makeGroup(), chars[0]!, life)).toThrow(
    'line: this node is already in a group; remove it from there first',
  )
  stop.abort()
  expect(words[0]!.children).toEqual([])
  add(makeGroup(), chars[0]!, life)
})
