/** prepare without a GPU: what it makes, and that it draws nothing. */
import { expect, test } from 'bun:test'
import { filter } from '../glass/filter'
import type { FilterPlan } from '../line/nodes'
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
    shaders: [] as string[],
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
    prepareFilters: (_gpu: unknown, plans: FilterPlan[]) =>
      made.shaders.push(
        ...plans.flatMap((p) =>
          [...p.passes, ...(p.screened ?? [])].map((pass) => pass.fragment),
        ),
      ),
    MASK_FRAGMENT: 'mask',
    BLEND_FRAGMENTS: { overlay: 'overlay' },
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

/** A one-glyph bitmap font over `atlas`. */
function fontOver(atlas: object): BitmapFont {
  return {
    atlas,
    glyphs: { a: { rect: [0, 0, 8, 8], offset: [0, 0], advance: 8 } },
    fontSize: 16,
    lineHeight: 16,
    distanceRange: 4,
    kernings: {},
    fontFamily: 'test',
    signal: life.signal,
  } as unknown as BitmapFont
}

test('a level fading in from alpha 0 is prepared, and a hidden node too: their atlases are made', () => {
  const { view, made } = recording()
  const [faded, hidden] = [
    { width: 64, height: 64 },
    { width: 32, height: 32 },
  ]
  const stage = group()
  const level = group({ alpha: 0 })
  add(stage, level, life)
  add(level, bitmapText(fontOver(faded), 'a', { fill: 0xffffff }), life)
  add(
    stage,
    bitmapText(fontOver(hidden), 'a', { visible: false, fill: 0xffffff }),
    life,
  )
  prepare(view, stage)
  expect(made.textures).toEqual([faded, hidden])
})

test('nodes in a layer are prepared too: a bitmap text’s atlas and its batch', () => {
  const { view, made } = recording()
  const atlas = { width: 64, height: 64 }
  const font = fontOver(atlas)
  const stage = group()
  add(stage, bitmapText(font, 'a', { layer: 'names', fill: 0xffffff }), life)
  prepare(view, stage)
  expect(made.textures).toEqual([atlas])
  expect(made.batches).toEqual(['sdf'])
})

test("prepare compiles the shaders a draw runs nodes through: filters', screened passes, a soft mask's, a blend mode's, a hidden node's too, each after what is inside it, as a draw", () => {
  const { view, made } = recording()
  const glow = {
    ...filter({ fragment: 'glow' }),
    make: () => ({
      passes: [{ fragment: 'glow' }],
      screened: [{ fragment: 'halo' }],
      padding: 0,
    }),
  }
  const stage = group()
  const inner = group({ filters: [filter({ fragment: 'inner' })] })
  add(stage, inner, life)
  add(inner, sprite(box, { filters: [glow] }), life)
  add(inner, sprite(box, { blendMode: 'overlay' }), life)
  add(stage, sprite(box, { mask: { node: sprite(box), soft: true } }), life)
  add(
    stage,
    sprite(box, { filters: [filter({ fragment: 'off', enabled: false })] }),
    life,
  )
  add(
    stage,
    sprite(box, { visible: false, filters: [filter({ fragment: 'hidden' })] }),
    life,
  )
  prepare(view, stage)
  expect(made.shaders).toEqual([
    'glow',
    'halo',
    'overlay',
    'inner',
    'mask',
    'hidden',
  ])
})
