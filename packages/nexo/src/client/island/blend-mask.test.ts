import { expect, test } from 'bun:test'
import type { Flush, QuadBackend } from './backend'
import { draw } from './draw'
import { group, sprite } from './nodes'
import { renderer } from './renderer'
import { add } from '../line/tree'
import { WITHOUT_GPU_FILTERS } from './test-backend.fixture'
import { filter } from '../glass/filter'

/** A backend that keeps, per flush, how many quads it held and how it was asked to draw (the batch's `draw`). */
function recording() {
  const flushes: { quads: number; options: Flush }[] = []
  let quads = 0
  const backend: QuadBackend<null, { draw: Flush }> = {
    batch: () => ({ draw: {} }),
    addQuad: () => void quads++,
    addTriangles: () => {},
    flush: (batch) => {
      flushes.push({ quads, options: batch.draw })
      quads = 0
    },
    texture: () => ({ width: 1, height: 1 }),
    upload: () => {},
    SDF_FRAGMENT: '',
    ...WITHOUT_GPU_FILTERS,
  }
  return { view: renderer(null, { ...life, backend }), flushes }
}

const life = { signal: new AbortController().signal }
const box = { width: 10, height: 10 }
const steps = (flushes: { options: Flush }[]) =>
  flushes.map((f) => f.options.stencil ?? null)

test('a group passes its blend down; a change of blend draws the batch first', () => {
  const { view, flushes } = recording()
  const stage = group()
  const glow = group({ blendMode: 'add' })
  add(stage, sprite(box), life)
  add(stage, glow, life)
  add(glow, sprite(box), life)
  add(glow, sprite(box, { blendMode: 'normal' }), life)
  draw(view, stage)
  expect(flushes.map((f) => [f.quads, f.options.blend])).toEqual([
    [1, 'normal'],
    [1, 'add'],
    [1, 'normal'],
  ])
})

test('a mask: its shape raises the level, the content tests it, the shape lowers it', () => {
  const { view, flushes } = recording()
  const stage = group()
  const card = sprite(box, { mask: { node: sprite(box) } })
  add(stage, card, life)
  draw(view, stage)
  expect(steps(flushes)).toEqual([
    { mode: 'increment', level: 0 },
    { mode: 'test', level: 1 },
    { mode: 'decrement', level: 1 },
  ])
})

test('nested masks go a level deeper, and come back in order', () => {
  const { view, flushes } = recording()
  const outer = group({ mask: { node: sprite(box) } })
  add(outer, sprite(box, { mask: { node: sprite(box) } }), life)
  draw(view, outer)
  expect(steps(flushes)).toEqual([
    { mode: 'increment', level: 0 },
    { mode: 'increment', level: 1 },
    { mode: 'test', level: 2 },
    { mode: 'decrement', level: 2 },
    { mode: 'decrement', level: 1 },
  ])
})

test('an inverse mask draws where its shape did not raise the level', () => {
  const { view, flushes } = recording()
  draw(view, sprite(box, { mask: { node: sprite(box), inverse: true } }))
  expect(steps(flushes)).toEqual([
    { mode: 'increment', level: 0 },
    { mode: 'test', level: 0 },
    { mode: 'decrement', level: 1 },
  ])
})

test('a mask inside an inverse mask is refused, saying how to order them', () => {
  const { view } = recording()
  const outer = group({ mask: { node: sprite(box), inverse: true } })
  add(outer, sprite(box, { mask: { node: sprite(box) } }), life)
  expect(() => draw(view, outer)).toThrow(
    'island: a mask inside an inverse mask',
  )
})

test('a mask is written with normal blend, whatever the masked node mixes with', () => {
  const { view, flushes } = recording()
  draw(view, sprite(box, { blendMode: 'add', mask: { node: sprite(box) } }))
  expect(flushes.map((f) => f.options.blend)).toEqual([
    'normal',
    'add',
    'normal',
  ])
})

test('a draw that throws inside a mask leaves none open: the next draw draws without the stencil, and masks again', () => {
  const { view, flushes } = recording()
  const broken = {
    ...filter({ fragment: 'void main() {}' }),
    make: () => {
      throw new Error('broken')
    },
  }
  for (const inverse of [false, true]) {
    const masked = group({ mask: { node: sprite(box), inverse } })
    add(masked, sprite(box, { filters: [broken] }), life)
    expect(() => draw(view, masked)).toThrow('broken')
    flushes.length = 0
    draw(view, sprite(box))
    expect(steps(flushes)).toEqual([null])
    draw(view, sprite(box, { mask: { node: sprite(box) } })) // after an inverse mask too: no mask is inside one
  }
})

test('a draw that throws inside a mask lowers the level again: its shape takes back from the stencil what it wrote', () => {
  const { view, flushes } = recording()
  const broken = {
    ...filter({ fragment: 'void main() {}' }),
    make: () => {
      throw new Error('broken')
    },
  }
  const masked = group({ mask: { node: sprite(box) } })
  add(masked, sprite(box, { filters: [broken] }), life)
  expect(() => draw(view, masked)).toThrow('broken')
  expect(steps(flushes)).toEqual([
    { mode: 'increment', level: 0 },
    { mode: 'decrement', level: 1 },
  ])
})

test('a draw whose last batch throws as it draws still starts the next where it goes: no run is left open', () => {
  let failing = true
  const targets: unknown[] = []
  const backend: QuadBackend<null, { draw: Flush }> = {
    batch: () => ({ draw: {} }),
    addQuad: () => {},
    addTriangles: () => {},
    flush: (batch) => {
      if (failing) throw new Error('lost')
      targets.push(batch.draw.target)
    },
    texture: () => ({ width: 1, height: 1 }),
    upload: () => {},
    SDF_FRAGMENT: '',
    ...WITHOUT_GPU_FILTERS,
  }
  const view = renderer(null, { ...life, backend })
  const elsewhere = { texture: { width: 10, height: 10 } }
  expect(() => draw(view, sprite(box), { target: elsewhere })).toThrow('lost')
  failing = false
  draw(view, sprite(box))
  expect(targets).toEqual([undefined]) // the surface, not the target before
})
