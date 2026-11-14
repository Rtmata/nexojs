import { expect, test } from 'bun:test'
import { draw } from './draw'
import { group } from './nodes'
import { addParticle, particles, removeParticle } from './particles'
import { renderer } from './renderer'
import { WITHOUT_GPU_FILTERS } from './test-backend.fixture'
import { add } from '../line/tree'

const texture = { width: 10, height: 20 }
const life = { signal: new AbortController().signal }
const round = (list: readonly number[]) =>
  list.map((n) => Math.round(n * 1000) / 1000 + 0)

test('particles start empty, a column per field the length of capacity', () => {
  const sparks = particles(texture, { capacity: 3, x: 5 })
  expect(sparks).toMatchObject({ kind: 'particles', x: 5, count: 0 })
  expect(sparks.frames).toEqual([[0, 0, 10, 20]])
  expect(sparks.columns.x).toBeInstanceOf(Float32Array)
  expect(sparks.columns.tint).toBeInstanceOf(Uint32Array)
  expect(Object.values(sparks.columns).every((c) => c.length === 3)).toBe(true)
})

test('capacity is a whole number above 0, and there is at least one frame', () => {
  expect(() => particles(texture, { capacity: 0 })).toThrow(
    "island: particles' capacity is 0",
  )
  expect(() => particles(texture, { capacity: 1.5 })).toThrow(RangeError)
  expect(() => particles(texture, { capacity: 1, frames: [] })).toThrow(
    'island: particles need at least one frame',
  )
})

test("addParticle writes its fields at count, the rest Pixi's defaults", () => {
  const sparks = particles(texture, { capacity: 2 })
  addParticle(sparks, { x: 4, tint: 0xff0000, alpha: 0.5 })
  expect(sparks.count).toBe(1)
  const { x, y, scaleX, anchorX, tint, alpha, frame } = sparks.columns
  expect([x[0], y[0], scaleX[0], anchorX[0], frame[0]]).toEqual([4, 0, 1, 0, 0])
  expect([tint[0], alpha[0]]).toEqual([0xff0000, 0.5])
  addParticle(sparks)
  expect([sparks.count, sparks.columns.tint[1]]).toEqual([2, 0xffffff])
})

test('full particles throw instead of growing', () => {
  const sparks = particles(texture, { capacity: 1 })
  addParticle(sparks)
  expect(() => addParticle(sparks)).toThrow(
    'island: these particles are full (capacity 1)',
  )
})

test('removeParticle puts the last one in its place', () => {
  const sparks = particles(texture, { capacity: 3 })
  for (const x of [10, 20, 30]) addParticle(sparks, { x, tint: x })
  removeParticle(sparks, 0)
  expect(sparks.count).toBe(2)
  expect([...sparks.columns.x.subarray(0, 2)]).toEqual([30, 20])
  expect([...sparks.columns.tint.subarray(0, 2)]).toEqual([30, 20])
  expect(() => removeParticle(sparks, 2)).toThrow(
    'island: there is no particle 2; there are 2 (0 to 1)',
  )
})

/** Draws `stage` with a backend that only records each quad. */
function quadsOf(stage: ReturnType<typeof group>) {
  const quads: {
    corners: readonly number[]
    uv?: readonly number[]
    tint?: readonly number[]
  }[] = []
  const backend = {
    ...WITHOUT_GPU_FILTERS,
    batch: () => ({}),
    addQuad: (_b: unknown, _t: unknown, quad: (typeof quads)[0]) =>
      void quads.push(quad),
    addTriangles: () => {},
    flush: () => {},
  } as any
  draw(renderer(null, { signal: life.signal, backend }), stage)
  return quads
}

test('a particle is drawn as a quad of its frame around its anchor, scaled, turned, then moved with the container', () => {
  const sheet = { width: 20, height: 10 }
  const sparks = particles(sheet, {
    capacity: 1,
    x: 100,
    frames: [
      [0, 0, 10, 10],
      [10, 0, 10, 10],
    ],
  })
  addParticle(sparks, {
    x: 5,
    y: 5,
    anchorX: 0.5,
    anchorY: 0.5,
    scaleX: 2,
    rotation: Math.PI / 2,
    frame: 1,
  })
  const stage = group()
  add(stage, sparks, life)
  const [quad] = quadsOf(stage)
  // 20 wide, 10 tall around (5, 5), turned a quarter (y down: clockwise), moved 100 right
  expect(round(quad!.corners)).toEqual([110, -5, 110, 15, 100, 15, 100, -5])
  expect(quad!.uv).toEqual([0.5, 0, 1, 1])
})

test("a particle's tint and alpha, times the container's, come premultiplied; invisible ones are skipped", () => {
  const sparks = particles(texture, { capacity: 2, alpha: 0.5 })
  addParticle(sparks, { tint: 0xff8000, alpha: 0.5 })
  addParticle(sparks, { alpha: 0 })
  const stage = group()
  add(stage, sparks, life)
  const quads = quadsOf(stage)
  expect(quads.length).toBe(1)
  expect(round(quads[0]!.tint!)).toEqual([0.25, 0.125, 0, 0.25])
})

test('a frame past the list is an error that names the particle', () => {
  const sparks = particles(texture, { capacity: 1 })
  addParticle(sparks, { frame: 3 })
  const stage = group()
  add(stage, sparks, life)
  expect(() => quadsOf(stage)).toThrow(
    'island: particle 0 shows frame 3, but there are 1 frames',
  )
})
