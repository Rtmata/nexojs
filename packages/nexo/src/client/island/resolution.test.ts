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
    batch: () => ({}),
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
