/** SVG path text read without a page: every command, absolute and relative. */
import { expect, test } from 'bun:test'
import { fill, graphics } from './graphics'
import { svg } from './svg'
import { pathCommands, svgPath } from './svg-path'
import { DEFAULT_CURVE_TOLERANCE, meshesOf } from './vector/mesh'

const line = (x: number, y: number) => ({ op: 'line' as const, x, y })

test('moves, lines, horizontals, verticals and a close, absolute and relative; a move repeated is lines', () => {
  expect(pathCommands('M10 10 H 90 V 90 H 10 Z')).toStrictEqual([
    { op: 'move', x: 10, y: 10 },
    line(90, 10),
    line(90, 90),
    line(10, 90),
    { op: 'close' },
  ])
  expect(pathCommands('m5,5 10,0 0,10z l1-1')).toStrictEqual([
    { op: 'move', x: 5, y: 5 },
    line(15, 5),
    line(15, 15),
    { op: 'close' },
    line(6, 4), // after a close, from where the subpath started
  ])
  expect(pathCommands('M0 0h1.5e1v-.5')).toStrictEqual([
    { op: 'move', x: 0, y: 0 },
    line(15, 0),
    line(15, -0.5),
  ])
})

test("S and T mirror the last curve's control point; after another command, they start at the current point", () => {
  expect(pathCommands('M0 0 C 0 10 10 10 10 0 S 20 -10 20 0')).toStrictEqual([
    { op: 'move', x: 0, y: 0 },
    { op: 'bezier', c1x: 0, c1y: 10, c2x: 10, c2y: 10, x: 10, y: 0 },
    { op: 'bezier', c1x: 10, c1y: -10, c2x: 20, c2y: -10, x: 20, y: 0 },
  ])
  expect(pathCommands('M0 0 q5 10 10 0 t10 0 L 30 0 T 40 0')).toStrictEqual([
    { op: 'move', x: 0, y: 0 },
    { op: 'quadratic', cx: 5, cy: 10, x: 10, y: 0 },
    { op: 'quadratic', cx: 15, cy: -10, x: 20, y: 0 },
    line(30, 0),
    { op: 'quadratic', cx: 30, cy: 0, x: 40, y: 0 },
  ])
})

test('an arc becomes cubic curves on its circle: a quarter turn is one, with the classic control length', () => {
  const [, quarter] = pathCommands('M 10 0 A 10 10 0 0 1 0 10')
  const k = (4 / 3) * Math.tan(Math.PI / 8) * 10
  expect(quarter).toMatchObject({ op: 'bezier', x: 0, y: 10 })
  const q = quarter as { c1x: number; c1y: number; c2x: number; c2y: number }
  for (const [got, want] of [
    [q.c1x, 10],
    [q.c1y, k],
    [q.c2x, k],
    [q.c2y, 10],
  ])
    expect(got).toBeCloseTo(want!, 9)
  // flags written together, the large way round: three quarters of a circle in three curves
  const large = pathCommands('M10 0a10 10 0 1010-10')
  expect(large).toHaveLength(4)
  expect(large.at(-1)).toMatchObject({ x: 20, y: -10 })
})

test('a filled arc path covers its area: a half disc', () => {
  const g = graphics()
  svgPath(g, 'M -20 0 A 20 20 0 0 1 20 0 Z')
  fill(g, 0xffffff)
  const positions = meshesOf(g, 1, DEFAULT_CURVE_TOLERANCE)[0]!.positions
  let area = 0
  for (let i = 0; i < positions.length; i += 6) {
    const [ax, ay, bx, by, cx, cy] = positions.slice(i, i + 6) as number[]
    area += Math.abs((bx! - ax!) * (cy! - ay!) - (by! - ay!) * (cx! - ax!)) / 2
  }
  expect(area / ((Math.PI * 400) / 2)).toBeGreaterThan(0.99)
})

test('text SVG would not read says where', () => {
  expect(() => pathCommands('M 10')).toThrow(
    'island: svgPath: a number was expected at character 4, which reads ""',
  )
  expect(() => pathCommands('M0 0 X 1 2')).toThrow(
    'island: svgPath: a command letter was expected at character 5, which reads "X 1 2"',
  )
  expect(() => pathCommands('M0 0 A 1 1 0 2 0 1 1')).toThrow(
    'island: svgPath: a flag, 0 or 1 was expected at character 13, which reads "2 0 1 1"',
  )
})

test('svg without a page (a worker) says it needs one, and what to use there', () => {
  expect(() => svg(graphics(), '<svg/>')).toThrow(
    'island: svg needs a page: in a worker, use svgPath',
  )
})
