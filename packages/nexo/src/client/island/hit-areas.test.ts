/** Hit areas without a GPU: each shape's points in and out, its edges by the top-left rule. */
import { expect, test } from 'bun:test'
import { hitPath } from '../line/hit'
import {
  hitCircle,
  hitEllipse,
  hitPoly,
  hitRect,
  hitRoundRect,
} from './hit-areas'
import { hitTest } from './hit-test'
import { group, sprite } from './nodes'

test('hitRect: from its corner, the left and top edges in, the right and bottom ones out', () => {
  const area = hitRect(10, 20, 30, 40)
  expect(area).toMatchObject({
    kind: 'rect',
    x: 10,
    y: 20,
    width: 30,
    height: 40,
  })
  expect([
    area.contains(10, 20),
    area.contains(25, 40),
    area.contains(40, 30),
    area.contains(20, 60),
    area.contains(9.9, 30),
  ]).toEqual([true, true, false, false, false])
  area.width = 31 // its fields are read on every test
  expect(area.contains(40, 30)).toBe(true)
})

test('hitCircle and hitEllipse: inside in, outside out; on the rim, in where it faces left or up, out where it faces right or down', () => {
  const round = hitCircle(0, 0, 10)
  expect([
    round.contains(0, 0),
    round.contains(-10, 0),
    round.contains(10, 0),
    round.contains(0, -10),
    round.contains(0, 10),
    round.contains(8, 8),
  ]).toEqual([true, true, false, true, false, false])
  const oval = hitEllipse(0, 0, 20, 10)
  expect([
    oval.contains(19, 0),
    oval.contains(0, 11),
    oval.contains(-20, 0),
    oval.contains(20, 0),
  ]).toEqual([true, false, true, false])
})

test('hitPoly: points in a polygon, its holes by crossing (even-odd), its edges by the top-left rule', () => {
  const square = hitPoly([0, 0, 10, 0, 10, 10, 0, 10])
  expect([
    square.contains(5, 5),
    square.contains(0, 5),
    square.contains(5, 0),
    square.contains(10, 5),
    square.contains(5, 10),
  ]).toEqual([true, true, true, false, false])
  const notch = hitPoly([0, 0, 10, 0, 10, 10, 5, 4, 0, 10]) // a V cut in from below
  expect([notch.contains(5, 2), notch.contains(5, 8)]).toEqual([true, false])
})

test('hitRoundRect: a rectangle whose corners are quarter circles of its radius', () => {
  const card = hitRoundRect(0, 0, 40, 20, 8)
  expect([
    card.contains(20, 10),
    card.contains(1, 1), // in the corner's cut
    card.contains(8, 0), // the top edge, past the corner
    card.contains(3, 3), // just inside the corner's circle
    card.contains(40, 10),
  ]).toEqual([true, false, true, true, false])
})

test('a node takes one as its hitArea: a point outside it reaches neither the node nor anything in it', () => {
  const stage = group()
  const target = sprite(
    { width: 100, height: 100 },
    { eventMode: 'static', hitArea: hitCircle(50, 50, 10) },
  )
  stage.children.push(target)
  const top = (x: number, y: number): unknown =>
    hitPath(stage, x, y, hitTest).path.at(-1)
  expect([top(50, 50) === target, top(5, 5) === target]).toEqual([true, false])
})
