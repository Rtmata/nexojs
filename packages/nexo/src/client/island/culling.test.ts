/** Culling without a GPU: what a draw skips, counted by the quads it hands the backend. */
import { expect, test } from 'bun:test'
import { add } from '../line/tree'
import type { QuadBackend } from './backend'
import { draw } from './draw'
import { group, sprite } from './nodes'
import { renderer } from './renderer'
import { WITHOUT_GPU_FILTERS } from './test-backend.fixture'

const life = { signal: new AbortController().signal }
const box = { width: 10, height: 10 }

/** A renderer on a 100 × 100 surface (a target: its own size) that keeps each quad's first corner. */
function recording(resolution = 1) {
  const drawn: number[][] = []
  const backend = {
    ...WITHOUT_GPU_FILTERS,
    batch: () => ({}),
    addQuad: (_b: unknown, _t: unknown, quad: { corners: number[] }) =>
      void drawn.push(quad.corners.slice(0, 2)),
    addTriangles: () => {},
    flush: () => {},
    texture: () => box,
    upload: () => {},
    SDF_FRAGMENT: '',
    targetSize: (_gpu: unknown, target?: { texture: typeof box }) =>
      target ? target.texture : { width: 100, height: 100 },
  } as unknown as QuadBackend<null>
  const view = renderer(null, { ...life, backend, resolution })
  return { view, drawn }
}

/** Sprites at each x on the stage, cullable as asked. */
function row(xs: number[], fields = { cullable: true }) {
  const stage = group()
  for (const x of xs) add(stage, sprite(box, { x, ...fields }), life)
  return stage
}

test('a cullable node wholly off the target is skipped; one touching it, or across its edge, is drawn', () => {
  const { view, drawn } = recording()
  draw(view, row([-10, -5, 50, 95, 100, 300]))
  expect(drawn).toEqual([
    [-5, 0],
    [50, 0],
    [95, 0],
  ]) // -10 ends at the left edge and 100 starts at the right one: nothing of them shows
})

test('a node is drawn wherever it is unless it says cullable', () => {
  const { view, drawn } = recording()
  draw(view, row([300], { cullable: false }))
  expect(drawn).toHaveLength(1)
})

test('a cullable group off the target is skipped with everything in it', () => {
  const { view, drawn } = recording()
  const far = row([0, 20], { cullable: false })
  Object.assign(far, { x: 500, cullable: true })
  draw(view, far)
  expect(drawn).toEqual([])
})

test('cullArea is tested instead of what the node covers, in its own space', () => {
  const { view, drawn } = recording()
  const city = row([0, 20], { cullable: false })
  Object.assign(city, { cullable: true, cullArea: [200, 0, 50, 50] }) // its children are on the target, its area isn't
  draw(view, city)
  expect(drawn).toEqual([])
  city.cullArea = [0, 0, 50, 50]
  city.x = 300 // the area goes with the node: off the target now
  draw(view, city)
  expect(drawn).toEqual([])
  city.x = -30 // half of the area is in sight, so all of it is drawn
  draw(view, city)
  expect(drawn).toEqual([
    [-30, 0],
    [-10, 0],
  ])
})

test('cullableChildren false draws everything in it untested, however deep', () => {
  const { view, drawn } = recording()
  const stage = group({ cullableChildren: false })
  const inner = row([300])
  add(stage, inner, life)
  add(stage, sprite(box, { x: 400, cullable: true }), life)
  draw(view, stage)
  expect(drawn).toEqual([
    [300, 0],
    [400, 0],
  ])
  stage.cullableChildren = true
  drawn.length = 0
  draw(view, stage)
  expect(drawn).toEqual([])
})

test('the target is in real pixels: at resolution 2 the scene’s right edge is at 50', () => {
  const { view, drawn } = recording(2)
  draw(view, row([45, 50]))
  expect(drawn).toEqual([[90, 0]])
})

test('drawn into a framebuffer, its size is what is tested', () => {
  const { view, drawn } = recording()
  draw(view, row([5, 30]), { target: { texture: { width: 20, height: 20 } } })
  expect(drawn).toEqual([[5, 0]])
})

test('a draw that skips writes nothing on the nodes', () => {
  const { view } = recording()
  const stage = row([300])
  const before = JSON.stringify(stage)
  draw(view, stage)
  expect(JSON.stringify(stage)).toBe(before)
})
