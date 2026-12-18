import { expect, test } from 'bun:test'
import {
  circle,
  cut,
  erase,
  fill,
  graphics,
  image,
  lineTo,
  moveTo,
  poly,
  rect,
  roundRect,
  stroke,
  bezierTo,
  ellipse,
  quadraticTo,
  arc,
  arcTo,
  arcToSvg,
  chamferRect,
  closePath,
  filletRect,
  regularPoly,
  roundPoly,
  roundShape,
  star,
  type Graphics,
} from './graphics'
import { svgPath } from './svg-path'
import { linearGradient } from './fills'
import type { QuadBackend } from './backend'
import { draw } from './draw'
import { renderer } from './renderer'
import { boundsOf } from './bounds'
import { hitTest } from './hit-test'
import { group } from './nodes'
import { add } from '../line/tree'
import { WITHOUT_GPU_FILTERS } from './test-backend.fixture'
import { fillTriangles } from './vector/fill'
import { flatten } from './vector/path'
import { DEFAULT_CURVE_TOLERANCE, meshesOf, placed } from './vector/mesh'
import { strokeTriangles } from './vector/stroke'

/** The area the triangles cover, counting each once. */
function area(positions: readonly number[]): number {
  let sum = 0
  for (let i = 0; i < positions.length; i += 6) {
    const [ax, ay, bx, by, cx, cy] = positions.slice(i, i + 6) as number[]
    sum += Math.abs((bx! - ax!) * (cy! - ay!) - (by! - ay!) * (cx! - ax!)) / 2
  }
  return sum
}

const red = [1, 0, 0, 1] as const

test('a filled rectangle is two triangles of its area', () => {
  const g = graphics()
  rect(g, 0, 0, 100, 50)
  fill(g, red)
  const [mesh] = meshesOf(g, 1, DEFAULT_CURVE_TOLERANCE)
  expect(mesh!.positions.length).toBe(12)
  expect(area(mesh!.positions)).toBeCloseTo(5000, 6)
})

test('a filled circle covers πr², within the curve tolerance', () => {
  const g = graphics()
  circle(g, 0, 0, 50)
  fill(g, red)
  // segments 0.25 px inside the curve lose under 1% of a 50 px circle's area
  const ratio =
    area(meshesOf(g, 1, DEFAULT_CURVE_TOLERANCE)[0]!.positions) /
    (Math.PI * 2500)
  expect(ratio).toBeGreaterThan(0.99)
  expect(ratio).toBeLessThanOrEqual(1)
})

test('a cut makes a hole: a square ring has the outer area minus the inner', () => {
  const g = graphics()
  rect(g, 0, 0, 100, 100)
  fill(g, red)
  rect(g, 25, 25, 50, 50)
  cut(g)
  expect(
    area(meshesOf(g, 1, DEFAULT_CURVE_TOLERANCE)[0]!.positions),
  ).toBeCloseTo(10000 - 2500, 6)
})

test('a donut: a circle cut from a circle', () => {
  const g = graphics()
  circle(g, 0, 0, 50)
  fill(g, red)
  circle(g, 0, 0, 20)
  cut(g)
  const expected = Math.PI * (2500 - 400)
  expect(
    area(meshesOf(g, 1, DEFAULT_CURVE_TOLERANCE)[0]!.positions) / expected,
  ).toBeCloseTo(1, 2)
})

test('the hole is filled the same way round or the other', () => {
  const holeFirst = fillTriangles(
    [0, 0, 10, 0, 10, 10, 0, 10],
    [[2, 2, 2, 8, 8, 8, 8, 2]],
  )
  const holeOther = fillTriangles(
    [0, 10, 10, 10, 10, 0, 0, 0],
    [[2, 2, 8, 2, 8, 8, 2, 8]],
  )
  expect(area(holeFirst)).toBeCloseTo(64, 6)
  expect(area(holeOther)).toBeCloseTo(64, 6)
})

/** How many of the triangles cover (x, y), strictly inside. */
function covering(positions: readonly number[], x: number, y: number): number {
  let count = 0
  for (let i = 0; i < positions.length; i += 6) {
    const [ax, ay, bx, by, cx, cy] = positions.slice(i, i + 6) as number[]
    const sides = [
      (bx! - ax!) * (y - ay!) - (by! - ay!) * (x - ax!),
      (cx! - bx!) * (y - by!) - (cy! - by!) * (x - bx!),
      (ax! - cx!) * (y - cy!) - (ay! - cy!) * (x - cx!),
    ]
    if (sides.every((s) => s > 0) || sides.every((s) => s < 0)) count++
  }
  return count
}

test("holes touching the outline are cut, as Pixi's example draws them: once inside, none in the holes", () => {
  const g = graphics()
  rect(g, 350, 350, 150, 150)
  fill(g, red)
  circle(g, 375, 375, 25) // touches the left and top sides
  circle(g, 425, 425, 25)
  circle(g, 475, 475, 25) // touches the right and bottom sides
  cut(g)
  const { positions } = meshesOf(g, 1, DEFAULT_CURVE_TOLERANCE)[0]!
  const [filled] = g.drawn
  if (filled?.kind !== 'fill') throw new Error('a fill was drawn first')
  const holes = flatten(filled.holes[0]!, DEFAULT_CURVE_TOLERANCE)
  const holeArea = holes.reduce((sum, { points }) => {
    let twice = 0
    for (let i = 0, j = points.length - 2; i < points.length; j = i, i += 2)
      twice += points[j]! * points[i + 1]! - points[i]! * points[j + 1]!
    return sum + Math.abs(twice) / 2
  }, 0)
  expect(area(positions)).toBeCloseTo(22500 - holeArea, 6)
  for (const [x, y] of [
    [375, 375],
    [360, 362],
    [425, 425],
    [475, 475],
    [490, 488],
  ] as const)
    expect(covering(positions, x, y)).toBe(0)
  for (const [x, y] of [
    [352.1, 352.3],
    [498.2, 352.4],
    [352.3, 498.1],
    [451.3, 401.7],
  ] as const)
    expect(covering(positions, x, y)).toBe(1)
})

test('square holes sharing sides with the outline and with each other are cut, once each', () => {
  const outline = [0, 0, 100, 0, 100, 100, 0, 100]
  const corner = [80, 0, 100, 0, 100, 20, 80, 20] // shares two sides and a corner
  const inside = [10, 70, 20, 70, 20, 80, 10, 80] // shares a side with the next
  const bottom = [0, 80, 0, 100, 20, 100, 20, 80] // the other way round, at the bottom left
  const positions = fillTriangles(outline, [corner, inside, bottom])
  expect(area(positions)).toBeCloseTo(10000 - 400 - 100 - 400, 6)
  for (const [x, y] of [
    [91.3, 10.7],
    [15.2, 74.6],
    [9.1, 90.8],
  ] as const)
    expect(covering(positions, x, y)).toBe(0)
  for (const [x, y] of [
    [43.3, 51.7],
    [4.3, 74.1],
    [26.1, 85.3],
    [71.2, 9.4],
  ] as const)
    expect(covering(positions, x, y)).toBe(1)
})

test('a concave shape is filled without spilling over its notch', () => {
  const l = [0, 0, 10, 0, 10, 4, 4, 4, 4, 10, 0, 10] // an L
  expect(area(fillTriangles(l))).toBeCloseTo(64, 6)
})

test('a convex outline without holes is filled as a fan: every triangle has its first corner', () => {
  const dodecagon: number[] = []
  for (let i = 0; i < 12; i++) {
    const angle = (i * 2 * Math.PI) / 12
    dodecagon.push(
      Math.round(100 * Math.cos(angle)),
      Math.round(100 * Math.sin(angle)),
    )
  }
  const positions = fillTriangles(dodecagon)
  expect(positions.length / 6).toBe(10)
  for (let i = 0; i < positions.length; i += 6) {
    const corners = positions.slice(i, i + 6)
    const hasFirst = [0, 2, 4].some(
      (j) => corners[j] === dodecagon[0] && corners[j + 1] === dodecagon[1],
    )
    expect(hasFirst).toBe(true)
  }
})

/** A five-pointed star drawn in one stroke, each line to the tip after next, radius 85 round (100, 108), to a tenth, as an SVG file writes one. */
function oneStrokeStar(): number[] {
  const star: number[] = []
  for (const k of [0, 2, 4, 1, 3]) {
    const angle = -Math.PI / 2 + (k * 2 * Math.PI) / 5
    star.push(
      Number((100 + 85 * Math.cos(angle)).toFixed(1)),
      Number((108 + 85 * Math.sin(angle)).toFixed(1)),
    )
  }
  return star
}

test('a star drawn in one stroke, whose corners all turn the same way, covers nothing outside its outline', () => {
  // between the top tip and the upper right one, past the inner corner
  expect(covering(fillTriangles(oneStrokeStar()), 138, 61)).toBe(0)
})

test('a star drawn in one stroke is filled whole, once, as Canvas 2D and SVG fill it by default (nonzero)', () => {
  const g = graphics()
  poly(g, oneStrokeStar())
  fill(g, red)
  const { positions } = meshesOf(g, 1, DEFAULT_CURVE_TOLERANCE)[0]!
  expect(covering(positions, 100, 40)).toBe(1) // the top tip, gone round once
  expect(covering(positions, 100, 110)).toBe(1) // the middle, gone round twice
  expect(covering(positions, 138, 61)).toBe(0)
})

test("with 'evenodd', the middle of a star drawn in one stroke is left empty", () => {
  const g = graphics()
  poly(g, oneStrokeStar())
  fill(g, red, 'evenodd')
  const { positions } = meshesOf(g, 1, DEFAULT_CURVE_TOLERANCE)[0]!
  expect(covering(positions, 100, 40)).toBe(1)
  expect(covering(positions, 100, 110)).toBe(0)
})

/** How many times `ring` goes round (x, y), each turn counted with its way round. */
function windingAt(ring: readonly number[], x: number, y: number): number {
  let turns = 0
  for (let i = 0; i < ring.length; i += 2) {
    const [ax, ay] = [ring[i]!, ring[i + 1]!]
    const [bx, by] = [
      ring[(i + 2) % ring.length]!,
      ring[(i + 3) % ring.length]!,
    ]
    if (ay <= y === by <= y) continue
    if (ax + ((y - ay) * (bx - ax)) / (by - ay) > x) turns += by > ay ? 1 : -1
  }
  return turns
}

test('an outline with a corner lying on one of its own edges is filled where it goes round, by either rule', () => {
  const ring = [19, 5, 4, 6, 18, 13, 3, 14, 8, 8, 10, 3, 12, 17] // (8, 8) lies on the edge from (4, 6) to (18, 13)
  for (const rule of ['nonzero', 'evenodd'] as const) {
    const positions = fillTriangles(ring, [], rule)
    for (let x = 2.3137; x < 20; x += 0.7)
      for (let y = 2.5317; y < 18; y += 0.7) {
        const turns = windingAt(ring, x, y)
        const inside = rule === 'nonzero' ? turns !== 0 : turns % 2 !== 0
        expect([rule, x, y, covering(positions, x, y)]).toEqual([
          rule,
          x,
          y,
          inside ? 1 : 0,
        ])
      }
  }
})

test('a hole cut in a star drawn in one stroke is left empty, the rest of it filled', () => {
  const g = graphics()
  poly(g, oneStrokeStar())
  fill(g, red)
  rect(g, 96, 45, 8, 8) // in the top tip
  cut(g)
  const { positions } = meshesOf(g, 1, DEFAULT_CURVE_TOLERANCE)[0]!
  expect(covering(positions, 100, 49)).toBe(0)
  expect(covering(positions, 100, 36)).toBe(1)
  expect(covering(positions, 100, 110)).toBe(1)
})

test('a hole cut in the middle of a star filled nonzero is left empty: the middle is inside, gone round twice', () => {
  const g = graphics()
  poly(g, oneStrokeStar())
  fill(g, red)
  rect(g, 96, 106, 8, 8) // the middle
  cut(g)
  const { positions } = meshesOf(g, 1, DEFAULT_CURVE_TOLERANCE)[0]!
  expect(covering(positions, 100, 110)).toBe(0)
  expect(covering(positions, 100, 120)).toBe(1)
  expect(covering(positions, 100, 40)).toBe(1)
})

test('shapes of one fill that overlap are filled together by its rule, as Canvas 2D fills a path: once under nonzero, the overlap left empty under evenodd', () => {
  for (const rule of ['nonzero', 'evenodd'] as const) {
    const g = graphics()
    circle(g, 40, 40, 30)
    circle(g, 70, 40, 30)
    fill(g, red, rule)
    const { positions } = meshesOf(g, 1, DEFAULT_CURVE_TOLERANCE)[0]!
    expect(covering(positions, 55, 40)).toBe(rule === 'nonzero' ? 1 : 0) // where they overlap
    expect(covering(positions, 20, 40)).toBe(1)
    expect(covering(positions, 90, 40)).toBe(1)
  }
})

test('the same rectangle twice in one fill is covered once', () => {
  const g = graphics()
  rect(g, 0, 0, 20, 20)
  rect(g, 0, 0, 20, 20)
  fill(g, red)
  const { positions } = meshesOf(g, 1, DEFAULT_CURVE_TOLERANCE)[0]!
  expect(covering(positions, 10.3, 9.7)).toBe(1)
  expect(area(positions)).toBeCloseTo(400, 6)
})

test('a stroke of a straight line covers its length by its width; square caps add a half-width at each end', () => {
  expect(
    area(strokeTriangles([0, 0, 100, 0], false, { width: 4 }, 0.25)),
  ).toBeCloseTo(400, 6)
  expect(
    area(
      strokeTriangles([0, 0, 100, 0], false, { width: 4, cap: 'square' }, 0.25),
    ),
  ).toBeCloseTo(416, 6)
})

test('round caps add two half circles; a corner adds its join', () => {
  const round = area(
    strokeTriangles([0, 0, 100, 0], false, { width: 4, cap: 'round' }, 0.01),
  )
  expect(round / (400 + Math.PI * 4)).toBeCloseTo(1, 2)
  const corner = [0, 0, 50, 0, 50, 50]
  const triangles = (join: 'miter' | 'round' | 'bevel') =>
    strokeTriangles(corner, false, { width: 10, join }, 0.25).length / 6
  expect(triangles('bevel')).toBe(5)
  expect(triangles('miter')).toBe(6)
  expect(triangles('round')).toBeGreaterThan(5)
})

test("a stroke covers each point once where it turns, as Pixi's single strip: a see-through line isn't darker at its joins", () => {
  // corners from gentle to sharp, both ways round, open and closed
  const runs = [
    { points: [0, 0, 60, 0, 60, 60], closed: false },
    { points: [0, 0, 60, 0, 10, 30], closed: false },
    { points: [0, 60, 30, 0, 60, 60, 90, 0], closed: false },
    { points: [0, 0, 60, 10, 120, 0, 180, 30], closed: false },
    { points: [0, 0, 80, 0, 80, 50, 0, 50], closed: true },
    { points: [0, 0, 80, 20, 20, 60], closed: true },
  ]
  for (const join of ['miter', 'bevel', 'round'] as const)
    for (const { points, closed } of runs) {
      const style = { width: 10, join }
      const triangles = strokeTriangles(points, closed, style, 0.25)
      for (let x = -20.13; x < 200; x += 0.71)
        for (let y = -20.37; y < 80; y += 0.73) {
          const times = covering(triangles, x, y)
          if (times > 1)
            throw new Error(`${join} ${points}: (${x}, ${y}) ${times} times`)
        }
    }
})

test('a curve gets more segments the bigger it shows on screen', () => {
  const g = graphics()
  moveTo(g, 0, 0)
  bezierTo(g, 50, 100, 100, -100, 150, 0)
  stroke(g, { width: 2, fill: red })
  const small = meshesOf(g, 1, DEFAULT_CURVE_TOLERANCE)[0]!.positions.length
  const big = meshesOf(g, 8, DEFAULT_CURVE_TOLERANCE)[0]!.positions.length
  expect(big).toBeGreaterThan(small)
})

test('a curve strays from its shape on screen by no more than the tolerance, at any scale', () => {
  const g = graphics()
  circle(g, 0, 0, 100)
  fill(g, red)
  // the widest step between the rim's points: the chord there strays most, by r (1 - cos(step / 2))
  const strayOnScreen = (scale: number) => {
    const { positions } = meshesOf(g, scale, DEFAULT_CURVE_TOLERANCE)[0]!
    const angles = [] as number[]
    for (let i = 0; i < positions.length; i += 2)
      angles.push(Math.atan2(positions[i + 1]!, positions[i]!))
    const around = [...new Set(angles)].sort((a, b) => a - b)
    const steps = around.map(
      (a, i) => (around[i + 1] ?? around[0]! + 2 * Math.PI) - a,
    )
    return scale * 100 * (1 - Math.cos(Math.max(...steps) / 2))
  }
  for (const scale of [0.7, 1, 1.4, 2.7, 5.5])
    expect(strayOnScreen(scale)).toBeLessThanOrEqual(DEFAULT_CURVE_TOLERANCE)
})

test('flatten: a lineTo with no point before starts there; close ends the run', () => {
  const [contour] = flatten(
    [{ op: 'line', x: 5, y: 5 }, { op: 'line', x: 10, y: 5 }, { op: 'close' }],
    0.25,
  )
  expect(contour).toEqual({ points: [5, 5, 5, 5, 10, 5], closed: true })
})

test('a round rectangle stays within its box and is nearly its area', () => {
  const g = graphics()
  roundRect(g, 0, 0, 100, 50, 10)
  fill(g, red)
  const positions = meshesOf(g, 1, DEFAULT_CURVE_TOLERANCE)[0]!.positions
  const expected = 5000 - (4 - Math.PI) * 100
  expect(area(positions) / expected).toBeCloseTo(1, 2)
  expect(
    Math.max(...positions.filter((_, i) => i % 2 === 0)),
  ).toBeLessThanOrEqual(100 + 1e-9)
})

test('cut needs a fill just before it; fill and stroke need a path', () => {
  const g = graphics()
  rect(g, 0, 0, 1, 1)
  expect(() => cut(g)).toThrow(
    'island: cut needs a filled shape just before it',
  )
  expect(() => fill(graphics(), red)).toThrow('island: fill has no path')
})

test('with nothing written since, a stroke strokes the path just filled, and a fill fills the path just stroked, as Pixi', () => {
  const g = graphics()
  rect(g, 0, 0, 10, 10)
  fill(g, red)
  stroke(g, { width: 2, fill: red })
  expect(g.drawn[1]!.path).toEqual(g.drawn[0]!.path)
  fill(g, red)
  expect(g.drawn[2]!.path).toEqual(g.drawn[0]!.path)
  expect(meshesOf(g, 1, DEFAULT_CURVE_TOLERANCE)).toHaveLength(3)
})

test('after a cut, the holes were written since the fill: a stroke has no path', () => {
  const g = graphics()
  rect(g, 0, 0, 10, 10)
  fill(g, red)
  rect(g, 2, 2, 2, 2)
  cut(g)
  expect(() => stroke(g, { width: 2, fill: red })).toThrow(
    'island: stroke has no path',
  )
})

test('erase empties the node, and a change makes new triangles', () => {
  const g = graphics()
  rect(g, 0, 0, 10, 10)
  fill(g, red)
  const before = meshesOf(g, 1, DEFAULT_CURVE_TOLERANCE)
  expect(meshesOf(g, 1, DEFAULT_CURVE_TOLERANCE)).toBe(before) // unchanged: the same triangles
  erase(g)
  expect(meshesOf(g, 1, DEFAULT_CURVE_TOLERANCE)).toEqual([])
  lineTo(g, 0, 0)
  expect(g.path).toHaveLength(1)
})

test('drawn again with the same shapes and only new paints, a graphics keeps its triangles, and they are what new ones would be', () => {
  const sky = (x: number) =>
    linearGradient({
      start: [x, 0],
      end: [x + 1, 1],
      colorStops: [
        { offset: 0, color: 'white' },
        { offset: 1, color: 'navy' },
      ],
    })
  const shapes = (g: Graphics, x: number, colour: number) => {
    roundRect(g, 0, 0, 16, 16, 4)
    fill(g, sky(x))
    rect(g, 4, 4, 4, 4)
    cut(g)
    circle(g, 8, 8, 6)
    stroke(g, { width: 2, fill: colour })
  }
  const g = graphics()
  shapes(g, 0, 0xff0000)
  const before = meshesOf(g, 1, DEFAULT_CURVE_TOLERANCE)
  erase(g)
  shapes(g, 0.3, 0x00ff00)
  const after = meshesOf(g, 1, DEFAULT_CURVE_TOLERANCE)
  for (let i = 0; i < 2; i++)
    expect(after[i]!.positions).toBe(before[i]!.positions) // not triangulated again
  const fresh = graphics()
  shapes(fresh, 0.3, 0x00ff00)
  expect(after).toEqual(meshesOf(fresh, 1, DEFAULT_CURVE_TOLERANCE))
})

test('a shape that changed, or a hole cut into it since, is triangulated again', () => {
  const g = graphics()
  rect(g, 0, 0, 10, 10)
  fill(g, red)
  const whole = meshesOf(g, 1, DEFAULT_CURVE_TOLERANCE)[0]!
  rect(g, 2, 2, 2, 2)
  cut(g) // the same fill, now with a hole
  const holed = meshesOf(g, 1, DEFAULT_CURVE_TOLERANCE)[0]!
  expect(area(holed.positions)).toBeCloseTo(96)
  erase(g)
  rect(g, 0, 0, 10, 12)
  fill(g, red)
  const taller = meshesOf(g, 1, DEFAULT_CURVE_TOLERANCE)[0]!
  expect(area(taller.positions)).toBeCloseTo(120)
  expect(area(whole.positions)).toBeCloseTo(100)
})

test('fill and stroke take a colour in any form and keep it premultiplied; a wrong one keeps the path', () => {
  const g = graphics()
  rect(g, 0, 0, 10, 10)
  fill(g, [1, 0, 0, 0.5])
  rect(g, 0, 0, 10, 10)
  stroke(g, { width: 2, fill: 0x00ff00 })
  expect(g.drawn.map((d) => d.color)).toEqual([
    [0.5, 0, 0, 0.5],
    [0, 1, 0, 1],
  ])
  rect(g, 0, 0, 10, 10)
  expect(() => fill(g, [2, 0, 0])).toThrow('island: [2, 0, 0] is not a colour')
  expect(g.path).toHaveLength(5) // still there to fill
})

test("fill and a stroke's fill take Pixi's { color, alpha }: the alpha multiplies into the colour", () => {
  const g = graphics()
  rect(g, 0, 0, 10, 10)
  fill(g, { color: 0xff0000, alpha: 0.5 })
  rect(g, 0, 0, 10, 10)
  stroke(g, { width: 2, fill: { color: [0, 1, 0], alpha: 0.25 } })
  rect(g, 0, 0, 10, 10)
  fill(g, { color: [0, 0, 1, 0.5] }) // no alpha beside it: the colour's own
  expect(g.drawn.map((d) => d.color)).toEqual([
    [0.5, 0, 0, 0.5],
    [0, 0.25, 0, 0.25],
    [0, 0, 0.5, 0.5],
  ])
})

test('a colour with an alpha of its own and an alpha beside it throws, saying to write it in one place; so does an alpha outside 0 to 1', () => {
  const g = graphics()
  rect(g, 0, 0, 10, 10)
  expect(() => fill(g, { color: [1, 0, 0, 0.5], alpha: 0.5 })).toThrow(
    'island: fill: [1, 0, 0, 0.5] has an alpha of its own, and alpha: 0.5 beside it; write the alpha in one place: in the colour, or the colour opaque and alpha beside it',
  )
  expect(() =>
    stroke(g, { width: 1, fill: { color: [1, 0, 0, 0.5], alpha: 1 } }),
  ).toThrow(
    'island: stroke: [1, 0, 0, 0.5] has an alpha of its own, and alpha: 1 beside it',
  )
  expect(() => fill(g, { color: 0xff0000, alpha: 2 })).toThrow(
    "island: fill: alpha is 2; it's from 0 to 1",
  )
  expect(g.path).toHaveLength(5) // still there to fill
})

/** A 100 × 100 square stroked `width` wide with a gradient running left to right over its local box. */
function gradientStroke(width: number) {
  const g = graphics()
  rect(g, 0, 0, 100, 100)
  const colorStops = [
    { offset: 0, color: [0, 0, 0] as const },
    { offset: 1, color: [1, 1, 1] as const },
  ]
  stroke(g, {
    width,
    fill: linearGradient({ start: [0, 0], end: [1, 0], colorStops }),
  })
  return meshesOf(g, 1, DEFAULT_CURVE_TOLERANCE)[0]!
}

/** Each point's x and where it reads the gradient along it, by x. */
const alongX = (mesh: { positions: number[]; uvs: number[] | null }) =>
  new Map(
    mesh.positions.flatMap((v, i) =>
      i % 2 ? [] : [[v, mesh.uvs![i]!] as const],
    ),
  )

test('a negative stroke width covers the band its size does, as Pixi draws it', () => {
  const [wide, negative] = [gradientStroke(20), gradientStroke(-20)]
  expect(area(negative.positions)).toBeCloseTo(area(wide.positions), 6)
  const xs = (m: typeof wide) =>
    [...new Set(m.positions.filter((_, i) => i % 2 === 0))].sort(
      (a, b) => a - b,
    )
  expect(xs(negative)).toEqual(xs(wide)) // -10, 10, 90, 110
})

test("a stroke's local gradient spans the shape's box grown by the width on every side, sign included, as Pixi's", () => {
  // 20: the box is -20 to 120, so the outer edge at -10 reads 10 / 140
  expect(alongX(gradientStroke(20)).get(-10)).toBeCloseTo(10 / 140, 9)
  // -20: the box shrinks to 20 to 80, so -10 reads (-10 - 20) / 60, before the gradient's start
  expect(alongX(gradientStroke(-20)).get(-10)).toBeCloseTo(-30 / 60, 9)
  // -60: wider than half the square, the box turns over (60 to 40): the gradient runs right to left
  const turned = alongX(gradientStroke(-60))
  expect(turned.get(-30)! > turned.get(130)!).toBe(true)
})

/** A filled circle of radius 100 and how many triangles it makes at size 1, as a draw without a renderer of its own would. */
function circleTriangles(g = graphics()): number {
  circle(g, 0, 0, 100)
  fill(g, red)
  return meshesOf(g, 1, DEFAULT_CURVE_TOLERANCE)[0]!.positions.length / 6
}

test('by default a 100 px circle is 48 segments: the 45 that keep it within 0.25 px, up to a multiple of 4', () => {
  expect(circleTriangles()).toBe(47) // its 48 segments as triangles, as 45 made 44
})

test("a node's own curveTolerance is its alone: 0.03 rounds a circle about as Pixi does", () => {
  const fine = circleTriangles(graphics({ curveTolerance: 0.03 }))
  const pixiPoints = 4 * Math.ceil(2.3 * Math.sqrt(100 + 100)) // Pixi v8.23's buildCircle: a quarter's points from rx + ry
  expect(Math.abs(fine + 2 - pixiPoints) / pixiPoints).toBeLessThan(0.05)
  expect(circleTriangles()).toBe(47) // a node beside it keeps the default
})

test('curveTolerance covers every curve: ellipses, round corners and Bézier curves too', () => {
  const triangles = (curveTolerance: number | null) => {
    const g = graphics({ curveTolerance })
    ellipse(g, 0, 0, 80, 40)
    roundRect(g, 200, 0, 100, 50, 20)
    moveTo(g, 0, 200)
    bezierTo(g, 50, 300, 100, 100, 150, 200)
    quadraticTo(g, 200, 300, 250, 200)
    stroke(g, { width: 2, fill: red })
    return meshesOf(g, 1, DEFAULT_CURVE_TOLERANCE)[0]!.positions.length
  }
  const [coarse, fine] = [triangles(null), triangles(0.03)]
  expect(fine).toBeGreaterThan(2.5 * coarse)
})

test('changing curveTolerance makes the triangles again; going back finds the old ones', () => {
  const g = graphics()
  circle(g, 0, 0, 100)
  fill(g, red)
  const before = meshesOf(g, 1, DEFAULT_CURVE_TOLERANCE)
  g.curveTolerance = 0.03
  const fine = meshesOf(g, 1, DEFAULT_CURVE_TOLERANCE)
  expect(fine[0]!.positions.length).toBeGreaterThan(
    2 * before[0]!.positions.length,
  )
  g.curveTolerance = null
  expect(meshesOf(g, 1, DEFAULT_CURVE_TOLERANCE)).toBe(before)
})

/** A renderer without a GPU that counts the triangles a draw hands it. */
function counting(options: { curveTolerance?: number } = {}) {
  const drawn: number[] = []
  const backend = {
    ...WITHOUT_GPU_FILTERS,
    batch: () => ({}),
    addQuad: () => {},
    addTriangles: (_b: unknown, _t: unknown, t: { positions: number[] }) =>
      void drawn.push(t.positions.length / 6),
    flush: () => {},
    SDF_FRAGMENT: '',
  } as unknown as QuadBackend<null>
  const life = { signal: new AbortController().signal }
  return { view: renderer(null, { ...life, backend, ...options }), drawn }
}

test("a renderer's curveTolerance rounds every node that has none of its own", () => {
  const { view, drawn } = counting({ curveTolerance: 0.03 })
  const [plain, coarse] = [graphics({ x: 50 }), graphics({ x: 50 })]
  coarse.curveTolerance = 0.25
  for (const g of [plain, coarse]) {
    circle(g, 0, 0, 40) // inside the 100 × 100 target: not culled
    fill(g, red)
    draw(view, g)
  }
  expect(drawn[0]!).toBeGreaterThan(2 * drawn[1]!)
  const byDefault = meshesOf(plain, 1, DEFAULT_CURVE_TOLERANCE)
  expect(drawn[1]).toBe(byDefault[0]!.positions.length / 6) // its own 0.25 wins over the renderer's
})

test("the renderer's curveTolerance is a field read on every draw: a change cuts again, going back finds the old triangles", () => {
  const { view, drawn } = counting()
  const g = graphics({ x: 50 })
  circle(g, 0, 0, 40)
  fill(g, red)
  draw(view, g)
  const before = meshesOf(g, 1, DEFAULT_CURVE_TOLERANCE)
  view.curveTolerance = 0.03
  draw(view, g)
  expect(drawn[1]!).toBeGreaterThan(2 * drawn[0]!)
  view.curveTolerance = DEFAULT_CURVE_TOLERANCE
  draw(view, g)
  expect(drawn[2]).toBe(drawn[0])
  expect(meshesOf(g, 1, DEFAULT_CURVE_TOLERANCE)).toBe(before) // the same triangles, not made again
})

test('a curveTolerance of 0 or less, or not a number, throws', () => {
  expect(() => counting({ curveTolerance: 0 })).toThrow(
    'island: curveTolerance is 0;',
  )
  const g = graphics({ curveTolerance: Number.NaN })
  circle(g, 0, 0, 10)
  fill(g, red)
  expect(() => meshesOf(g, 1, DEFAULT_CURVE_TOLERANCE)).toThrow(
    'island: curveTolerance is NaN;',
  )
  expect(() => draw(counting().view, g)).toThrow('island: curveTolerance')
  const { view } = counting()
  view.curveTolerance = -1 // the renderer's, changed: refused at the next draw, even with nothing curved
  expect(() => draw(view, graphics())).toThrow(
    "island: curveTolerance is -1; it's how far a curve's segments may stray from it, in real pixels above 0 (0.25 by default)",
  )
})

/** Each point a path goes through, its curves left as they are: moves and lines only. */
const cornersOf = (g: Graphics): unknown[][] =>
  g.path.map((c) => ('x' in c && 'y' in c ? [c.op, c.x, c.y] : [c.op]))

/** A curved shape's area cut into segments: just under the exact one (they run inside the curve), by less than a thousandth. */
const justUnder = (got: number, exact: number) => {
  expect(got).toBeLessThanOrEqual(exact + 1e-6)
  expect(got).toBeGreaterThan(exact * 0.999)
}

/** The area a filled shape covers, curves cut finely. */
const filledArea = (draw: (g: Graphics) => void) => {
  const g = graphics()
  draw(g)
  fill(g, red)
  return area(meshesOf(g, 1, 0.01)[0]!.positions)
}

test("star: points * 2 corners from the top, clockwise, the inner ones at half the radius unless said; Pixi's geometry", () => {
  const g = graphics()
  star(g, 100, 80, 5, 50, 0, 0.3)
  const corners: number[][] = []
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 25 : 50
    const angle = (i * Math.PI * 2) / 10 - Math.PI / 2 + 0.3
    corners.push([100 + r * Math.cos(angle), 80 + r * Math.sin(angle)])
  }
  expect(cornersOf(g)).toEqual([
    ['move', ...corners[0]!],
    ...corners.slice(1).map((c) => ['line', ...c]),
    ['close'],
  ])
  const thin = graphics()
  star(thin, 0, 0, 4, 40, 10)
  expect(cornersOf(thin)[1]).toEqual([
    'line',
    10 * Math.cos(-Math.PI / 4),
    10 * Math.sin(-Math.PI / 4),
  ])
})

test("regularPoly: sides corners from the top, the other way round, at least 3, whole; Pixi's geometry", () => {
  const g = graphics()
  regularPoly(g, 0, 0, 10, 6.7, 0.1)
  const corners = Array.from({ length: 6 }, (_, i) => {
    const angle = -Math.PI / 2 + 0.1 - (i * Math.PI * 2) / 6
    return [10 * Math.cos(angle), 10 * Math.sin(angle)]
  })
  expect(cornersOf(g)).toEqual([
    ['move', ...corners[0]!],
    ...corners.slice(1).map((c) => ['line', ...c]),
    ['close'],
  ])
  const two = graphics()
  regularPoly(two, 0, 0, 10, 2)
  expect(cornersOf(two)).toHaveLength(4) // a triangle: three corners and the close
})

test('roundPoly: each corner a curve corner long; 0 is a regularPoly; corners as long as a side are shortened', () => {
  const sharp = graphics()
  regularPoly(sharp, 0, 0, 30, 5)
  const unrounded = graphics()
  roundPoly(unrounded, 0, 0, 30, 5, 0)
  expect(unrounded.path).toEqual(sharp.path)
  const rounded = graphics()
  roundPoly(rounded, 0, 0, 30, 5, 6)
  expect(rounded.path.filter((c) => c.op === 'quadratic')).toHaveLength(5)
  const pentagon = filledArea((g) => regularPoly(g, 0, 0, 30, 5))
  const softer = filledArea((g) => roundPoly(g, 0, 0, 30, 5, 6))
  expect(softer).toBeLessThan(pentagon)
  expect(softer).toBeGreaterThan(pentagon * 0.9)
  const capped = graphics()
  roundPoly(capped, 0, 0, 30, 5, 1000) // no longer than a side allows: the shape stays whole
  expect(capped.path.every((c) => !('x' in c) || Number.isFinite(c.x))).toBe(
    true,
  )
})

test('roundShape: a polygon with round corners, by arcs or by quadratic curves; a point may have its own radius', () => {
  const square = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 0, y: 100, radius: 0 }, // this one stays sharp
  ]
  const byArcs = filledArea((g) => roundShape(g, square, 20))
  justUnder(byArcs, 10000 - 3 * (400 - 100 * Math.PI)) // three corners rounded: each loses r² − πr²/4
  const byCurves = filledArea((g) => roundShape(g, square, 20, true))
  expect(byCurves).toBeLessThan(10000)
  expect(byCurves).toBeGreaterThan(byArcs - 400)
  const g = graphics()
  roundShape(
    g,
    [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ],
    5,
  ) // fewer than 3 points: nothing
  expect(g.path).toEqual([])
})

test('filletRect: round corners, inward when negative, no more than half the smaller side; 0 is a rect', () => {
  const r = 10
  justUnder(
    filledArea((g) => filletRect(g, 0, 0, 100, 60, r)),
    6000 - 4 * (r * r - (Math.PI * r * r) / 4),
  )
  // a quarter circle bitten from each corner: the bites' segments run inside them, so a hair over
  const bitten = filledArea((g) => filletRect(g, 0, 0, 100, 60, -r))
  expect(Math.abs(bitten - (6000 - Math.PI * r * r))).toBeLessThan(6)
  const plain = graphics()
  rect(plain, 5, 5, 20, 10)
  const zero = graphics()
  filletRect(zero, 5, 5, 20, 10, 0)
  expect(zero.path).toEqual(plain.path)
  justUnder(
    filledArea((g) => filletRect(g, 0, 0, 40, 40, 500)),
    Math.PI * 400,
  ) // capped at 20: a circle
})

test('chamferRect: corners cut off chamfer long each way, no more than half the smaller side; 0 or less is a rect', () => {
  expect(filledArea((g) => chamferRect(g, 0, 0, 100, 60, 10))).toBeCloseTo(
    6000 - 4 * 50,
    6,
  )
  const diamond = graphics()
  chamferRect(diamond, 0, 0, 40, 40, 100) // capped at 20: the cut corners meet, repeated points dropped
  expect(cornersOf(diamond)).toEqual([
    ['move', 20, 0],
    ['line', 40, 20],
    ['line', 20, 40],
    ['line', 0, 20],
    ['close'],
  ])
  const plain = graphics()
  rect(plain, 0, 0, 10, 10)
  const none = graphics()
  chamferRect(none, 0, 0, 10, 10, -3)
  expect(none.path).toEqual(plain.path)
})

test("arcTo: Canvas 2D's arc tangent to the line in and the line out; in a line, or radius 0, a line to the corner", () => {
  const g = graphics()
  moveTo(g, 0, 0)
  arcTo(g, 100, 0, 100, 100, 20)
  expect(g.path.slice(1)).toEqual([
    {
      op: 'arc',
      x: 80,
      y: 20,
      radius: 20,
      start: -Math.PI / 2,
      end: 0,
      anticlockwise: false,
    },
  ])
  const straight = graphics()
  moveTo(straight, 0, 0)
  arcTo(straight, 50, 0, 100, 0, 20)
  arcTo(straight, 100, 50, 100, 80, 0)
  expect(cornersOf(straight)).toEqual([
    ['move', 0, 0],
    ['line', 50, 0],
    ['line', 100, 50],
  ])
  const fresh = graphics()
  arcTo(fresh, 10, 10, 20, 0, 5) // no point yet: it starts at the corner, as Canvas 2D does
  expect(cornersOf(fresh)[0]).toEqual(['move', 10, 10])
})

test('arcTo after an ellipse, a line and a close starts where the run did: at the ellipse’s end, where the line began', () => {
  const g = graphics()
  ellipse(g, 50, 50, 10, 10)
  lineTo(g, 100, 50)
  closePath(g)
  arcTo(g, 120, 50, 120, 90, 10)
  expect(g.path.slice(3)).toEqual([
    {
      op: 'arc',
      x: 110,
      y: 60,
      radius: 10,
      start: -Math.PI / 2,
      end: 0,
      anticlockwise: false,
    },
  ])
})

test('arcTo after a run that began with an arc and no move, then a close, starts where the arc began, as flatten does', () => {
  const g = graphics()
  arc(g, 50, 50, 10, 0, Math.PI)
  closePath(g)
  arcTo(g, 120, 50, 120, 90, 10)
  expect(g.path.slice(2)).toEqual([
    {
      op: 'arc',
      x: 110,
      y: 60,
      radius: 10,
      start: -Math.PI / 2,
      end: 0,
      anticlockwise: false,
    },
  ])
})

test('arcTo after a path that opens with a close, then a line and a close, starts where the line began, as flatten does', () => {
  const g = graphics()
  closePath(g)
  lineTo(g, 5, 5)
  closePath(g)
  arcTo(g, 65, 5, 65, 45, 10)
  expect(g.path.slice(3)).toEqual([
    {
      op: 'arc',
      x: 55,
      y: 15,
      radius: 10,
      start: -Math.PI / 2,
      end: 0,
      anticlockwise: false,
    },
  ])
})

test("arcToSvg: an SVG arc from where the path is, the turn in degrees, as svgPath's A", () => {
  const g = graphics()
  moveTo(g, 0, 0)
  arcToSvg(g, 50, 30, 20, 1, 0, 100, 10)
  const same = graphics()
  svgPath(same, 'M 0 0 A 50 30 20 1 0 100 10')
  expect(g.path).toEqual(same.path)
})

/** A pixel line from (0, 0) to (20, 0), its node drawn five times its size. */
function pixelLineAt5(fields = {}) {
  const g = graphics({ scaleX: 5, scaleY: 5, ...fields })
  moveTo(g, 0, 0)
  lineTo(g, 20, 0)
  stroke(g, { width: 8, cap: 'square', fill: red, pixelLine: true })
  return g
}

test('a pixel line is one unit wide wherever it lands, turned, grown or skewed: width, cap and join are left out', () => {
  const g = graphics()
  moveTo(g, 0, 0)
  lineTo(g, 30, 0)
  lineTo(g, 30, 40)
  stroke(g, {
    width: 8,
    join: 'miter',
    cap: 'round',
    fill: red,
    pixelLine: true,
  })
  const mesh = meshesOf(g, 1, DEFAULT_CURVE_TOLERANCE)[0]!
  expect(mesh.positions).toEqual([0, 0, 30, 0, 30, 0, 30, 40]) // a pair of points per segment
  const [c, s] = [Math.cos(0.7), Math.sin(0.7)]
  for (const world of [
    [3 * c, 3 * s, -3 * s, 3 * c, 7, 9],
    [0.4, 0, 0.9, 2.5, -3, 1], // grown unevenly and skewed
  ] as const) {
    const triangles = placed(mesh, world)
    const onScreen = (x: number, y: number) =>
      [world[0] * x + world[2] * y, world[1] * x + world[3] * y] as const
    const lengths = [onScreen(30, 0), onScreen(0, 40)].map(([x, y]) =>
      Math.hypot(x, y),
    )
    expect(area(triangles)).toBeCloseTo(lengths[0]! + lengths[1]!, 9) // one unit wide, ends not extended
  }
})

test('a closed run gets its closing segment as a pixel line; repeated points are left out', () => {
  const g = graphics()
  rect(g, 0, 0, 10, 5)
  stroke(g, { width: 1, fill: red, pixelLine: true })
  const { positions } = meshesOf(g, 1, DEFAULT_CURVE_TOLERANCE)[0]!
  expect(positions.length / 4).toBe(4)
  expect(positions.slice(-4)).toEqual([0, 5, 0, 0])
})

test('a pixel line is hit and measured as it is drawn, half a unit each side, not by its width (Pixi ignores pixelLine there)', () => {
  const g = pixelLineAt5()
  const at = (x: number, y: number) =>
    hitTest.contains(g, hitTest.toLocal(g, hitTest.fromPointer(x, y)))
  expect([
    at(50, 0.4),
    at(50, -0.4),
    at(50, 0.6),
    at(100.3, 0),
    at(-0.3, 0),
  ]).toEqual([true, true, false, false, false])
  const root = group()
  add(root, g, { signal: new AbortController().signal })
  const box = boundsOf(g, { root })
  expect([box.x, box.y, box.width, box.height]).toEqual([0, -0.5, 100, 1])
})

test("a pixel line isn't kept on the GPU even with batchMode 'no-batch': its triangles are made where it is drawn, each draw", () => {
  const { view, drawn } = counting() // its backend has no replay: keeping would throw
  const g = pixelLineAt5({ x: 50, batchMode: 'no-batch' })
  draw(view, g)
  g.scaleX = 2
  draw(view, g)
  expect(drawn).toEqual([2, 2])
})

test('image adds the texture as a filled rectangle of its own, its own size at 0, 0 by default; the path being written stays', () => {
  const panda = { width: 40, height: 30 }
  const g = graphics()
  moveTo(g, 1, 1)
  lineTo(g, 5, 5)
  image(g, panda)
  image(g, panda, { x: 10, y: 20, width: 8, height: 4, tint: [1, 0, 0] })
  expect(g.path).toEqual([
    { op: 'move', x: 1, y: 1 },
    { op: 'line', x: 5, y: 5 },
  ])
  const [whole, small] = g.drawn as Extract<
    Graphics['drawn'][number],
    { kind: 'fill' }
  >[]
  expect(whole!.path).toEqual([
    { op: 'move', x: 0, y: 0 },
    { op: 'line', x: 40, y: 0 },
    { op: 'line', x: 40, y: 30 },
    { op: 'line', x: 0, y: 30 },
    { op: 'close' },
  ])
  expect(whole!.color).toEqual([1, 1, 1, 1])
  expect(whole!.paint).toMatchObject({
    kind: 'texture',
    texture: panda,
    textureSpace: 'local',
  })
  expect(small!.path[2]).toEqual({ op: 'line', x: 18, y: 24 })
  expect(small!.color).toEqual([1, 0, 0, 1])
})

test("image's own size is a half-size texture's (resolution 0.5) full-size twin's", () => {
  const g = graphics()
  image(g, { width: 20, height: 15, resolution: 0.5 })
  const [whole] = g.drawn as Extract<
    Graphics['drawn'][number],
    { kind: 'fill' }
  >[]
  expect(whole!.path[2]).toEqual({ op: 'line', x: 40, y: 30 })
})

test('image takes finite numbers only', () => {
  expect(() => image(graphics(), { width: 4, height: 4 }, { x: NaN })).toThrow(
    'island: image takes finite x, y, width and height, not NaN, 0, 4 and 4',
  )
})

test('a path of a million points is written whole: the path functions take any number of commands', () => {
  const points = Array.from({ length: 2_000_000 }, (_, i) => i % 1000)
  const g = graphics()
  poly(g, points)
  expect(g.path).toHaveLength(1_000_001) // a move, the lines, the close
})
