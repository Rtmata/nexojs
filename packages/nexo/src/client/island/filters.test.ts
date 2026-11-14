import { expect, test } from 'bun:test'
import { filter } from '../glass/filter'
import { add } from '../line/tree'
import type { QuadBackend, Quad } from './backend'
import { draw } from './draw'
import { group, sprite } from './nodes'
import { renderer } from './renderer'
import { WITHOUT_GPU_FILTERS } from './test-backend.fixture'

/** A backend that keeps the size of every target lent and every quad drawn. */
function recording(resolution = 1) {
  const lent: { width: number; height: number }[] = []
  const quads: Quad[] = []
  const backend: QuadBackend<null> = {
    ...WITHOUT_GPU_FILTERS,
    batch: () => ({}),
    addQuad: (_b, _t, quad) => void quads.push(quad),
    addTriangles: () => {},
    flush: () => {},
    texture: () => ({ width: 1, height: 1 }),
    upload: () => {},
    SDF_FRAGMENT: '',
    borrow: (_p, size) => (lent.push(size), { texture: { ...size } }),
  }
  const view = renderer(null, { ...life, backend, resolution })
  return { view, lent, quads }
}

const life = { signal: new AbortController().signal }
const box = { width: 10, height: 10 }
const shader = { fragment: 'void main() {}' }

test('a filtered sprite is drawn into a target its size plus padding, then back where it was', () => {
  const { view, lent, quads } = recording()
  draw(
    view,
    sprite(box, { x: 20, y: 30, filters: [filter({ ...shader, padding: 4 })] }),
  )
  expect(lent).toEqual([
    { width: 18, height: 18 },
    { width: 18, height: 18 },
  ]) // the node, then what the filters draw
  expect(quads.at(-1)!.corners).toEqual([16, 26, 34, 26, 34, 44, 16, 44])
})

test('the scene in CSS pixels: targets and padding in real ones', () => {
  const { view, lent } = recording(2)
  draw(view, sprite(box, { filters: [filter({ ...shader, padding: 1 })] }))
  expect(lent[0]).toEqual({ width: 22, height: 22 })
})

test('a disabled filter draws the node as it is: nothing lent', () => {
  const { view, lent, quads } = recording()
  draw(view, sprite(box, { filters: [filter({ ...shader, enabled: false })] }))
  expect([lent.length, quads.length]).toEqual([0, 1])
})

test('filterArea, in the node’s space, is the rectangle filtered', () => {
  const { view, lent, quads } = recording()
  const node = sprite(box, {
    x: 50,
    filters: [filter(shader)],
    filterArea: [2, 2, 4, 3],
  })
  draw(view, node)
  expect(lent[0]).toEqual({ width: 4, height: 3 })
  expect(quads.at(-1)!.corners).toEqual([52, 2, 56, 2, 56, 5, 52, 5])
})

test('off the target, nothing is filtered or drawn; clipToViewport off lends it all', () => {
  const { view, lent } = recording()
  draw(view, sprite(box, { x: 500, filters: [filter(shader)] }))
  expect(lent).toEqual([])
  draw(
    view,
    sprite(box, {
      x: 95,
      filters: [filter({ ...shader, clipToViewport: false })],
    }),
  )
  expect(lent[0]).toEqual({ width: 10, height: 10 })
})

test('a group measures all it holds; a filtered child inside adds its padding', () => {
  const { view, lent } = recording()
  const stage = group({ filters: [filter(shader)] })
  add(stage, sprite(box, { x: 10, y: 10 }), life)
  add(
    stage,
    sprite(box, { x: 30, y: 10, filters: [filter({ ...shader, padding: 2 })] }),
    life,
  )
  draw(view, stage)
  expect(lent[0]).toEqual({ width: 34, height: 14 }) // 8 to 42 across, 8 to 22 down
})

test("a filter's resolution below the renderer's makes it work smaller, drawn back over the whole area", () => {
  const { view, lent, quads } = recording(2)
  draw(view, sprite(box, { filters: [filter({ ...shader, resolution: 1 })] }))
  expect(lent[0]).toEqual({ width: 10, height: 10 }) // 20 × 20 real pixels, at half
  expect(quads.at(-1)!.corners).toEqual([0, 0, 20, 0, 20, 20, 0, 20])
})

test("make is called on every draw: a filter's fields change what it draws", () => {
  const { view, lent } = recording()
  const wave = filter({ ...shader, padding: 1 })
  const node = sprite(box, { x: 20, y: 20, filters: [wave] })
  draw(view, node)
  wave.padding = 5
  draw(view, node)
  expect([lent[0]!.width, lent[2]!.width]).toEqual([12, 20])
})

test("a sprite's turn on the screen is its parents' and its own, sizes out", () => {
  const plans: any[] = []
  const { view } = recording()
  const backend = (view as any).backend
  backend.applyFilters = (_g: unknown, given: any[]) =>
    void plans.push(...given)
  const map = sprite(box, { rotation: Math.PI / 4, scaleX: 3 })
  const pass = { fragment: 'F', spriteRotations: { uRotation: map } }
  const turned = group({
    x: 50,
    y: 50,
    rotation: Math.PI / 4,
    filters: [filter({ passes: [pass] })],
  })
  add(turned, sprite(box), life) // something to draw, or nothing is filtered
  draw(view, turned)
  const turn = plans[0].passes[0].uniforms.uRotation as number[]
  ;[0, 1, -1, 0].forEach((v, i) => expect(turn[i]!).toBeCloseTo(v, 12))
})
