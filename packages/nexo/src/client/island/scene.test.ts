import { expect, test } from 'bun:test'
import type { QuadBackend, TextureLike } from './backend'
import { cornersOf, piecesOf, sizeOf } from './shapes'
import { IDENTITY, local, times } from './matrix'
import { group, sprite } from './nodes'
import { draw } from './draw'
import { renderer } from './renderer'
import { add } from '../line/tree'
import { WITHOUT_GPU_FILTERS } from './test-backend.fixture'

const texture = { width: 10, height: 20 } as TextureLike
const round = (list: number[]) =>
  list.map((n) => Math.round(n * 1000) / 1000 + 0)

test('a sprite is plain data, the texture size by default', () => {
  const ship = sprite(texture, { x: 5 })
  expect(ship).toMatchObject({
    kind: 'sprite',
    x: 5,
    y: 0,
    width: null,
    height: null,
    frame: null,
    anchor: [0, 0],
    alpha: 1,
    zIndex: 0,
  })
  expect(sizeOf(ship)).toEqual({ width: 10, height: 20 })
})

test('corners: around the anchor, then moved', () => {
  const ship = sprite(texture, { x: 100, y: 50, anchor: [0.5, 0.5] })
  expect(cornersOf(piecesOf(ship)[0]!.rect, local(ship))).toEqual([
    95, 40, 105, 40, 105, 60, 95, 60,
  ])
})

test('a quarter turn in a group turns its child around the group (y down: clockwise)', () => {
  const fleet = group({ x: 100, y: 100, rotation: Math.PI / 2 })
  const ship = sprite(texture, { x: 10 })
  const world = times(times(IDENTITY, local(fleet)), local(ship))
  expect(round(cornersOf(piecesOf(ship)[0]!.rect, world)).slice(0, 2)).toEqual([
    100, 110,
  ])
})

test('scale stretches from the node, before it moves', () => {
  const ship = sprite(texture, { x: 1, scaleX: 2, scaleY: 3 })
  expect(cornersOf(piecesOf(ship)[0]!.rect, local(ship))).toEqual([
    1, 0, 21, 0, 21, 60, 1, 60,
  ])
})

test('origin: turned and scaled around it, the node stays put', () => {
  const ship = sprite(texture, { x: 100, y: 50, originX: 5, originY: 10 })
  ship.rotation = Math.PI
  expect(round(cornersOf(piecesOf(ship)[0]!.rect, local(ship)))).toEqual([
    110, 70, 100, 70, 100, 50, 110, 50,
  ])
})

test('skewX slants its vertical lines: the top stays, the bottom moves right', () => {
  const card = sprite(texture, { x: 100, skewX: Math.PI / 6 }) // its y axis turned 30° clockwise (y down)
  expect(round(cornersOf(piecesOf(card)[0]!.rect, local(card)))).toEqual([
    100, 0, 110, 0, 120, 17.321, 110, 17.321,
  ])
})

test('skewY slants its horizontal lines: the right end goes down', () => {
  const card = sprite(texture, { skewY: Math.PI / 6 })
  expect(round(cornersOf(piecesOf(card)[0]!.rect, local(card)))).toEqual([
    0, 0, 8.66, 5, 8.66, 25, 0, 20,
  ])
})

test('skewX -θ with skewY θ is a turn of θ', () => {
  const turn = 0.7
  const skewed = local(sprite(texture, { skewX: -turn, skewY: turn }))
  const turned = local(sprite(texture, { rotation: turn }))
  skewed.forEach((v, i) => expect(v).toBeCloseTo(turned[i]!, 12))
})

test("a group's slant reaches what is drawn inside it, around the group's origin", () => {
  const corners: number[][] = []
  const backend = {
    ...WITHOUT_GPU_FILTERS,
    batch: () => ({}),
    addQuad: (_b: unknown, _t: unknown, quad: { corners: number[] }) =>
      void corners.push(quad.corners),
    addTriangles: () => {},
    flush: () => {},
    texture: () => ({ width: 1, height: 1 }),
    upload: () => {},
    SDF_FRAGMENT: '',
  } as unknown as QuadBackend<null>
  const life = { signal: new AbortController().signal }
  const view = renderer(null, { ...life, backend })
  const leaning = group({ x: 50, originY: 20, skewX: Math.PI / 4 }) // leans around its bottom edge
  add(leaning, sprite(texture), life)
  draw(view, leaning)
  expect(round(corners[0]!)).toEqual([
    35.858, 5.858, 45.858, 5.858, 60, 20, 50, 20,
  ]) // its bottom edge, at the origin, stays where it was
})
