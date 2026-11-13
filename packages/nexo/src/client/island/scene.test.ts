import { expect, test } from 'bun:test'
import type { TextureLike } from './backend'
import { cornersOf, piecesOf } from './shapes'
import { IDENTITY, local, times } from './matrix'
import { group, sprite } from './nodes'
import { add, remove } from './tree'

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
    pivot: [0, 0],
    alpha: 1,
    z: 0,
  })
})

test('corners: around the pivot, then moved', () => {
  const ship = sprite(texture, { x: 100, y: 50, pivot: [0.5, 0.5] })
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

test('add until the signal aborts; remove at once; a node lives in one group', () => {
  const [stage, other] = [group(), group()]
  const ship = sprite(texture)
  const life = new AbortController()
  add(stage, ship, { signal: life.signal })
  expect(stage.children).toEqual([ship])
  expect(() => add(other, ship, { signal: life.signal })).toThrow(
    'island: this node is already in a group',
  )
  life.abort()
  expect(stage.children).toEqual([])
  add(other, ship, { signal: new AbortController().signal })
  remove(other, ship)
  expect(other.children).toEqual([])
})
