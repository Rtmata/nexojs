import { expect, test } from 'bun:test'
import type { TextureLike } from './backend'
import { homography, pinCorners } from './perspective'
import { flat, stripOf } from './strip'
import { alongPath, bendable, triangles } from './triangles'

const image: TextureLike = { width: 8, height: 4 }
const close = (a: number[], b: number[]) =>
  a.every((n, i) => Math.abs(n - b[i]!) < 1e-9)

test('a bendable is (columns + 1) × (rows + 1) points and two triangles per cell', () => {
  const flag = bendable(image, { width: 200, height: 100, columns: 4, rows: 2 })
  expect(flag.positions).toHaveLength(15 * 2)
  expect(flag.indices).toHaveLength(4 * 2 * 6)
  expect(flag.positions.slice(-2)).toEqual([200, 100])
  expect(flag.uvs.slice(-2)).toEqual([1, 1])
})

test("a bendable's cells are cut from top right to bottom left, as Pixi's PlaneGeometry: a bent grid shows its texture as Pixi's does", () => {
  const cell = bendable(image, { width: 10, height: 10, columns: 1, rows: 1 })
  // points: 0 top left, 1 top right, 2 bottom left, 3 bottom right
  expect(cell.indices).toEqual([0, 1, 2, 1, 3, 2])
})

test('the perspective map puts the square on the corners exactly', () => {
  const corners = [10, 20, 190, 40, 170, 140, 30, 120]
  const map = homography(corners)
  const mapped = [map(0, 0), map(1, 0), map(1, 1), map(0, 1)].flat()
  expect(close(mapped, corners)).toBe(true)
})

test("the square's centre goes where the corners' diagonals cross", () => {
  const corners = [0, 0, 100, 10, 80, 90, 10, 60]
  const [px, py] = homography(corners)(0.5, 0.5)
  const crossing = intersect([0, 0, 80, 90], [100, 10, 10, 60])
  expect(close([px, py], crossing)).toBe(true)
})

test('pinCorners places every grid point, and only a bendable', () => {
  const card = bendable(image, { width: 1, height: 1, columns: 2, rows: 2 })
  pinCorners(card, [0, 0, 10, 0, 10, 10, 0, 10])
  expect(card.positions.slice(0, 2)).toEqual([0, 0])
  expect(card.positions.slice(-2)).toEqual([10, 10])
  const loose = triangles(image, {
    positions: [0, 0, 1, 0, 0, 1],
    uvs: [0, 0, 1, 0, 0, 1],
  })
  expect(() => pinCorners(loose, [0, 0, 1, 0, 1, 1, 0, 1])).toThrow(
    "this node isn't one",
  )
})

test('triangles refuse mismatched lengths and stray indices', () => {
  const pair = { positions: [0, 0, 1, 0, 0, 1], uvs: [0, 0, 1, 0] }
  expect(() => triangles(image, pair)).toThrow(
    '3 points need 3 uv pairs, and 2 were given',
  )
  const four = {
    positions: [0, 0, 1, 0, 0, 1, 1, 1],
    uvs: [0, 0, 1, 0, 0, 1, 1, 1],
  }
  expect(() => triangles(image, four)).toThrow("4 isn't a multiple of 3")
  expect(() => triangles(image, { ...four, indices: [0, 1, 4] })).toThrow(
    'an index points past the 4 points',
  )
})

test("a path strip is two triangles per segment, width across, u from point to point as Pixi's rope: point i of n at i / (n - 1), however far apart", () => {
  const ribbon = alongPath(image, [0, 0, 30, 0, 40, 0], { width: 10 })
  const { positions, uvs } = stripOf(ribbon)
  expect(positions).toHaveLength(2 * 6 * 2)
  const ys = positions.filter((_, i) => i % 2 === 1)
  expect(Math.max(...ys) - Math.min(...ys)).toBe(10)
  const us = uvs.filter((_, i) => i % 2 === 0)
  expect([Math.min(...us), Math.max(...us)]).toEqual([0, 1])
  expect(us).toContain(0.5) // the second of three points, though it is 30 of 40 along
  expect(us).not.toContain(0.75)
})

test('a path strip of one point draws nothing; its width is the texture height by default', () => {
  expect(stripOf(alongPath(image, [5, 5])).positions).toEqual([])
  expect(alongPath(image, [0, 0, 1, 0]).width).toBe(4)
  const half = { ...image, height: 2, resolution: 0.5 } // a half-size twin: as wide as the full-size texture is high
  expect(alongPath(half, [0, 0, 1, 0]).width).toBe(4)
})

/** Where the lines through (a, b) and (c, d) cross. */
function intersect(
  [x1, y1, x2, y2]: number[],
  [x3, y3, x4, y4]: number[],
): number[] {
  const den = (x1! - x2!) * (y3! - y4!) - (y1! - y2!) * (x3! - x4!)
  const t = ((x1! - x3!) * (y3! - y4!) - (y1! - y3!) * (x3! - x4!)) / den
  return [x1! + t * (x2! - x1!), y1! + t * (y2! - y1!)]
}

test('a mesh cut short after it was made, an index past its points, throws when drawn instead of drawing nothing', () => {
  const cell = bendable(image, { width: 10, height: 10, columns: 1, rows: 1 })
  cell.positions.length = 4 // two points left; the indices still reach the fourth
  cell.uvs.length = 4
  expect(() => flat(cell)).toThrow(
    new RangeError(
      "island: a mesh's index 2 isn't one of its 2 points; its indices, positions or uvs were changed after it was made",
    ),
  )
})

test('a mesh whose index was changed after it was made to one below 0 or not whole throws when drawn instead of drawing NaN', () => {
  for (const index of [-1, 1.5]) {
    const cell = bendable(image, { width: 10, height: 10, columns: 1, rows: 1 })
    cell.indices![0] = index
    expect(() => flat(cell)).toThrow(
      new RangeError(
        `island: a mesh's index ${index} isn't one of its 4 points; its indices, positions or uvs were changed after it was made`,
      ),
    )
  }
})
