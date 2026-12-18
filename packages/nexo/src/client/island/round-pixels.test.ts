/** A leaf's own roundPixels without a GPU: the corners its quads reach the backend with, and what is hit. */
import { expect, test } from 'bun:test'
import { hitPath } from '../line/hit'
import type { Quad, QuadBackend } from './backend'
import { draw } from './draw'
import { hitTest } from './hit-test'
import { group, sprite } from './nodes'
import { renderer } from './renderer'
import { WITHOUT_GPU_FILTERS } from './test-backend.fixture'

const life = { signal: new AbortController().signal }
const box = { width: 10, height: 10 }

/** A renderer whose backend keeps every quad drawn. */
function recording(roundPixels = false) {
  const quads: Quad[] = []
  const backend: QuadBackend<null> = {
    ...WITHOUT_GPU_FILTERS,
    batch: () => ({ draw: {} }),
    addQuad: (_b, _t, quad) => void quads.push(quad),
    addTriangles: () => {},
    flush: () => {},
    texture: () => ({ width: 1, height: 1 }),
    upload: () => {},
    SDF_FRAGMENT: '',
  }
  return { view: renderer(null, { ...life, backend, roundPixels }), quads }
}

const whole = (corners: readonly number[]) => corners.every(Number.isInteger)

test("a sprite's own roundPixels sends its corners on whole pixels; one without it keeps them where they fall", () => {
  const { view, quads } = recording()
  draw(view, sprite(box, { x: 10.4, y: 3.6, roundPixels: true }))
  draw(view, sprite(box, { x: 10.4, y: 3.6 }))
  expect(quads[0]!.corners).toEqual([10, 4, 20, 4, 20, 14, 10, 14])
  expect(whole(quads[1]!.corners)).toBe(false)
})

test("with the renderer's own roundPixels, a leaf's adds nothing: the whole batch is snapped as it is drawn", () => {
  const { view, quads } = recording(true)
  draw(view, sprite(box, { x: 10.4, y: 3.6, roundPixels: true }))
  expect(whole(quads[0]!.corners)).toBe(false)
})

test('a leaf with roundPixels is hit where it is drawn, on whole pixels', () => {
  const stage = group()
  const card = sprite(box, {
    x: 10.4,
    y: 0,
    roundPixels: true,
    eventMode: 'static',
  })
  stage.children.push(card)
  const top = (x: number) =>
    hitPath(stage, x, 5, hitTest).path.at(-1) as unknown
  expect([top(10), top(19.9), top(20)]).toEqual([card, card, undefined])
})
