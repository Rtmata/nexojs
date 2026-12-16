/** Fills without a GPU: gradients and patterns as frozen values, and where each point reads them. */
import { expect, test } from 'bun:test'
import {
  gradientPixels,
  gradientStrip,
  linearGradient,
  pattern,
  radialGradient,
  radialSpaceOf,
  uvsOf,
  type PatternTexture,
} from './fills'
import { fill, graphics, rect, stroke } from './graphics'
import { DEFAULT_CURVE_TOLERANCE, meshesOf } from './vector/mesh'

const stops = [
  { offset: 0, color: 0xff0000 },
  { offset: 1, color: [0, 0, 1] as [number, number, number] },
]

test('a gradient is frozen to its stops and their colours: changing one throws', () => {
  const start: [number, number] = [0, 0]
  const sky = linearGradient({ start, end: [0, 1], colorStops: stops })
  start[0] = 5 // the caller's array is copied
  expect(sky.start).toEqual([0, 0])
  expect(sky.textureSpace).toBe('local')
  expect(sky.wrapMode).toBe('clamp')
  expect(() => ((sky as any).wrapMode = 'repeat')).toThrow(TypeError)
  expect(() => ((sky.start as any)[0] = 1)).toThrow(TypeError)
  expect(() => (sky.colorStops as any).push(stops[0])).toThrow(TypeError)
  expect(() => ((sky.colorStops[0] as any).offset = 0.5)).toThrow(TypeError)
  expect(() => ((sky.colorStops[1]!.color as any)[0] = 1)).toThrow(TypeError)
  const glow = radialGradient({
    center: [0.5, 0.5],
    innerRadius: 0,
    outerCenter: [0.5, 0.5],
    outerRadius: 0.5,
    colorStops: stops,
  })
  expect(() => ((glow as any).outerRadius = 1)).toThrow(TypeError)
})

test('a gradient that can be no gradient says why', () => {
  expect(() =>
    linearGradient({ start: [1, 1], end: [1, 1], colorStops: stops }),
  ).toThrow(
    'island: linearGradient: start and end are both [1,1]; a gradient needs a line to run along',
  )
  expect(() =>
    linearGradient({ start: [0, 0], end: [1, 0], colorStops: [] }),
  ).toThrow('island: linearGradient: colorStops is empty; give it at least one')
  expect(() =>
    linearGradient({
      start: [0, 0],
      end: [1, 0],
      colorStops: [{ offset: 1.5, color: 0 }],
    }),
  ).toThrow("island: linearGradient: a stop's offset is 1.5; it's from 0 to 1")
  const circles = {
    center: [0.5, 0.5],
    innerRadius: 0.2,
    outerCenter: [0.5, 0.5],
    outerRadius: 0.2,
    colorStops: stops,
  } as const
  expect(() => radialGradient(circles)).toThrow(
    'island: radialGradient: both circles are [0.5,0.5] radius 0.2; equal circles make no gradient (Canvas 2D paints nothing with them), so give them another centre or radius',
  )
  expect(() => radialGradient({ ...circles, innerRadius: -1 })).toThrow(
    'island: radialGradient: its circles are [0.5,0.5] radius -1 and [0.5,0.5] radius 0.2; centres are numbers and radii 0 or more',
  )
  expect(() => radialGradient({ ...circles, center: [NaN, 0] })).toThrow(
    'island: radialGradient: its circles are [NaN,0] radius 0.2',
  )
})

test('a radial gradient takes any two circles that differ: apart, one holding the other or not (a cone)', () => {
  const circles = { colorStops: stops, innerRadius: 0.3, outerRadius: 0.1 }
  const cone = radialGradient({
    ...circles,
    center: [0, 0],
    outerCenter: [1, 0],
  })
  expect([cone.innerRadius, cone.outerRadius, cone.wrapMode]).toEqual([
    0.3,
    0.1,
    'clamp',
  ])
  const shrinking = radialGradient({
    ...circles,
    center: [0, 0],
    outerCenter: [0, 0],
    wrapMode: 'mirror',
  })
  expect(shrinking.wrapMode).toBe('mirror')
})

test("a pattern's texture must wrap as its repetition says, each axis", () => {
  const across: PatternTexture = {
    width: 2,
    height: 1,
    wrapS: 'repeat',
    wrapT: 'clamp',
  }
  const stripes = pattern(across, { repetition: 'repeat-x' })
  expect(() => ((stripes as any).repetition = 'repeat')).toThrow(TypeError)
  expect(() => pattern(across, { repetition: 'repeat' })).toThrow(
    "island: pattern: 'repeat' needs a texture made with wrapS: 'repeat' and wrapT: 'repeat'; this one has 'repeat' and 'clamp'",
  )
  expect(() => pattern(across, { repetition: 'repeat-y' })).toThrow(
    "island: pattern: 'repeat-y' needs a texture made with wrapS: 'clamp' and wrapT: 'repeat'; this one has 'repeat' and 'clamp'",
  )
})

test('a pattern or texture fill whose matrix squashes it flat, or holds no number, throws: no point could find its place in it', () => {
  const tile: PatternTexture = {
    width: 2,
    height: 2,
    wrapS: 'repeat',
    wrapT: 'repeat',
  }
  const flat = [1, 2, 2, 4, 0, 0] as const // both axes along one line
  expect(() => pattern(tile, { repetition: 'repeat', matrix: flat })).toThrow(
    'island: pattern: its matrix [1,2,2,4,0,0] squashes it flat or holds no number, so no point finds its place in it; give it one with area (a, b, c, d where a × d ≠ b × c)',
  )
  const g = graphics()
  rect(g, 0, 0, 10, 10)
  expect(() => fill(g, { texture: tile, matrix: [0, 0, 0, 1, 0, 0] })).toThrow(
    'island: fill: its matrix [0,0,0,1,0,0] squashes',
  )
  rect(g, 0, 0, 10, 10)
  expect(() =>
    stroke(g, {
      width: 1,
      fill: { texture: tile, matrix: [NaN, 0, 0, 1, 0, 0] },
    }),
  ).toThrow('island: stroke: its matrix [NaN,0,0,1,0,0] squashes')
})

/** A 20 × 10 rectangle at 10, 30, as two triangles, and its box. */
const box = [10, 30, 30, 30, 30, 40, 10, 30, 30, 40, 10, 40]
const around = [10, 30, 20, 10] as const

test('a linear gradient in local space runs over the shape box; in global space, over the node pixels', () => {
  const across = { start: [0, 0], end: [1, 0], colorStops: stops } as const
  const local = uvsOf(box, linearGradient(across), around)
  expect(local.filter((_, i) => i % 2 === 0)).toEqual([0, 1, 1, 0, 1, 0])
  expect(local.filter((_, i) => i % 2 === 1)).toEqual([
    0.5, 0.5, 0.5, 0.5, 0.5, 0.5,
  ])
  const global = uvsOf(
    box,
    linearGradient({ ...across, end: [40, 0], textureSpace: 'global' }),
    around,
  )
  expect(global.slice(0, 4)).toEqual([0.25, 0.5, 0.75, 0.5])
  const diagonal = uvsOf(
    box,
    linearGradient({ start: [0, 0], end: [1, 1], colorStops: stops }),
    around,
  )
  expect(diagonal.slice(0, 6)).toEqual([0, 0.5, 0.5, 0.5, 1, 0.5]) // halfway at the top right
})

test("a radial gradient's points are in the space it is worked out in: one centre at 0, the larger radius 1", () => {
  const uvs = uvsOf(
    box,
    radialGradient({
      center: [0.5, 0.5],
      innerRadius: 0,
      outerCenter: [0.5, 0.5],
      outerRadius: 0.25,
      colorStops: stops,
    }),
    around,
  )
  expect(uvs.slice(0, 6)).toEqual([-2, -2, 2, -2, 2, 2])
})

test('radialSpaceOf turns, moves and scales two centres onto (0, 0) and (1, 0); one centre, or two closer than the floats tell apart, scales the larger radius to 1', () => {
  const circles = { colorStops: stops, innerRadius: 1, outerRadius: 3 }
  const down = radialGradient({
    ...circles,
    center: [1, 1],
    outerCenter: [1, 3],
    textureSpace: 'global',
  })
  const apart = radialSpaceOf(down)
  expect([apart.kind, apart.r0, apart.dr]).toEqual(['radial', 0.5, 1])
  // the start centre, the end centre, and a point beside the start centre, across the line between them
  expect(uvsOf([1, 1, 1, 3, 2, 1], down, [0, 0, 1, 1])).toEqual([
    0, 0, 1, 0, 0, -0.5,
  ])
  const one = radialSpaceOf(
    radialGradient({ ...circles, center: [1, 1], outerCenter: [1, 1] }),
  )
  expect([one.kind, one.r0, one.dr]).toEqual(['concentric', 1 / 3, 2 / 3])
  const nearly = radialSpaceOf(
    radialGradient({ ...circles, center: [1, 1], outerCenter: [1, 1 + 1e-6] }),
  )
  expect(nearly.kind).toBe('concentric')
})

test("a gradient's matrix places its space in its textureSpace, as a pattern's: its points and circles go through it", () => {
  // the box's 0 to 1 laid over the 20 × 10 box in node pixels: as the same gradient in local space
  const overBox = [20, 0, 0, 10, 10, 30] as const
  const across = { start: [0, 0], end: [1, 0], colorStops: stops } as const
  const placed = linearGradient({
    ...across,
    textureSpace: 'global',
    matrix: overBox,
  })
  expect(uvsOf(box, placed, around)).toEqual(
    uvsOf(box, linearGradient(across), around),
  )
  // the stripes lean with a slant: a point straight below the start, slanted back, is still at 0
  const slanted = linearGradient({ ...across, matrix: [1, 0, 1, 1, 0, 0] })
  expect(uvsOf([0.5, 0.5], slanted, [0, 0, 1, 1])).toEqual([0, 0.5])
  // a circle stretched twice as wide is an ellipse: 2 across and 1 down from its centre are both on its edge
  const oval = radialGradient({
    center: [0, 0],
    innerRadius: 0,
    outerCenter: [0, 0],
    outerRadius: 1,
    colorStops: stops,
    textureSpace: 'global',
    matrix: [2, 0, 0, 1, 5, 5],
  })
  expect(uvsOf([7, 5, 5, 6], oval, [0, 0, 1, 1])).toEqual([1, 0, 0, 1])
})

test("a gradient's matrix is copied and frozen, none by default; one that squashes it flat throws", () => {
  const matrix: [number, number, number, number, number, number] = [
    2, 0, 0, 1, 0, 0,
  ]
  const across = { start: [0, 0], end: [1, 0], colorStops: stops } as const
  const placed = linearGradient({ ...across, matrix })
  matrix[0] = 5
  expect(placed.matrix).toEqual([2, 0, 0, 1, 0, 0])
  expect(() => ((placed.matrix as any)[0] = 1)).toThrow(TypeError)
  expect(linearGradient(across).matrix).toEqual([1, 0, 0, 1, 0, 0])
  const circle = {
    center: [0.5, 0.5],
    innerRadius: 0,
    outerCenter: [0.5, 0.5],
    outerRadius: 0.5,
    colorStops: stops,
  } as const
  expect(radialGradient(circle).matrix).toEqual([1, 0, 0, 1, 0, 0])
  expect(() =>
    linearGradient({ ...across, matrix: [1, 2, 2, 4, 0, 0] }),
  ).toThrow(
    'island: linearGradient: its matrix [1,2,2,4,0,0] squashes it flat or holds no number',
  )
  expect(() =>
    radialGradient({ ...circle, matrix: [1, 0, 0, Infinity, 0, 0] }),
  ).toThrow('island: radialGradient: its matrix [1,0,0,Infinity,0,0] squashes')
})

test('a pattern is one texture pixel per node pixel; a texture fill is placed by its matrix', () => {
  const tile: PatternTexture = {
    width: 10,
    height: 5,
    wrapS: 'repeat',
    wrapT: 'repeat',
  }
  const tiled = uvsOf(box, pattern(tile, { repetition: 'repeat' }), around)
  expect(tiled.slice(0, 4)).toEqual([1, 6, 3, 6])
  const placed = uvsOf(
    box,
    {
      kind: 'texture',
      texture: tile,
      matrix: [2, 0, 0, 2, 10, 30], // twice its size, its corner on the box's
      textureSpace: 'global',
    },
    around,
  )
  expect(placed.slice(0, 6)).toEqual([0, 0, 1, 0, 1, 1])
})

test('a global pattern of a half-size texture (resolution 0.5) repeats as its full-size twin', () => {
  const repeat = { wrapS: 'repeat', wrapT: 'repeat' } as const
  const full = pattern(
    { width: 10, height: 5, ...repeat },
    { repetition: 'repeat' },
  )
  const half = pattern(
    { width: 5, height: 2.5, resolution: 0.5, ...repeat },
    { repetition: 'repeat' },
  )
  expect(uvsOf(box, half, around)).toEqual(uvsOf(box, full, around))
})

test("a pattern is global by default and placed by its matrix, local over the shape's box, as Pixi's FillPattern", () => {
  const tile: PatternTexture = {
    width: 10,
    height: 5,
    wrapS: 'repeat',
    wrapT: 'repeat',
  }
  const plain = pattern(tile, { repetition: 'repeat' })
  expect([plain.textureSpace, plain.matrix]).toEqual([
    'global',
    [1, 0, 0, 1, 0, 0],
  ])
  const matrix: [number, number, number, number, number, number] = [
    2, 0, 0, 2, 10, 30,
  ]
  const placed = pattern(tile, { repetition: 'repeat', matrix })
  matrix[0] = 5 // the caller's array is copied
  expect(() => ((placed.matrix as any)[0] = 1)).toThrow(TypeError)
  expect(uvsOf(box, placed, around).slice(0, 6)).toEqual([0, 0, 1, 0, 1, 1])
  const local = pattern(tile, {
    repetition: 'repeat',
    textureSpace: 'local',
    matrix: [0.5, 0, 0, 1, 0, 0], // half the box across: twice over it
  })
  expect(uvsOf(box, local, around)).toEqual([
    0, 0, 2, 0, 2, 1, 0, 0, 2, 1, 0, 1,
  ])
})

test("a local texture fill stretches over the shape's box, its matrix in the box's 0 to 1, as Pixi's", () => {
  const texture = { width: 10, height: 5 }
  const stretched = uvsOf(
    box,
    {
      kind: 'texture',
      texture,
      matrix: [1, 0, 0, 1, 0, 0],
      textureSpace: 'local',
    },
    around,
  )
  expect(stretched).toEqual([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1])
  const halfAcross = uvsOf(
    box,
    {
      kind: 'texture',
      texture,
      matrix: [0.5, 0, 0, 1, 0, 0], // the texture across half the box: twice over it
      textureSpace: 'local',
    },
    around,
  )
  expect(halfAcross.filter((_, i) => i % 2 === 0)).toEqual([0, 2, 2, 0, 2, 0])
})

test("a texture fill is local by default; a stroke's spans the shape's box grown by its width, as Pixi's", () => {
  const texture = { width: 10, height: 10 }
  const g = graphics()
  rect(g, 0, 0, 10, 10)
  fill(g, { texture })
  stroke(g, { width: 2, fill: { texture } })
  expect(g.drawn[0]!.paint).toMatchObject({ textureSpace: 'local' })
  const [filled, stroked] = meshesOf(g, 1, DEFAULT_CURVE_TOLERANCE)
  expect(Math.min(...filled!.uvs!)).toBe(0)
  expect(Math.max(...filled!.uvs!)).toBe(1)
  // the band runs from -1 to 11; the box it reads, from -2 to 12
  expect(Math.min(...stroked!.uvs!)).toBeCloseTo(1 / 14, 9)
  expect(Math.max(...stroked!.uvs!)).toBeCloseTo(13 / 14, 9)
})

test("a path of two shapes lays a local paint over each one's own box, as Pixi's, fill and stroke", () => {
  const sky = linearGradient({ start: [0, 0], end: [1, 0], colorStops: stops })
  const g = graphics()
  rect(g, 0, 0, 10, 10)
  rect(g, 100, 0, 30, 10)
  fill(g, sky)
  stroke(g, { width: 2, fill: sky })
  const [filled, stroked] = meshesOf(g, 1, DEFAULT_CURVE_TOLERANCE)
  // each rectangle's triangles: six points, the gradient across it from 0 to 1
  const across = (uvs: number[], from: number, to: number) =>
    uvs.slice(from * 2, to * 2).filter((_, i) => i % 2 === 0)
  for (const [from, to] of [
    [0, 6],
    [6, 12],
  ] as const) {
    expect(Math.min(...across(filled!.uvs!, from, to))).toBe(0)
    expect(Math.max(...across(filled!.uvs!, from, to))).toBe(1)
  }
  // the second band runs from 99 to 131, its box from 98 to 132
  const half = stroked!.positions.length / 4
  const second = across(stroked!.uvs!, half, half * 2)
  expect(Math.min(...second)).toBeCloseTo(1 / 34, 9)
  expect(Math.max(...second)).toBeCloseTo(33 / 34, 9)
})

test("a texture fill's matrix is copied and frozen, as a gradient's: a later change to the caller's array doesn't reach the shape", () => {
  const matrix: [number, number, number, number, number, number] = [
    1, 0, 0, 1, 0, 0,
  ]
  const g = graphics()
  rect(g, 0, 0, 10, 10)
  fill(g, { texture: { width: 10, height: 10 }, matrix })
  matrix[4] = 50
  const paint = g.drawn[0]!.paint as { matrix: readonly number[] }
  expect(paint.matrix).toEqual([1, 0, 0, 1, 0, 0])
  expect(() => ((paint.matrix as any)[4] = 1)).toThrow(TypeError)
})

test('fill and stroke keep a gradient as it is over white, a texture fill copied, a colour with no paint', () => {
  const sky = linearGradient({ start: [0, 0], end: [0, 1], colorStops: stops })
  const g = graphics()
  rect(g, 10, 30, 20, 10)
  fill(g, sky)
  const texture = { width: 10, height: 10 }
  const style = { texture, color: 0x808080 }
  rect(g, 0, 0, 10, 10)
  fill(g, style)
  rect(g, 0, 0, 10, 10)
  stroke(g, { width: 2, fill: sky })
  rect(g, 0, 0, 10, 10)
  fill(g, 0xff0000)
  const [gradient, textured, stroked, plain] = g.drawn
  expect([gradient!.paint, gradient!.color]).toStrictEqual([sky, [1, 1, 1, 1]])
  expect(textured!.paint).toStrictEqual({
    kind: 'texture',
    texture,
    matrix: [1, 0, 0, 1, 0, 0],
    textureSpace: 'local',
  })
  expect(Object.isFrozen(textured!.paint)).toBe(true)
  expect(textured!.color[0]).toBeCloseTo(128 / 255, 6)
  expect(stroked!.paint).toBe(sky)
  expect(plain!.paint).toBeNull()
  const meshes = meshesOf(g, 1, DEFAULT_CURVE_TOLERANCE)
  expect(meshes[0]!.uvs!.filter((_, i) => i % 2 === 1).sort()).toEqual([
    0.5, 0.5, 0.5, 0.5, 0.5, 0.5,
  ])
  expect(meshes[3]!.uvs).toBeNull()
})

test("a stroke's paint is its fill: there is no color beside it", () => {
  const g = graphics()
  rect(g, 0, 0, 10, 10)
  stroke(g, { width: 2, fill: 0x00ff00 })
  expect(g.drawn[0]!.color).toEqual([0, 1, 0, 1])
  rect(g, 0, 0, 10, 10)
  // @ts-expect-error: the field is `fill`, as Pixi's StrokeStyle.fill
  expect(() => stroke(g, { width: 2, color: 0x00ff00 })).toThrow(
    'island: stroke needs fill (a colour, gradient, pattern or texture)',
  )
})

/** The strip's pixel i, straight RGBA bytes. */
const at = (strip: Uint8ClampedArray, i: number) => [
  ...strip.slice(i * 4, i * 4 + 4),
]

test("a gradient's strip is 1024 pixels, each its middle's colour; the ends are the first and last stops exactly", () => {
  const strip = gradientStrip([
    { offset: 0, color: [1, 1, 1] },
    { offset: 1, color: [0, 0, 0] },
  ])
  expect(strip.length).toBe(1024 * 4)
  expect([at(strip, 0), at(strip, 1023)]).toEqual([
    [255, 255, 255, 255],
    [0, 0, 0, 255],
  ])
  expect(at(strip, 511)).toEqual([128, 128, 128, 255]) // its middle at 511.5 / 1024: 0.5005 white
  for (let i = 1; i < 1024; i++)
    expect(at(strip, i)[0]!).toBeLessThanOrEqual(at(strip, i - 1)[0]!) // no noise: it only falls
})

test("colours and alpha mix straight, not premultiplied, as Canvas 2D's gradients", () => {
  const strip = gradientStrip([
    { offset: 0, color: [1, 0, 0, 0] },
    { offset: 1, color: [0, 0, 1, 1] },
  ])
  expect(at(strip, 511)).toEqual([128, 0, 127, 127]) // see-through red half way to blue: the red still counts
})

test('two stops at one offset make a hard edge, the later one after it; out of order, they are sorted; past the ends, the end stops', () => {
  const edge = gradientStrip([
    { offset: 0.5, color: [1, 0, 0] }, // first of the two at 0.5: it ends the red
    { offset: 0, color: [1, 0, 0] },
    { offset: 0.5, color: [0, 0, 1] }, // later: the blue starts there
    { offset: 1, color: [0, 0, 1] },
  ])
  expect([at(edge, 511), at(edge, 512)]).toEqual([
    [255, 0, 0, 255],
    [0, 0, 255, 255],
  ])
  const inside = gradientStrip([
    { offset: 0.25, color: [1, 0, 0] },
    { offset: 0.75, color: [0, 0, 1] },
  ])
  expect([
    at(inside, 0),
    at(inside, 255),
    at(inside, 768),
    at(inside, 1023),
  ]).toEqual([
    [255, 0, 0, 255],
    [255, 0, 0, 255],
    [0, 0, 255, 255],
    [0, 0, 255, 255],
  ])
})

/** The strip read where the GPU reads it, between its two nearest pixels' middles. */
function stripAt(strip: Uint8ClampedArray, t: number): number[] {
  const at = Math.min(Math.max(t * 1024 - 0.5, 0), 1023)
  const [i, k] = [Math.floor(at), at - Math.floor(at)]
  const j = Math.min(i + 1, 1023)
  return [0, 1, 2, 3].map(
    (c) => strip[i * 4 + c]! * (1 - k) + strip[j * 4 + c]! * k,
  )
}

test('gradientPixels colours each pixel where uvsOf puts its middle along a linear gradient, the strip read as the GPU reads it', () => {
  const gradient = linearGradient({
    start: [0, 0],
    end: [1, 0.5],
    colorStops: [
      { offset: 0, color: 0xff0000 },
      { offset: 1, color: 0x0000ff },
    ],
    matrix: [1, 0.2, -0.1, 1, 0.05, 0],
  })
  const [width, height] = [8, 4]
  const box = [0, 0, width, height] as const
  const pixels = gradientPixels(gradient, width, height, (x, y) => [
    x / width,
    y / height,
  ])
  const strip = gradientStrip(gradient.colorStops)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const [t] = uvsOf([x + 0.5, y + 0.5], gradient, box)
      const want = stripAt(strip, Math.min(Math.max(t!, 0), 1))
      const got = [
        ...pixels.slice((y * width + x) * 4, (y * width + x) * 4 + 4),
      ]
      for (let c = 0; c < 4; c++)
        expect(Math.abs(got[c]! - want[c]!)).toBeLessThanOrEqual(1)
    }
})

test('gradientPixels spreads a gradient past its ends as the GPU does: clamp keeps the end colour, repeat starts again, mirror goes back', () => {
  const colorStops = [
    { offset: 0, color: 0x000000 },
    { offset: 1, color: 0xffffff },
  ]
  const at = (wrapMode: 'clamp' | 'repeat' | 'mirror') =>
    gradientPixels(
      linearGradient({
        start: [0, 0],
        end: [4, 0],
        colorStops,
        textureSpace: 'global',
        wrapMode,
      }),
      8,
      1,
      (x, y) => [x, y],
    )
  const red = (pixels: Uint8ClampedArray, x: number) => pixels[x * 4]!
  // pixel 5's middle is at t = 5.5 / 4 = 1.375
  expect(red(at('clamp'), 5)).toBe(255)
  expect(
    Math.abs(red(at('repeat'), 5) - red(at('clamp'), 1)),
  ).toBeLessThanOrEqual(1) // 0.375
  expect(
    Math.abs(red(at('mirror'), 5) - red(at('clamp'), 2)),
  ).toBeLessThanOrEqual(1) // 0.625
})

test('gradientPixels leaves a radial gradient transparent where no circle of its cone passes, as Canvas 2D and the GPU', () => {
  const gradient = radialGradient({
    center: [0, 0],
    innerRadius: 1,
    outerCenter: [10, 0],
    outerRadius: 2,
    colorStops: [
      { offset: 0, color: 0xff0000 },
      { offset: 1, color: 0x0000ff },
    ],
    textureSpace: 'global',
  })
  const pixels = gradientPixels(gradient, 20, 20, (x, y) => [x - 10, y - 10])
  const alpha = (x: number, y: number) => pixels[(y * 20 + x) * 4 + 3]!
  expect(alpha(10, 10)).toBe(255) // inside the start circle
  expect(alpha(0, 0)).toBe(0) // behind the start circle, outside the cone
})
