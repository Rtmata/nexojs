import { expect, test } from 'bun:test'
import { filter } from '../glass/filter'
import type { ParticleDraw } from './backend'
import type { Frame } from '../line/nodes'
import { draw } from './draw'
import { group, sprite } from './nodes'
import {
  addParticle,
  particles,
  removeParticle,
  removeParticles,
  updateParticles,
} from './particles'
import { particleCorners } from './particles-draw'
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

test('a tint in any opaque form is kept as 0xRRGGBB; one with an alpha of its own throws', () => {
  const sparks = particles(texture, { capacity: 2 })
  addParticle(sparks, { tint: [1, 0.5, 0, 1] })
  addParticle(sparks, { tint: [0, 0, 1] })
  expect([...sparks.columns.tint]).toEqual([0xff8000, 0x0000ff])
  expect(() =>
    addParticle(particles(texture, { capacity: 1 }), { tint: [1, 0, 0, 0.25] }),
  ).toThrow('its alpha in `alpha` (alpha: 0.25)')
  expect(() =>
    addParticle(particles(texture, { capacity: 1 }), { tint: -1 }),
  ).toThrow('island: tint: -1 is not a colour')
})

test('full particles throw instead of growing', () => {
  const sparks = particles(texture, { capacity: 1 })
  addParticle(sparks)
  expect(() => addParticle(sparks)).toThrow(
    'island: these particles are full (capacity 1)',
  )
})

test('removeParticle moves the later ones down: the order (which is on top) is kept', () => {
  const sparks = particles(texture, { capacity: 3 })
  for (const x of [10, 20, 30]) addParticle(sparks, { x, tint: x })
  removeParticle(sparks, 0)
  expect(sparks.count).toBe(2)
  expect([...sparks.columns.x.subarray(0, 2)]).toEqual([20, 30])
  expect([...sparks.columns.tint.subarray(0, 2)]).toEqual([20, 30])
  expect(() => removeParticle(sparks, 2)).toThrow(
    'island: there is no particle 2; there are 2 (0 to 1)',
  )
})

test('removeParticles takes out every particle it is told is dead in one pass, the order of the rest kept', () => {
  const sparks = particles(texture, { capacity: 5 })
  for (const x of [10, 20, 30, 40, 50]) addParticle(sparks, { x, tint: x })
  const asked: number[] = []
  removeParticles(sparks, (particle) => {
    asked.push(particle)
    return sparks.columns.x[particle]! % 20 === 0 // 20 and 40
  })
  expect(asked).toEqual([0, 1, 2, 3, 4]) // each once, by where it was
  expect(sparks.count).toBe(3)
  expect([...sparks.columns.x.subarray(0, 3)]).toEqual([10, 30, 50])
  expect([...sparks.columns.tint.subarray(0, 3)]).toEqual([10, 30, 50])
  expect(sparks.staticVersion).toBe(6) // five added, then one for the removal
  removeParticles(sparks, () => false)
  expect(sparks.staticVersion).toBe(6) // nothing removed, nothing to copy again
})

test("dynamicProperties are Pixi's: only position unless told", () => {
  expect(particles(texture, { capacity: 1 }).dynamicProperties).toEqual({
    position: true,
    rotation: false,
    vertex: false,
    uvs: false,
    color: false,
  })
  const spun = particles(texture, {
    capacity: 1,
    dynamicProperties: { rotation: true },
  })
  expect(spun.dynamicProperties).toMatchObject({
    position: true,
    rotation: true,
  })
})

test('addParticle, removeParticle and updateParticles move staticVersion', () => {
  const sparks = particles(texture, { capacity: 2 })
  expect(sparks.staticVersion).toBe(0)
  addParticle(sparks)
  removeParticle(sparks, 0)
  updateParticles(sparks)
  expect(sparks.staticVersion).toBe(3)
})

/** Draws `stage` with a backend that records each particle draw, each flush and each quad, in order. */
function recorded(stage: ReturnType<typeof group>) {
  const calls: { kind: string; draw?: ParticleDraw }[] = []
  const backend = {
    ...WITHOUT_GPU_FILTERS,
    batch: () => ({}),
    addQuad: () => void calls.push({ kind: 'quad' }),
    addTriangles: () => {},
    flush: () => void calls.push({ kind: 'flush' }),
    particleBuffers: () => ({}),
    drawParticles: (_b: unknown, _t: unknown, draw: ParticleDraw) =>
      void calls.push({ kind: 'particles', draw }),
  } as any
  const view = renderer(null, { signal: life.signal, backend })
  return { calls, draw: () => draw(view, stage) }
}

test("particles are drawn in one call: their columns, the container's alpha as the tint, its matrix", () => {
  const sparks = particles(texture, { capacity: 2, x: 100, alpha: 0.5 })
  addParticle(sparks, { x: 5 })
  const stage = group()
  add(stage, sparks, life)
  const { calls, draw } = recorded(stage)
  draw()
  const [call] = calls
  expect(call!.kind).toBe('particles')
  expect(call!.draw).toMatchObject({
    count: 1,
    columns: sparks.columns,
    frames: [[0, 0, 10, 20]],
    tint: [0.5, 0.5, 0.5, 0.5],
    matrix: [1, 0, 0, 1, 100, 0],
  })
})

test('the static columns are copied on the first draw and after updateParticles; the dynamic ones on every draw', () => {
  const sparks = particles(texture, { capacity: 2 })
  addParticle(sparks)
  const stage = group()
  add(stage, sparks, life)
  const { calls, draw } = recorded(stage)
  const uploads = () => calls.splice(0).map((c) => c.draw?.upload)
  const ALL = ['x', 'y', 'rotation', 'scaleX', 'scaleY']
  draw()
  expect(uploads()[0]).toEqual(
    expect.arrayContaining([...ALL, 'tint', 'frame']),
  )
  draw()
  expect(uploads()).toEqual([['x', 'y']])
  updateParticles(sparks)
  draw()
  expect(uploads()[0]!.length).toBe(10)
  addParticle(sparks)
  draw()
  expect(uploads()[0]!.length).toBe(10)
  sparks.dynamicProperties.color = true
  draw()
  expect(uploads()).toEqual([['x', 'y', 'tint', 'alpha']])
})

test('what is batched before the particles is drawn before them', () => {
  const stage = group()
  add(stage, sprite(texture), life)
  const sparks = particles(texture, { capacity: 1 })
  addParticle(sparks)
  add(stage, sparks, life)
  const { calls, draw } = recorded(stage)
  draw()
  expect(calls.map((c) => c.kind)).toEqual(['quad', 'flush', 'particles'])
})

test("a particle's quad is its frame around its anchor, scaled, turned, then through the container", () => {
  const sheet = { width: 20, height: 10 }
  const sparks = particles(sheet, {
    capacity: 1,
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
  // 20 wide, 10 tall around (5, 5), turned a quarter (y down: clockwise), moved 100 right
  const corners = particleCorners(sparks, 0, [1, 0, 0, 1, 100, 0])
  expect(round(corners)).toEqual([110, -5, 110, 15, 100, 15, 100, -5])
})

test('a filter measures the particles it must cover; invisible ones cover nothing', () => {
  const sparks = particles(texture, { capacity: 2, x: 50 })
  sparks.filters = [filter({ fragment: 'void main() {}' })]
  addParticle(sparks, { x: 5, y: 5 })
  addParticle(sparks, { x: 50, alpha: 0 })
  const stage = group()
  add(stage, sparks, life)
  const lent: { width: number; height: number }[] = []
  const backend = {
    ...WITHOUT_GPU_FILTERS,
    borrow: (_p: unknown, size: (typeof lent)[0]) => (
      lent.push(size),
      { texture: { ...size } }
    ),
    batch: () => ({}),
    addQuad: () => {},
    addTriangles: () => {},
    flush: () => {},
  } as any
  draw(renderer(null, { signal: life.signal, backend }), stage)
  expect(lent[0]).toEqual({ width: 10, height: 20 })
})

test('a frame past the list is an error that names the particle', () => {
  const sparks = particles(texture, { capacity: 1 })
  addParticle(sparks, { frame: 3 })
  const stage = group()
  add(stage, sparks, life)
  expect(recorded(stage).draw).toThrow(
    'island: particle 0 shows frame 3, but there are 1 frames',
  )
})

test("a trimmed or turned frame is refused, by the draw and by a particle's quad, rather than drawn out of place", () => {
  const trimmed: Frame = [0, 0, 4, 4, 3, 3, 10, 10]
  const turned: Frame = [0, 0, 20, 10, 0, 0, 10, 20, 2]
  for (const frame of [trimmed, turned]) {
    const frames = [[0, 0, 10, 20] as const, frame]
    const sparks = particles(texture, { capacity: 1, frames })
    addParticle(sparks, { frame: 1 })
    const stage = group()
    add(stage, sparks, life)
    const message =
      "island: particles' frame 1 is trimmed or turned; particles draw whole, upright frames: pack their atlas without trimming or rotation"
    expect(recorded(stage).draw).toThrow(message)
    expect(() => particleCorners(sparks, 0, [1, 0, 0, 1, 0, 0])).toThrow(
      message,
    )
  }
})

test("a particle of a half-size texture (resolution 0.5) is its full-size twin's quad", () => {
  const full = particles({ width: 10, height: 20 }, { capacity: 1 })
  const half = particles(
    { width: 5, height: 10, resolution: 0.5 },
    { capacity: 1 },
  )
  for (const sparks of [full, half])
    addParticle(sparks, { x: 3, scaleX: 2, rotation: Math.PI / 2 })
  const world = [1, 0, 0, 1, 100, 0] as const
  expect(round(particleCorners(half, 0, [...world]))).toEqual(
    round(particleCorners(full, 0, [...world])),
  )
})
