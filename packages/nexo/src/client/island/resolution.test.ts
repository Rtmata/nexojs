import { expect, test } from 'bun:test'
import type { QuadBackend } from './backend'
import { draw } from './draw'
import { renderer } from './renderer'
import { group, sprite } from './nodes'
import { add } from '../line/tree'
import { WITHOUT_GPU_FILTERS } from './test-backend.fixture'

/** A backend that keeps the corners it was given, instead of drawing. */
function recording() {
  const corners: number[][] = []
  const backend: QuadBackend<null> = {
    batch: () => ({ draw: {} }),
    addQuad: (_b, _t, quad) => void corners.push([...quad.corners]),
    addTriangles: () => {},
    flush: () => {},
    texture: () => ({ width: 1, height: 1 }),
    upload: () => {},
    SDF_FRAGMENT: '',
    ...WITHOUT_GPU_FILTERS,
  }
  return { backend, corners }
}

const life = { signal: new AbortController().signal }

test('resolution draws the scene, written in CSS pixels, in real ones', () => {
  const { backend, corners } = recording()
  const view = renderer(null, { ...life, backend, resolution: 2 })
  const stage = group()
  add(stage, sprite({ width: 10, height: 10 }, { x: 5, y: 5 }), life)
  draw(view, stage)
  expect(corners[0]).toEqual([10, 10, 30, 10, 30, 30, 10, 30])
})

test('a resolution that is not a number above 0 is refused', () => {
  const { backend } = recording()
  expect(() => renderer(null, { ...life, backend, resolution: 0 })).toThrow(
    "island: resolution is 0; it's a number above 0, such as devicePixelRatio",
  )
})

test('resolution is a plain field read on every draw: changed mid-life, the next draw is at the new density', () => {
  const { backend, corners } = recording()
  const view = renderer(null, { ...life, backend })
  const stage = group()
  add(stage, sprite({ width: 10, height: 10 }, { x: 5, y: 5 }), life)
  draw(view, stage)
  view.resolution = 3
  draw(view, stage)
  expect(corners).toEqual([
    [5, 5, 15, 5, 15, 15, 5, 15],
    [15, 15, 45, 15, 45, 45, 15, 45],
  ])
})

test('a resolution changed to something that is not a number above 0 is refused at the next draw', () => {
  const { backend } = recording()
  const view = renderer(null, { ...life, backend })
  view.resolution = Number.NaN
  expect(() => draw(view, group())).toThrow(
    "island: resolution is NaN; it's a number above 0, such as devicePixelRatio",
  )
})

test("a draw into a target counts the target's pixels as scene pixels, as Pixi's render texture does, unless its resolution says otherwise", () => {
  const { backend, corners } = recording()
  const view = renderer(null, { ...life, backend, resolution: 2 }) // a screen at devicePixelRatio 2
  const target = backend.framebuffer(null, { width: 300, height: 300 }, life)
  const stage = group()
  add(stage, sprite({ width: 10, height: 10 }, { x: 5, y: 5 }), life)
  draw(view, stage, { target })
  draw(view, stage, { target, resolution: 3 })
  draw(view, stage)
  expect(corners).toEqual([
    [5, 5, 15, 5, 15, 15, 5, 15],
    [15, 15, 45, 15, 45, 45, 15, 45],
    [10, 10, 30, 10, 30, 30, 10, 30], // the surface keeps the renderer's
  ])
})

test('a draw resolution that is not a number above 0 is refused', () => {
  const { backend } = recording()
  const view = renderer(null, { ...life, backend })
  expect(() => draw(view, group(), { resolution: -1 })).toThrow(
    "island: resolution is -1; it's a number above 0, such as devicePixelRatio",
  )
})
