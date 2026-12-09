/** Smooth graphics without a GPU: the node, Pixi's joint geometry, what is recorded and replayed, measured and hit. */
import { expect, test } from 'bun:test'
import { add } from '../line/tree'
import type { QuadBackend, SmoothShape } from './backend'
import { boundsOf } from './bounds'
import { draw } from './draw'
import {
  circle,
  fill,
  graphics,
  lineTo,
  moveTo,
  erase,
  poly,
  rect,
  smoothGraphics,
  stroke,
} from './graphics'
import { hitTest } from './hit-test'
import { hitPath } from '../line/hit'
import { group, type Node } from './nodes'
import { prepare } from './prepare'
import { release, renderer, resourcesOf } from './renderer'
import { WITHOUT_GPU_FILTERS } from './test-backend.fixture'
import { smoothPartsOf } from './vector/smooth'

const life = { signal: new AbortController().signal }

/** A renderer whose backend keeps every smooth recording asked for, every replay, the triangles added to batches, the smooth shapes added (and where to), and the draws of the smooth batch. */
function counting() {
  const restores = { count: 0 }
  const recorded: {
    shapes: readonly SmoothShape[]
    signal?: AbortSignal
    dashes?: boolean
  }[] = []
  const replays: { recording: unknown; matrix: number[]; tint: number[] }[] = []
  const triangles: number[][] = []
  const smoothBatch = { smooth: 'batch' }
  const dashedBatch = { smooth: 'dashed batch' }
  const added: { target: unknown; matrix: number[]; tint: number[] }[] = []
  const smoothRecordings: { smooth: 'recording'; dashes?: boolean }[] = []
  const flushes: unknown[] = []
  const backend = {
    ...WITHOUT_GPU_FILTERS,
    contextRestoresOf: () => restores.count,
    batch: () => ({}),
    addQuad: () => {},
    addTriangles: (_b: unknown, _t: unknown, t: { positions: number[] }) =>
      void triangles.push(t.positions),
    flush: (batch: unknown) => void flushes.push(batch),
    recording: () => ({ plain: 'recording' }),
    smoothBatch: (_gpu: unknown, options: { dashes?: boolean }) =>
      options.dashes ? dashedBatch : smoothBatch,
    smoothRecording: (_gpu: unknown, options: { dashes?: boolean }) => {
      const made = { smooth: 'recording' as const, dashes: options.dashes }
      smoothRecordings.push(made)
      return made
    },
    addSmooth: (
      target: unknown,
      _shapes: unknown,
      place: { matrix: number[]; tint: number[] },
    ) => void added.push({ target, ...place }),
    texture: () => ({ width: 1, height: 1 }),
    upload: () => {},
    SDF_FRAGMENT: '',
    recordSmooth: (
      _gpu: unknown,
      shapes: readonly SmoothShape[],
      options: { signal?: AbortSignal; dashes?: boolean },
    ) => {
      const made = { shapes, signal: options.signal, dashes: options.dashes }
      recorded.push(made)
      return made
    },
    replay: (
      _gpu: unknown,
      recording: unknown,
      options: { matrix: number[]; tint: number[] },
    ) => void replays.push({ recording, ...options }),
  } as unknown as QuadBackend<null>
  const view = renderer(null, { ...life, backend })
  const smoothDraws = () => flushes.filter((b) => b === smoothBatch).length
  return {
    ...{ view, recorded, replays, triangles, restores },
    ...{ added, smoothBatch, dashedBatch, smoothRecordings, smoothDraws },
  }
}

/** A small smooth shape: a rounded square, filled and outlined. */
function badge(fields: Parameters<typeof smoothGraphics>[0] = {}) {
  const g = smoothGraphics(fields)
  rect(g, 0, 0, 10, 10)
  fill(g, 0xff0000)
  return g
}

test('smoothGraphics is a node of its own, drawn with the calls graphics are', () => {
  const g = smoothGraphics({ x: 5, curveTolerance: 0.1 })
  expect(g.kind).toBe('smoothGraphics')
  expect([g.x, g.curveTolerance, g.version]).toEqual([5, 0.1, 0])
  expect(g.batchMode).toBe('auto') // as graphics'
  rect(g, 0, 0, 10, 10)
  fill(g, 0xff0000)
  expect(g.drawn.map((d) => d.kind)).toEqual(['fill'])
  expect(g.version).toBeGreaterThan(0)
})

test("a convex fill is Pixi's fan: one triangle per edge, its outer corners pushed out along their bisectors", () => {
  const g = smoothGraphics()
  rect(g, 0, 0, 10, 10)
  fill(g, 0xff0000)
  const [part] = smoothPartsOf(g, 1, 0.25)
  expect(part!.indices.length).toBe(12) // 4 edges, a triangle each
  expect(part!.vertices.length).toBe(12 * 9)
  const centres = new Set<string>()
  for (let v = 0; v < part!.vertices.length; v += 9)
    centres.add(`${part!.vertices[v]},${part!.vertices[v + 1]}`) // each triangle's "previous" point: the middle
  expect([...centres]).toEqual(['5,5'])
})

test('a concave fill is its triangles pulled in a pixel, and two fringe triangles over each edge', () => {
  const g = smoothGraphics()
  poly(g, [0, 0, 10, 0, 5, 5, 10, 10, 0, 10]) // a notch in one side: 5 corners
  fill(g, 0xff0000)
  const [part] = smoothPartsOf(g, 1, 0.25)
  const triangles = part!.indices.length / 3
  expect(triangles).toBe(3 + 2 * 5) // n - 2 inside, 2 per edge
})

test('a star drawn in one stroke is smoothed round the star it fills: its ten corners, not the five it was drawn with', () => {
  const g = smoothGraphics()
  poly(g, [0, -100, 59, 81, -95, -31, 95, -31, -59, 81]) // each line to the tip after next
  fill(g, 0xff0000)
  const [part] = smoothPartsOf(g, 1, 0.25)
  const triangles = part!.indices.length / 3
  // inside, n - 2 but one: cutting off the top tip leaves a straight corner, a triangle of no area; 2 per edge
  expect(triangles).toBe(7 + 2 * 10)
})

test("an open line's joints are Pixi's: a miter at the corner after a butt cap, a cap at the end", () => {
  const g = smoothGraphics()
  moveTo(g, 0, 0)
  lineTo(g, 10, 0)
  lineTo(g, 10, 10)
  stroke(g, { width: 2, fill: 0xffffff })
  const [part] = smoothPartsOf(g, 1, 0.25)
  // Pixi's packer: 9 vertices for the first segment (a miter with the start cap folded in), 4 for the last (its end cap)
  expect(part!.vertices.length / 9).toBe(13)
  expect(part!.indices.length).toBe(6 + 3 * 3 + 6)
  expect(part!.width).toBe(2)
})

test('a negative width covers the same band, as graphics', () => {
  const g = smoothGraphics()
  moveTo(g, 0, 0)
  lineTo(g, 10, 0)
  stroke(g, { width: -3, fill: 0xffffff })
  expect(smoothPartsOf(g, 1, 0.25)[0]!.width).toBe(3)
})

test('kept (no-batch), its shapes are recorded once and replayed under its matrix and tint; a change records them again', () => {
  const { view, recorded, replays } = counting()
  const g = smoothGraphics({ x: 10, alpha: 0.5, batchMode: 'no-batch' })
  rect(g, 0, 0, 10, 10)
  fill(g, 0xff0000)
  draw(view, g)
  g.x = 20
  draw(view, g)
  expect(recorded.length).toBe(1)
  expect(recorded[0]!.shapes[0]!.tint).toEqual([1, 0, 0, 1]) // its own colour; the node's alpha is the replay's
  expect(replays.map((r) => [r.matrix[4], r.tint[3]])).toEqual([
    [10, 0.5],
    [20, 0.5],
  ])
  rect(g, 20, 0, 5, 5)
  fill(g, 0x0000ff)
  draw(view, g)
  expect(recorded.length).toBe(2)
})

test('a lost context that came back records it again', () => {
  const { view, recorded, restores } = counting()
  const g = smoothGraphics({ batchMode: 'no-batch' })
  circle(g, 0, 0, 5)
  fill(g, 0xff0000)
  draw(view, g)
  restores.count++
  draw(view, g)
  expect(recorded.length).toBe(2)
  expect(recorded[0]!.signal!.aborted).toBe(true) // the old one freed
})

test("a pixel line's width is in screen pixels: recorded for the draw's resolution, again for another", () => {
  const { view, recorded } = counting()
  const g = smoothGraphics({ scaleX: 4, scaleY: 4, batchMode: 'no-batch' })
  rect(g, 0, 0, 10, 10)
  stroke(g, { width: 2, fill: 0xffffff, pixelLine: true })
  draw(view, g)
  draw(view, g, { resolution: 3 })
  draw(view, g, { resolution: 3 })
  expect(
    recorded.map((r) => [r.shapes[0]!.width, r.shapes[0]!.pixelLine]),
  ).toEqual([
    [2, true],
    [6, true],
  ])
})

test('resourcesOf counts its recordings; release frees them', () => {
  const { view, recorded } = counting()
  const g = smoothGraphics({ batchMode: 'no-batch' })
  rect(g, 0, 0, 10, 10)
  fill(g, 0xff0000)
  draw(view, g)
  expect(resourcesOf(view).recordings).toBe(1)
  release(view, g)
  expect(resourcesOf(view).recordings).toBe(0)
  expect(recorded[0]!.signal!.aborted).toBe(true)
})

test('prepare records a kept one ahead: its first draw only replays', () => {
  const { view, recorded, replays } = counting()
  const g = smoothGraphics({ batchMode: 'no-batch' })
  rect(g, 0, 0, 10, 10)
  fill(g, 0xff0000)
  prepare(view, g)
  expect([recorded.length, replays.length]).toEqual([1, 0])
  draw(view, g)
  expect([recorded.length, replays.length]).toEqual([1, 1])
})

test('prepare makes the smooth batch a batched one is moved into', () => {
  let made = 0
  const { view } = counting()
  const backend = (
    view as unknown as {
      backend: { smoothBatch: (gpu: unknown, options: unknown) => unknown }
    }
  ).backend
  const own = backend.smoothBatch
  backend.smoothBatch = (gpu, options) => (made++, own(gpu, options))
  prepare(view, badge())
  expect(made).toBe(1)
})

test('many small ones are moved into one smooth batch: one draw for all, nothing recorded', () => {
  const { view, recorded, replays, added, smoothBatch, smoothDraws } =
    counting()
  const stage = group()
  for (let i = 0; i < 1000; i++) add(stage, badge({ x: i, alpha: 0.5 }), life)
  draw(view, stage)
  expect([recorded.length, replays.length]).toEqual([0, 0])
  expect(added.length).toBe(1000)
  expect(added.every((a) => a.target === smoothBatch)).toBe(true)
  expect([added[3]!.matrix[4], added[3]!.tint[3]]).toEqual([3, 0.5]) // each where it is, its tint over its shapes
  expect(smoothDraws()).toBe(1)
})

test('auto keeps a large one on the GPU, batches a small one; batch and no-batch say which', () => {
  const { view, recorded, added } = counting()
  const big = smoothGraphics()
  for (let i = 0; i < 40; i++) rect(big, i * 12, 0, 10, 10)
  fill(big, 0xff0000)
  draw(view, big)
  expect([recorded.length, added.length]).toEqual([1, 0])
  draw(view, badge())
  expect([recorded.length, added.length]).toEqual([1, 1])
  big.batchMode = 'batch'
  draw(view, big)
  expect([recorded.length, added.length]).toEqual([1, 2])
  draw(view, badge({ batchMode: 'no-batch' }))
  expect([recorded.length, added.length]).toEqual([2, 2])
})

test("inside a render group its shapes are recorded in the group's space, a run of their own; moving the group records nothing", () => {
  const { view, recorded, replays, added, smoothRecordings } = counting()
  const outer = group({ x: 100, renderGroup: true })
  const plain = graphics()
  rect(plain, 0, 0, 5, 5)
  fill(plain, 0x00ff00)
  add(outer, plain, life)
  add(outer, badge({ x: 5 }), life)
  add(outer, badge({ x: 20 }), life)
  add(outer, graphics(), life)
  draw(view, outer)
  expect(recorded.length).toBe(0) // not one recording per node
  expect(smoothRecordings.length).toBe(1) // both badges in one run
  expect(
    added.map((a) => [a.target === smoothRecordings[0], a.matrix[4]]),
  ).toEqual([
    [true, 5],
    [true, 20],
  ]) // in the group's space
  expect(replays.map((r) => r.matrix[4])).toEqual([100, 100]) // the plain run, then the smooth one, under the group
  outer.x = 200
  draw(view, outer)
  expect([smoothRecordings.length, added.length]).toEqual([1, 2])
})

test('as a mask it writes its shape as plain triangles, not a recording', () => {
  const { view, recorded, triangles } = counting()
  const shape = smoothGraphics()
  rect(shape, 0, 0, 10, 10)
  fill(shape, 0xffffff)
  const masked = graphics({ mask: { node: shape } })
  rect(masked, 0, 0, 20, 20)
  fill(masked, 0xff0000)
  draw(view, masked)
  expect(recorded.length).toBe(0)
  expect(triangles.length).toBeGreaterThan(1) // the mask's shape (written, then taken away) and the masked fill
})

test('bounds and hit test take its shapes; a pixel line is its width wide whatever the scale', () => {
  const g = smoothGraphics({ scaleX: 4, scaleY: 4 })
  rect(g, 0, 0, 10, 10)
  stroke(g, { width: 2, fill: 0xffffff, pixelLine: true })
  const box = boundsOf(g, { root: g })
  expect([box.x, box.y, box.width, box.height]).toEqual([-1, -1, 42, 42]) // 40 across, a pixel out each side
  const filled = smoothGraphics()
  rect(filled, 0, 0, 10, 10)
  fill(filled, 0xff0000)
  filled.eventMode = 'static'
  const stage = group()
  add(stage, filled, life)
  const hit = (x: number, y: number) =>
    hitPath<Node>(stage, x, y, hitTest).path.at(-1) === filled
  expect([hit(5, 5), hit(15, 5)]).toEqual([true, false])
})

test("a stroke's vertices say how far along its line their segment starts, from 0 at each run, as Pixi's", () => {
  const g = smoothGraphics()
  moveTo(g, 0, 0)
  lineTo(g, 10, 0)
  lineTo(g, 10, 6)
  stroke(g, { width: 2, fill: 0xffffff, dash: { dash: 4, gap: 2 } })
  moveTo(g, 0, 20)
  lineTo(g, 5, 20)
  stroke(g, { width: 2, fill: 0xffffff, dash: { dash: 4, gap: 2 } })
  const [first, second] = smoothPartsOf(g, 1, 0.25)
  expect(first!.travel.length).toBe(first!.vertices.length / 9)
  expect(new Set(first!.travel)).toEqual(new Set([0, 10])) // the first segment starts at 0, the second 10 along
  expect(new Set(second!.travel)).toEqual(new Set([0])) // another run starts again
  expect(first!.dash).toEqual({ dash: 4, gap: 2 })
})

test('a fill and an undashed stroke have no dash', () => {
  const g = smoothGraphics()
  rect(g, 0, 0, 10, 10)
  fill(g, 0xff0000)
  stroke(g, { width: 2, fill: 0xffffff })
  expect(smoothPartsOf(g, 1, 0.25).map((part) => part.dash)).toEqual([
    null,
    null,
  ])
})

test("dashes are smooth graphics' alone; a dash or gap that isn't a number of 0 or more throws", () => {
  const g = graphics()
  moveTo(g, 0, 0)
  lineTo(g, 10, 0)
  expect(() =>
    stroke(g, { width: 2, fill: 0xffffff, dash: { dash: 4, gap: 2 } }),
  ).toThrow('dash')
  const s = smoothGraphics()
  for (const dash of [
    { dash: -1, gap: 2 },
    { dash: 4, gap: Number.NaN },
  ]) {
    moveTo(s, 0, 0)
    lineTo(s, 10, 0)
    expect(() => stroke(s, { width: 2, fill: 0xffffff, dash })).toThrow('dash')
  }
})

test("a pixel line's dashes are in screen pixels, as its width: recorded at the draw's resolution", () => {
  const { view, recorded } = counting()
  view.resolution = 2
  const g = smoothGraphics({ batchMode: 'no-batch' })
  moveTo(g, 0, 0)
  lineTo(g, 10, 0)
  stroke(g, {
    width: 1,
    fill: 0xffffff,
    pixelLine: true,
    dash: { dash: 4, gap: 2 },
  })
  draw(view, g)
  expect(recorded[0]!.shapes[0]!.dash).toEqual({ dash: 8, gap: 4 })
  expect(recorded[0]!.shapes[0]!.travel.length).toBeGreaterThan(0)
})

/** A filled square outlined with dashes, and a dashed line beside it. */
function dashed(fields: Parameters<typeof smoothGraphics>[0] = {}) {
  const g = smoothGraphics(fields)
  rect(g, 0, 0, 10, 10)
  fill(g, 0xff0000)
  stroke(g, { width: 2, fill: 0xffffff, dash: { dash: 4, gap: 2 } })
  moveTo(g, 0, 20)
  lineTo(g, 30, 20)
  stroke(g, { width: 2, fill: 0xffffff })
  return g
}

test("the node's dash changes nothing built: its version, parts and shapes stay as they were", () => {
  const g = dashed()
  const before = smoothPartsOf(g, 1, 0.25)
  const version = g.version
  g.dash = { dash: 8, gap: 3 }
  expect(g.dash).toEqual({ dash: 8, gap: 3 })
  expect(g.version).toBe(version)
  expect(smoothPartsOf(g, 1, 0.25)).toBe(before)
  g.dash = null
  expect(g.dash).toBeNull()
})

test('erased and drawn again with the same shapes and other dashes, its joints are not built again either', () => {
  const g = dashed()
  const before = smoothPartsOf(g, 1, 0.25)
  erase(g)
  rect(g, 0, 0, 10, 10)
  fill(g, 0xff0000)
  stroke(g, { width: 2, fill: 0xffffff, dash: { dash: 1, gap: 1 } })
  moveTo(g, 0, 20)
  lineTo(g, 30, 20)
  stroke(g, { width: 2, fill: 0xffffff })
  const after = smoothPartsOf(g, 1, 0.25)
  expect(after[1]!.dash).toEqual({ dash: 1, gap: 1 })
  expect(after[1]!.vertices).toBe(before[1]!.vertices)
})

test('given a dash, a kept node is replayed with the dashes, not recorded again; a batched one is moved into the batch with them; null gives each stroke its own again', () => {
  const kept = counting()
  const g = dashed({ batchMode: 'no-batch' })
  draw(kept.view, g)
  g.dash = { dash: 8, gap: 3 }
  draw(kept.view, g)
  g.dash = null
  draw(kept.view, g)
  expect(kept.recorded.length).toBe(1)
  const replayed = kept.replays as unknown as { dash?: unknown }[]
  expect(replayed.map((r) => r.dash)).toEqual([
    undefined,
    { dash: 8, gap: 3, resolution: 1 },
    undefined,
  ])
  const batched = counting()
  const b = dashed({ batchMode: 'batch' })
  draw(batched.view, b)
  b.dash = { dash: 8, gap: 3 }
  draw(batched.view, b, { resolution: 2 })
  const added = batched.added as unknown as { dash?: unknown }[]
  expect(added.map((a) => a.dash)).toEqual([
    undefined,
    { dash: 8, gap: 3, resolution: 2 },
  ])
})

test('a solid node goes into the smooth batch made without dashes; one with a dashed stroke, or given a dash on the node, into the one made with them', () => {
  const { view, added, smoothBatch, dashedBatch } = counting()
  const solid = smoothGraphics({ batchMode: 'batch' })
  rect(solid, 0, 0, 10, 10)
  stroke(solid, { width: 2, fill: 0xffffff })
  draw(view, solid)
  draw(view, dashed({ batchMode: 'batch' }))
  solid.dash = { dash: 4, gap: 2 }
  draw(view, solid)
  solid.dash = null
  draw(view, solid)
  expect(added.map((a) => a.target)).toEqual([
    smoothBatch,
    dashedBatch,
    dashedBatch,
    smoothBatch,
  ])
})

test('a kept solid node is recorded without dashes; a dash on the node records it once more with them and keeps both', () => {
  const { view, recorded, replays } = counting()
  const solid = smoothGraphics({ batchMode: 'no-batch' })
  rect(solid, 0, 0, 10, 10)
  stroke(solid, { width: 2, fill: 0xffffff })
  draw(view, solid)
  solid.dash = { dash: 4, gap: 2 }
  draw(view, solid)
  draw(view, solid)
  solid.dash = null
  draw(view, solid)
  expect(recorded.map((r) => r.dashes)).toEqual([false, true])
  expect(replays.map((r) => r.recording)).toEqual([
    recorded[0],
    recorded[1],
    recorded[1],
    recorded[0],
  ])
})

test('in a render group, smooth leaves with dashes are a run of their own between solid ones', () => {
  const { view, smoothRecordings } = counting()
  const outer = group({ renderGroup: true })
  const solid = () => {
    const g = smoothGraphics()
    rect(g, 0, 0, 10, 10)
    stroke(g, { width: 2, fill: 0xffffff })
    return g
  }
  add(outer, solid(), life)
  add(outer, solid(), life)
  add(outer, dashed(), life)
  add(outer, solid(), life)
  draw(view, outer)
  expect(smoothRecordings.map((r) => r.dashes)).toEqual([false, true, false])
})

test("a node's dash below 0 throws when drawn, saying so", () => {
  const { view } = counting()
  const g = dashed({ dash: { dash: -1, gap: 2 } })
  expect(() => draw(view, g)).toThrow("smooth graphics node's dash")
})
