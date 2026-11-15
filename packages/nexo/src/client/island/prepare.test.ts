/** prepare without a GPU: what it makes, and that it draws nothing. */
import { expect, test } from 'bun:test'
import { add } from '../line/tree'
import type { QuadBackend } from './backend'
import { draw } from './draw'
import type { BitmapFont } from './font/bitmap-font'
import { bitmapText } from './font/bitmap-text'
import { group, sprite } from './nodes'
import { prepare } from './prepare'
import { renderer } from './renderer'
import { WITHOUT_GPU_FILTERS } from './test-backend.fixture'

const life = { signal: new AbortController().signal }
const box = { width: 10, height: 10 }

/** A renderer on a 100 × 100 surface that counts the batches and textures it makes, and what it draws. */
function recording() {
  const made = {
    batches: [] as (string | undefined)[],
    textures: [] as unknown[],
  }
  const drawn = { quads: 0, flushes: 0 }
  const backend = {
    ...WITHOUT_GPU_FILTERS,
    batch: (_gpu: unknown, options: { fragment?: string }) => (
      made.batches.push(options.fragment ?? 'plain'),
      {}
    ),
    addQuad: () => void drawn.quads++,
    addTriangles: () => void drawn.quads++,
    flush: () => void drawn.flushes++,
    texture: (_gpu: unknown, source: unknown) => (
      made.textures.push(source),
      box
    ),
    upload: () => {},
    SDF_FRAGMENT: 'sdf',
  } as unknown as QuadBackend<null>
  const view = renderer(null, { ...life, backend })
  return { view, made, drawn }
}

test('prepare makes the batches a draw would use, and draws nothing', () => {
  const { view, made, drawn } = recording()
  const stage = group()
  add(stage, sprite(box), life)
  prepare(view, stage)
  expect(made.batches).toEqual(['plain'])
  expect(drawn).toEqual({ quads: 0, flushes: 0 })
  draw(view, stage)
  expect(made.batches).toHaveLength(1) // the draw uses what prepare made
})

test('what is off the target now is prepared too, culled or not', () => {
  const { view, made } = recording()
  const stage = group()
  add(stage, sprite(box, { x: 500, cullable: true }), life)
  prepare(view, stage)
  expect(made.batches).toEqual(['plain'])
})

test('nodes in a layer are prepared too: a bitmap text’s atlas and its batch', () => {
  const { view, made } = recording()
  const atlas = { width: 64, height: 64 }
  const font = {
    atlas,
    glyphs: { a: { rect: [0, 0, 8, 8], offset: [0, 0], advance: 8 } },
    fontSize: 16,
    lineHeight: 16,
    distanceRange: 4,
    kernings: {},
    fontFamily: 'test',
    signal: life.signal,
  } as unknown as BitmapFont
  const stage = group()
  add(stage, bitmapText(font, 'a', { layer: 'names', fill: 0xffffff }), life)
  prepare(view, stage)
  expect(made.textures).toEqual([atlas])
  expect(made.batches).toEqual(['sdf'])
})
