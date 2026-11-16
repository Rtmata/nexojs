/** tint without a GPU: what colour each kind of node hands the backend, multiplied down the tree with alpha. */
import { expect, test } from 'bun:test'
import { add } from '../line/tree'
import type { QuadBackend } from './backend'
import { draw } from './draw'
import { fill, graphics, rect } from './graphics'
import { generateTexture } from './generate'
import { group, nineSlice, sprite, tiling } from './nodes'
import { addParticle, particles } from './particles'
import { renderer } from './renderer'
import { premultipliedTint, tintOf } from './tint'
import { alongPath, triangles } from './triangles'
import { WITHOUT_GPU_FILTERS } from './test-backend.fixture'

const life = { signal: new AbortController().signal }
const box = { width: 10, height: 10 }

/** A renderer that keeps every tint handed to the backend, in order, rounded. */
function recording() {
  const tints: number[][] = []
  const round = (tint: readonly number[]) =>
    tint.map((c) => Math.round(c * 1000) / 1000)
  const backend = {
    ...WITHOUT_GPU_FILTERS,
    batch: () => ({}),
    addQuad: (_b: unknown, _t: unknown, quad: { tint: number[] }) =>
      void tints.push(round(quad.tint)),
    addTriangles: (_b: unknown, _t: unknown, set: { tint: number[] }) =>
      void tints.push(round(set.tint)),
    drawParticles: (_b: unknown, _t: unknown, draw: { tint: number[] }) =>
      void tints.push(round(draw.tint)),
    flush: () => {},
    texture: () => box,
    upload: () => {},
    SDF_FRAGMENT: '',
  } as unknown as QuadBackend<null>
  const view = renderer(null, { ...life, backend })
  return { view, tints }
}

test('a tint is multiplied down the tree, alpha with it, and reaches the backend premultiplied', () => {
  expect(tintOf([1, 1, 1, 1], { tint: 0xff8000, alpha: 0.5 })).toEqual([
    1,
    128 / 255,
    0,
    0.5,
  ])
  expect(tintOf([0.5, 1, 1, 0.5], { tint: [1, 1, 1], alpha: 1 })).toEqual([
    0.5, 1, 1, 0.5,
  ])
  expect(premultipliedTint([1, 0.5, 0, 0.5])).toEqual([0.5, 0.25, 0, 0.5])
})

test('a tint with an alpha of its own throws, naming tint and saying to write it in alpha; anything not a colour throws', () => {
  const { view } = recording()
  expect(() => draw(view, group({ tint: [1, 0, 0, 0.5] }))).toThrow(
    "island: tint: [1, 0, 0, 0.5] has an alpha of its own, which isn't read here; write it opaque, and its alpha in `alpha` (alpha: 0.5)",
  )
  expect(() => draw(view, group({ tint: -1 }))).toThrow(
    'island: tint: -1 is not a colour',
  )
})

test('a fractional tint, as Math.random() * 0xffffff gives, throws saying to round it down with Math.floor', () => {
  const { view } = recording()
  expect(() => draw(view, group({ tint: 0x8000ff + 0.5 }))).toThrow(
    'island: tint: 8388863.5 is not a colour: 0xRRGGBB is a whole number; round it down with Math.floor(8388863.5)',
  )
})

test('white changes nothing: a node tints only what it draws', () => {
  const { view, tints } = recording()
  draw(view, sprite(box))
  expect(tints).toEqual([[1, 1, 1, 1]])
})

test('every kind of node draws in the tint and alpha of its parents and its own', () => {
  const { view, tints } = recording()
  const stage = group({ tint: 0xff00ff, alpha: 0.5 }) // red and blue, at half
  const inner = group({ tint: [1, 1, 0.5] }) // blue halved again
  add(stage, inner, life)
  const shape = graphics()
  rect(shape, 0, 0, 10, 10)
  fill(shape, [1, 1, 1, 0.5]) // a fill's own colour and alpha multiply too
  const sparks = particles(box, { capacity: 1 })
  addParticle(sparks)
  for (const node of [
    sprite(box),
    tiling(box, { width: 10, height: 10 }),
    nineSlice(box, { width: 10, height: 10 }),
    shape,
    triangles(box, {
      positions: [0, 0, 10, 0, 0, 10],
      uvs: [0, 0, 1, 0, 0, 1],
    }),
    alongPath(box, [0, 0, 10, 0]),
    sparks,
  ])
    add(inner, node, life)
  draw(view, stage)
  const quarter = [0.5, 0, 0.25, 0.5] // red 1, blue ½, premultiplied by ½
  const nine = Array.from({ length: 9 }, () => quarter) // a nine-slice is nine quads
  expect(tints).toEqual([
    quarter, // sprite
    quarter, // tiling
    ...nine,
    [0.25, 0, 0.125, 0.25], // the fill's white at ½, times the tint
    quarter, // triangles
    quarter, // along a path
    quarter, // particles, times each one's own tint on the GPU
  ])
})

test("a node's own tint applies to itself and is taken back by none of its children", () => {
  const { view, tints } = recording()
  const stage = group()
  add(stage, sprite(box, { tint: 0x00ff00 }), life)
  add(stage, sprite(box), life)
  draw(view, stage)
  expect(tints).toEqual([
    [0, 1, 0, 1],
    [1, 1, 1, 1],
  ])
})

test("a cached node's inside is drawn untinted into its texture; the quad shows it in the node's tint, so a new tint costs no redraw", () => {
  const { view, tints } = recording()
  const stage = group({ tint: 0xff0000 })
  const hud = group({ cacheAsTexture: {}, tint: 0x00ffff, alpha: 0.5 })
  add(hud, sprite(box, { tint: 0xffff00 }), life) // a child's own tint is in the picture
  add(stage, hud, life)
  draw(view, stage)
  expect(tints).toEqual([
    [1, 1, 0, 1], // into the texture: the child's own tint alone
    [0, 0, 0, 0.5], // the quad: red times cyan, at half
  ])
  tints.length = 0
  hud.tint = 0xffffff
  draw(view, stage)
  expect(tints).toEqual([[0.5, 0, 0, 0.5]]) // only the quad: the texture is kept
})

test("generateTexture draws the node in its own tint and its children's", () => {
  const { view, tints } = recording()
  const node = group({ tint: 0x0000ff })
  add(node, sprite(box, { tint: 0xff00ff }), life)
  generateTexture(view, node, life)
  expect(tints).toEqual([[0, 0, 1, 1]])
})
