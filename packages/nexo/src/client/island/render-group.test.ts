/** Render groups without a GPU: what is recorded, when again, what is replayed, freed and refused. */
import { expect, test } from 'bun:test'
import { add } from '../line/tree'
import type { QuadBackend } from './backend'
import { draw } from './draw'
import { group, sprite, tiling, updateRenderGroup } from './nodes'
import { circle, fill, graphics, lineTo, moveTo, stroke } from './graphics'
import { release, renderer, resourcesOf } from './renderer'
import { WITHOUT_GPU_FILTERS } from './test-backend.fixture'

const life = { signal: new AbortController().signal }
const box = { width: 10, height: 10 }

/** A renderer whose backend keeps the quads added into each recording, the quads drawn live, and every replay. */
function counting() {
  const restores = { count: 0 }
  const recordings: { quads: number[][] }[] = []
  const live: number[][] = []
  const liveTriangles: number[][] = []
  const replays: { recording: unknown; matrix: number[]; tint: number[] }[] = []
  const backend = {
    ...WITHOUT_GPU_FILTERS,
    contextRestoresOf: () => restores.count,
    batch: () => ({ quads: live }),
    addQuad: (
      into: { quads: number[][] },
      _t: unknown,
      q: { corners: number[] },
    ) => void into.quads.push(q.corners),
    addTriangles: (
      into: { quads: number[][] },
      _t: unknown,
      t: { positions: number[] },
    ) => void (into.quads === live && liveTriangles.push(t.positions)),
    flush: () => {},
    texture: () => box,
    upload: () => {},
    SDF_FRAGMENT: '',
    recording: () => {
      const made = { quads: [] }
      recordings.push(made)
      return made
    },
    replay: (
      _gpu: unknown,
      recording: unknown,
      options: { matrix: number[]; tint: number[] },
    ) => void replays.push({ recording, ...options }),
  } as unknown as QuadBackend<null>
  const view = renderer(null, { ...life, backend })
  return { view, recordings, live, liveTriangles, replays, restores }
}

/** A render group at (40, 0) of two sprites side by side. */
function pair(fields = {}) {
  const node = group({ x: 40, renderGroup: true, ...fields })
  add(node, sprite(box, { width: 10, height: 10 }), life)
  add(node, sprite(box, { x: 10, width: 10, height: 10 }), life)
  return node
}

test('a render group records its sprites once in its own space; moved, turned and faded it is only replayed', () => {
  const { view, recordings, live, replays } = counting()
  const node = pair()
  draw(view, node)
  node.x = 50
  node.rotation = 0.5
  node.alpha = 0.5
  draw(view, node)
  expect(recordings.length).toBe(1)
  expect(recordings[0]!.quads).toEqual([
    [0, 0, 10, 0, 10, 10, 0, 10],
    [10, 0, 20, 0, 20, 10, 10, 10],
  ]) // the group's own space, not where it is drawn
  expect(live).toEqual([])
  expect(replays.map((r) => [r.matrix[4], r.tint[3]])).toEqual([
    [40, 1],
    [50, 0.5],
  ])
})

test('a change inside is recorded again only after updateRenderGroup', () => {
  const { view, recordings } = counting()
  const node = pair()
  draw(view, node)
  node.children[0]!.x = 5
  draw(view, node)
  expect(recordings.length).toBe(1)
  updateRenderGroup(node)
  draw(view, node)
  expect(recordings.length).toBe(2)
  expect(recordings[1]!.quads[0]![0]).toBe(5)
})

test('updateRenderGroup on a node that is not a render group throws, saying how to make one', () => {
  const message =
    'island: updateRenderGroup: this node is not a render group, so nothing is recorded; set group.renderGroup = true first'
  expect(() => updateRenderGroup(group())).toThrow(message)
  expect(() => updateRenderGroup(sprite(box))).toThrow(message)
})

test('a cullable node inside a render group throws, and leaves nothing recorded; the group itself may be cullable, and is skipped off the target', () => {
  const { view, replays } = counting()
  const node = pair()
  node.children[1]!.cullable = true
  expect(() => draw(view, node)).toThrow(
    "island: a node inside a render group is cullable, and culling inside a render group isn't supported yet; make the group itself cullable instead",
  )
  expect(resourcesOf(view).recordings).toBe(0)
  const culled = pair({ cullable: true, x: 500 })
  draw(view, culled)
  expect(replays).toEqual([])
})

test('a child drawn live cuts the recording: the runs before and after are replayed around it, in order', () => {
  const { view, recordings, live, replays } = counting()
  const node = pair()
  const own = sprite(box, { x: 20, width: 10, height: 10, blendMode: 'add' })
  node.children.splice(1, 0, own) // between the two
  const after = group({ renderGroup: true }) // a render group of its own, also live
  add(after, sprite(box, { y: 20, width: 5, height: 5 }), life)
  add(node, after, life)
  draw(view, node)
  expect(recordings.map((r) => r.quads.length)).toEqual([1, 1, 1]) // before, after the added sprite, and the inner group's
  expect(live).toEqual([[60, 0, 70, 0, 70, 10, 60, 10]]) // where the group puts it
  expect(replays.map((r) => r.recording)).toEqual([
    recordings[0],
    recordings[1],
    recordings[2],
  ])
})

test('resourcesOf counts its recordings; release, turning renderGroup off, and a context that came back free them', () => {
  const { view, recordings, restores } = counting()
  const node = pair()
  node.children.splice(1, 0, sprite(box, { blendMode: 'add' }))
  draw(view, node)
  expect(resourcesOf(view).recordings).toBe(2)
  release(view, node)
  expect(resourcesOf(view).recordings).toBe(0)
  draw(view, node)
  expect([recordings.length, resourcesOf(view).recordings]).toEqual([4, 2])
  restores.count++
  draw(view, node)
  expect([recordings.length, resourcesOf(view).recordings]).toEqual([6, 2])
  node.renderGroup = false
  draw(view, node)
  expect(resourcesOf(view).recordings).toBe(0)
})

test('a render group draws graphics with a pixel line live, a pixel wide where the group puts it, and records the rest', () => {
  const { view, recordings, liveTriangles } = counting()
  const node = pair()
  const line = graphics({ y: 20 })
  moveTo(line, 0, 0)
  lineTo(line, 10, 0)
  stroke(line, { width: 4, fill: [1, 0, 0, 1], pixelLine: true })
  add(node, line, life)
  node.scaleX = node.scaleY = 3
  draw(view, node)
  expect(recordings.length).toBe(1)
  expect(recordings[0]!.quads.length).toBe(2) // the sprites
  const [drawn] = liveTriangles
  const ys = drawn!.filter((_, i) => i % 2 === 1)
  expect([Math.min(...ys), Math.max(...ys)]).toEqual([59.5, 60.5]) // the group's 3× doesn't widen it
})

test("a tiling of a frame is drawn live between the recorded children, by the backend's own tiling draw; one of a whole texture is recorded", () => {
  const { view, recordings } = counting()
  const tilings: number[][] = []
  view.backend.renderTiling = (_gpu, _texture, tiling) =>
    void tilings.push([...tiling.corners])
  const node = group({ x: 40, renderGroup: true })
  add(node, tiling(box, { width: 10, height: 10 }), life)
  add(
    node,
    tiling(box, { x: 10, width: 10, height: 10, frame: [0, 0, 5, 5] }),
    life,
  )
  draw(view, node)
  expect(recordings[0]!.quads).toEqual([[0, 0, 10, 0, 10, 10, 0, 10]]) // in the group's own space, replayed under its place
  expect(tilings).toEqual([[50, 0, 60, 0, 60, 10, 50, 10]])
})

test('a render group grown past the size its curves were cut for is recorded again; within the same doubling it is not', () => {
  const { view, recordings } = counting()
  const node = group({ renderGroup: true })
  const disc = graphics()
  circle(disc, 0, 0, 10)
  fill(disc, [1, 0, 0, 1])
  add(node, disc, life)
  draw(view, node)
  node.scaleX = node.scaleY = 0.6 // curves cut for up to 1 hold
  draw(view, node)
  expect(recordings).toHaveLength(1)
  node.scaleX = node.scaleY = 100
  draw(view, node)
  expect(recordings).toHaveLength(2)
})
