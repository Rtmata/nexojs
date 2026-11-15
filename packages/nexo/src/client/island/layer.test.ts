/** Layers without a GPU: which nodes a draw hands the backend, where, and in what order. */
import { expect, test } from 'bun:test'
import { filter } from '../glass/filter'
import { add } from '../line/tree'
import type { QuadBackend } from './backend'
import { draw } from './draw'
import { group, sprite } from './nodes'
import { renderer } from './renderer'
import { WITHOUT_GPU_FILTERS } from './test-backend.fixture'

const life = { signal: new AbortController().signal }

/** A renderer that keeps each quad's texture (the sprite's name), first corner and alpha, and what was lent or stenciled. */
function recording() {
  const drawn: { name: string; at: number[]; alpha: number }[] = []
  const lent: object[] = []
  const stencils: unknown[] = []
  const backend = {
    ...WITHOUT_GPU_FILTERS,
    batch: () => ({}),
    addQuad: (
      _b: unknown,
      texture: { name: string },
      quad: { corners: number[]; tint: number[] },
    ) =>
      void drawn.push({
        name: texture.name,
        at: quad.corners.slice(0, 2),
        alpha: quad.tint[3]!,
      }),
    addTriangles: () => {},
    flush: (_b: unknown, options: { stencil?: unknown }) =>
      void stencils.push(options.stencil),
    texture: () => ({ width: 1, height: 1 }),
    upload: () => {},
    SDF_FRAGMENT: '',
    borrow: (_p: unknown, size: object) => (
      lent.push(size),
      { texture: { ...size } }
    ),
  } as unknown as QuadBackend<null>
  const view = renderer(null, { ...life, backend })
  return { view, drawn, lent, stencils }
}

/** A sprite whose texture is its name, so the record says which one was drawn. */
const named = (name: string, fields = {}) =>
  sprite({ width: 10, height: 10, name } as never, fields)

/** Two heroes, each with a bar over it in the `bars` layer. */
function heroes() {
  const stage = group()
  const left = group({ x: 10, alpha: 0.5 })
  const right = group({ x: 50 })
  add(left, named('left'), life)
  add(left, named('leftBar', { y: 20, layer: 'bars' }), life)
  add(right, named('right'), life)
  add(right, named('rightBar', { y: 20, layer: 'bars' }), life)
  add(stage, left, life)
  add(stage, right, life)
  return { stage, left, right }
}

test('a draw skips the nodes in a layer inside it, with everything in them', () => {
  const { view, drawn } = recording()
  const { stage, right } = heroes()
  const tag = group({ layer: 'names' })
  add(tag, named('inside'), life)
  add(right, tag, life)
  draw(view, stage)
  expect(drawn.map((d) => d.name)).toEqual(['left', 'right'])
  drawn.length = 0
  draw(view, tag) // the node asked for is drawn, layer or not
  expect(drawn.map((d) => d.name)).toEqual(['inside'])
})

test('a draw with a layer draws only its nodes, each where its parents put it and as see-through as they make it', () => {
  const { view, drawn } = recording()
  draw(view, heroes().stage, { layer: 'bars' })
  expect(drawn).toEqual([
    { name: 'leftBar', at: [10, 20], alpha: 0.5 },
    { name: 'rightBar', at: [50, 20], alpha: 1 },
  ])
})

test('in a layer, zIndex orders its nodes across the whole tree; equal ones keep the tree’s order', () => {
  const { view, drawn } = recording()
  const { stage, left, right } = heroes()
  left.children[1]!.zIndex = 2
  add(right, named('rightName', { layer: 'bars', zIndex: 2 }), life)
  draw(view, stage, { layer: 'bars' })
  expect(drawn.map((d) => d.name)).toEqual(['rightBar', 'leftBar', 'rightName'])
})

test('the masks and filters of its parents leave a layer’s nodes alone; their own still apply', () => {
  const { view, drawn, lent, stencils } = recording()
  const { stage, left } = heroes()
  left.mask = { node: named('shape') }
  left.filters = [filter({ fragment: 'void main() {}' })]
  draw(view, stage, { layer: 'bars' })
  expect([lent, stencils.filter(Boolean)]).toEqual([[], []])
  expect(drawn.map((d) => d.name)).toEqual(['leftBar', 'rightBar'])
  left.children[1]!.filters = [filter({ fragment: 'void main() {}' })]
  draw(view, stage, { layer: 'bars' })
  expect(lent.length).toBeGreaterThan(0)
})

test('a hidden parent hides the layer’s nodes in it', () => {
  const { view, drawn } = recording()
  const { stage, left } = heroes()
  left.visible = false
  draw(view, stage, { layer: 'bars' })
  expect(drawn.map((d) => d.name)).toEqual(['rightBar'])
})

test('a node of the layer inside another is drawn once, in its own turn; one of another layer is not drawn', () => {
  const { view, drawn } = recording()
  const stage = group()
  const outer = group({ layer: 'bars', zIndex: 1 })
  add(outer, named('outerOwn'), life)
  add(outer, named('nested', { layer: 'bars' }), life)
  add(outer, named('other', { layer: 'names' }), life)
  add(stage, outer, life)
  draw(view, stage, { layer: 'bars' })
  expect(drawn.map((d) => d.name)).toEqual(['nested', 'outerOwn'])
})
