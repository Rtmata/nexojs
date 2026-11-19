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

/** A renderer whose backend keeps every smooth recording asked for, every replay, and the triangles added to batches. */
function counting() {
  const restores = { count: 0 }
  const recorded: { shapes: readonly SmoothShape[]; signal?: AbortSignal }[] =
    []
  const replays: { recording: unknown; matrix: number[]; tint: number[] }[] = []
  const triangles: number[][] = []
  const backend = {
    ...WITHOUT_GPU_FILTERS,
    contextRestoresOf: () => restores.count,
    batch: () => ({}),
    addQuad: () => {},
    addTriangles: (_b: unknown, _t: unknown, t: { positions: number[] }) =>
      void triangles.push(t.positions),
    flush: () => {},
    texture: () => ({ width: 1, height: 1 }),
    upload: () => {},
    SDF_FRAGMENT: '',
    recordSmooth: (
      _gpu: unknown,
      shapes: readonly SmoothShape[],
      options: { signal?: AbortSignal },
    ) => {
      const made = { shapes, signal: options.signal }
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
  return { view, recorded, replays, triangles, restores }
}

test('smoothGraphics is a node of its own, drawn with the calls graphics are', () => {
  const g = smoothGraphics({ x: 5, curveTolerance: 0.1 })
  expect(g.kind).toBe('smoothGraphics')
  expect([g.x, g.curveTolerance, g.version]).toEqual([5, 0.1, 0])
  expect('batchMode' in g).toBe(false) // always kept on the GPU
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

test('its shapes are recorded once and replayed under its matrix and tint; a change records them again', () => {
  const { view, recorded, replays } = counting()
  const g = smoothGraphics({ x: 10, alpha: 0.5 })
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
  const g = smoothGraphics()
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
  const g = smoothGraphics({ scaleX: 4, scaleY: 4 })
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
  const g = smoothGraphics()
  rect(g, 0, 0, 10, 10)
  fill(g, 0xff0000)
  draw(view, g)
  expect(resourcesOf(view).recordings).toBe(1)
  release(view, g)
  expect(resourcesOf(view).recordings).toBe(0)
  expect(recorded[0]!.signal!.aborted).toBe(true)
})

test('prepare records it ahead: its first draw only replays', () => {
  const { view, recorded, replays } = counting()
  const g = smoothGraphics()
  rect(g, 0, 0, 10, 10)
  fill(g, 0xff0000)
  prepare(view, g)
  expect([recorded.length, replays.length]).toEqual([1, 0])
  draw(view, g)
  expect([recorded.length, replays.length]).toEqual([1, 1])
})

test('inside a render group it is drawn live, under the group', () => {
  const { view, recorded, replays } = counting()
  const outer = group({ x: 100, renderGroup: true })
  const g = smoothGraphics({ x: 5 })
  rect(g, 0, 0, 10, 10)
  fill(g, 0xff0000)
  add(outer, g, life)
  draw(view, outer)
  expect(recorded.length).toBe(1)
  expect(replays.map((r) => r.matrix[4])).toEqual([105])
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
