/** A shaderMesh node without a GPU: its draw call and what it is given, where it is in the order, its bounds, hits and mask. */
import { expect, test } from 'bun:test'
import { hitPath } from '../line/hit'
import { add } from '../line/tree'
import type { QuadBackend, ShaderMeshDraw } from './backend'
import { boundsOf } from './bounds'
import { draw } from './draw'
import { hitTest } from './hit-test'
import { group, sprite } from './nodes'
import { renderer } from './renderer'
import { shaderMesh } from './shader-mesh'
import { WITHOUT_GPU_FILTERS } from './test-backend.fixture'

const life = { signal: new AbortController().signal }
const box = { width: 10, height: 10 }
const program = { shader: 'mine' }

/** A renderer whose backend logs each quad added, each flush and each draw call of a shaderMesh node, in order. */
function logging() {
  const log: string[] = []
  const draws: ShaderMeshDraw[] = []
  const triangles: (readonly number[])[] = []
  const backend: QuadBackend<null> = {
    ...WITHOUT_GPU_FILTERS,
    batch: () => ({ draw: {} }),
    addQuad: () => void log.push('quad'),
    addTriangles: (_b, _t, t) => void triangles.push(t.positions),
    flush: () => void log.push('flush'),
    texture: () => ({ width: 1, height: 1 }),
    upload: () => {},
    SDF_FRAGMENT: '',
    render: (_gpu, d) => (log.push('render'), void draws.push(d)),
    projectionOf: () => [9, 0, 0, 0, 9, 0, 0, 0, 1],
  }
  return { view: renderer(null, { ...life, backend }), log, draws, triangles }
}

const square = (fields = {}) =>
  shaderMesh(program, {
    attributes: { aPosition: { buffer: 'corners', size: 2 } },
    vertices: 6,
    positions: [0, 0, 10, 0, 10, 10, 0, 0, 10, 10, 0, 10],
    ...fields,
  })

test('a shaderMesh node draws after what is batched before it, with its own program and inputs, and the scene offers its matrices and tint', () => {
  const { view, log, draws } = logging()
  const stage = group()
  add(stage, sprite(box), life)
  add(stage, square({ x: 5, y: 7, uniforms: { amount: 2 } }), life)
  add(stage, sprite(box), life)
  draw(view, stage)
  expect(log).toEqual(['quad', 'flush', 'render', 'quad', 'flush'])
  const [d] = draws
  expect(d!.program).toBe(program)
  expect(d!.uniforms).toEqual({ amount: 2 })
  expect(d!.vertices).toBe(6)
  expect(d!.optionalUniforms).toEqual({
    uProjectionMatrix: [9, 0, 0, 0, 9, 0, 0, 0, 1],
    uWorldTransformMatrix: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    uTransformMatrix: [1, 0, 0, 0, 1, 0, 5, 7, 1],
    uColor: [1, 1, 1, 1],
  })
})

test('its instances are handed to the draw call, one by default, with the attributes read per instance', () => {
  const { view, draws } = logging()
  const stage = group()
  add(stage, square(), life)
  const offsets = { buffer: 'offsets', size: 2, instance: true } as const
  const copies = square({
    attributes: { aPosition: { buffer: 'corners', size: 2 }, aOffset: offsets },
    instances: 1000,
  })
  add(stage, copies, life)
  draw(view, stage)
  expect(draws.map((d) => d.instances)).toEqual([1, 1000])
  expect(draws[1]!.attributes.aOffset).toEqual(offsets)
})

test('its bounds and hit test are the triangles it says it covers, placed', () => {
  const stage = group()
  const node = square({ x: 20, y: 30, eventMode: 'static' })
  stage.children.push(node)
  const b = boundsOf(node, { root: stage })
  expect([b.x, b.y, b.width, b.height]).toEqual([20, 30, 10, 10])
  const top = (x: number, y: number): unknown =>
    hitPath(stage, x, y, hitTest).path.at(-1)
  expect([top(25, 35), top(35, 35)]).toEqual([node, undefined])
})

test('as a mask its covered triangles are written, not its program', () => {
  const { view, draws, triangles } = logging()
  const masked = sprite(box, { mask: { node: square({ x: 2 }) } })
  draw(view, masked)
  expect(draws).toHaveLength(0)
  expect(triangles[0]).toEqual([2, 0, 12, 0, 12, 10, 2, 0, 12, 10, 2, 10])
})
