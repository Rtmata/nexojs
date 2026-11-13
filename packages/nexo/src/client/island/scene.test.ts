import { expect, test } from 'bun:test'
import type { TextureLike } from './backend'
import { cornersOf, piecesOf } from './shapes'
import { IDENTITY, local, times } from './matrix'
import { group, sprite } from './nodes'

const texture = { width: 10, height: 20 } as TextureLike
const round = (list: number[]) =>
  list.map((n) => Math.round(n * 1000) / 1000 + 0)

test('a sprite is plain data, the texture size by default', () => {
  const ship = sprite(texture, { x: 5 })
  expect(ship).toMatchObject({
    kind: 'sprite',
    x: 5,
    y: 0,
    width: 10,
    height: 20,
    anchor: [0, 0],
    alpha: 1,
    zIndex: 0,
  })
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
