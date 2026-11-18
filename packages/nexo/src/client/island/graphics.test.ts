import { expect, test } from 'bun:test'
import {
  circle,
  cut,
  erase,
  fill,
  graphics,
  lineTo,
  moveTo,
  rect,
  roundRect,
  stroke,
  bezierTo,
  ellipse,
  quadraticTo,
  type Graphics,
} from './graphics'
import { linearGradient } from './fills'
import type { QuadBackend } from './backend'
import { draw } from './draw'
import { renderer } from './renderer'
import { WITHOUT_GPU_FILTERS } from './test-backend.fixture'
import { fillTriangles } from './vector/fill'
import { flatten } from './vector/path'
import { DEFAULT_CURVE_TOLERANCE, meshesOf } from './vector/mesh'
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

test('by default a 100 px circle is 45 segments: 0.25 px from the curve', () => {
  expect(circleTriangles()).toBe(44) // its 45 segments as triangles, the count before curveTolerance came
})

test("a node's own curveTolerance is its alone: 0.03 rounds a circle about as Pixi does", () => {
  const fine = circleTriangles(graphics({ curveTolerance: 0.03 }))
  const pixiPoints = 4 * Math.ceil(2.3 * Math.sqrt(100 + 100)) // Pixi v8.23's buildCircle: a quarter's points from rx + ry
  expect(Math.abs(fine + 2 - pixiPoints) / pixiPoints).toBeLessThan(0.05)
  expect(circleTriangles()).toBe(44) // a node beside it keeps the default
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
    "island: curveTolerance is -1; it's how far a curve's segments may stray from it, in screen pixels above 0 (0.25 by default)",
  )
})
