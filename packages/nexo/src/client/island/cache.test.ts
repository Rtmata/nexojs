/** cacheAsTexture without a GPU: the framebuffer a cached node gets, what is drawn into it, and when. */
import { expect, test } from 'bun:test'
import { filter } from '../glass/filter'
import { add } from '../line/tree'
import type { QuadBackend } from './backend'
import { draw } from './draw'
import { group, sprite, updateCacheTexture } from './nodes'
import { renderer } from './renderer'
import { WITHOUT_GPU_FILTERS } from './test-backend.fixture'

const box = { width: 10, height: 10 }

/** A renderer that keeps the framebuffers made, and each quad with its texture, target and tint. */
function recording(resolution = 1) {
  const life = new AbortController()
  const made: { texture: object; given: { signal: AbortSignal } }[] = []
  const quads: {
    texture: unknown
    target: unknown
    corners: number[]
    tint: number[]
  }[] = []
  const pending: Omit<(typeof quads)[number], 'target'>[] = []
  const backend = {
    ...WITHOUT_GPU_FILTERS,
    batch: () => ({}),
    addQuad: (
      _b: unknown,
      texture: unknown,
      quad: { corners: number[]; tint: number[] },
    ) => void pending.push({ texture, corners: quad.corners, tint: quad.tint }),
    addTriangles: () => {},
    flush: (_b: unknown, options: { target?: unknown }) =>
      void quads.push(
        ...pending.splice(0).map((q) => ({ ...q, target: options.target })),
      ),
    texture: () => box,
    upload: () => {},
    SDF_FRAGMENT: '',
    framebuffer: (
      _gpu: unknown,
      size: object,
      given: { signal: AbortSignal },
    ) => {
      const target = { texture: { ...size }, given }
      made.push(target)
      return target
    },
  } as unknown as QuadBackend<null>
  const view = renderer(null, { signal: life.signal, backend, resolution })
  return { view, made, quads, life }
}

/** Two sprites side by side in a group at (40, 0): 20 × 10 together. */
function hud(fields = {}) {
  const life = { signal: new AbortController().signal }
  const node = group({ x: 40, cacheAsTexture: {}, ...fields })
  add(node, sprite(box), life)
  add(node, sprite(box, { x: 10 }), life)
  return node
}

const rounded = (corners: number[]) =>
  corners.map((v) => Math.round(v * 1e6) / 1e6 + 0)

test('a cached group is drawn into its own framebuffer once, then shown as one quad of it where the group is', () => {
  const { view, made, quads } = recording(2)
  const node = hud()
  draw(view, node)
  expect(made.map((m) => m.texture)).toEqual([{ width: 40, height: 20 }]) // what it covers, at the resolution
  const [first, second, shown] = quads
  expect([first!.target, second!.target]).toEqual([made[0], made[0]])
  expect(rounded(second!.corners)).toEqual([20, 0, 40, 0, 40, 20, 20, 20]) // in the framebuffer, from its corner
  expect(shown!.texture).toBe(made[0]!.texture)
  expect(shown!.target).toBeUndefined() // the surface
  expect(rounded(shown!.corners)).toEqual([80, 0, 120, 0, 120, 20, 80, 20])
  quads.length = 0
  node.x = 0
  node.children[0]!.alpha = 0 // a change inside shows only after updateCacheTexture
  draw(view, node)
  expect(quads).toHaveLength(1)
  expect(rounded(quads[0]!.corners)).toEqual([0, 0, 40, 0, 40, 20, 0, 20])
})

test('updateCacheTexture draws it again on the next draw, into the same framebuffer while its size holds', () => {
  const { view, made, quads } = recording()
  const node = hud()
  draw(view, node)
  quads.length = 0
  node.children[0]!.alpha = 0
  updateCacheTexture(node)
  draw(view, node)
  expect(made).toHaveLength(1)
  expect(quads.map((q) => q.target)).toStrictEqual([made[0], undefined]) // the visible sprite, then the cache
})

test('a size, resolution or setting that changes gives it a new framebuffer, and frees the old one', () => {
  const { view, made } = recording()
  const node = hud()
  draw(view, node)
  add(node, sprite(box, { x: 20 }), { signal: new AbortController().signal })
  updateCacheTexture(node)
  draw(view, node)
  expect(made.map((m) => m.texture)).toEqual([
    { width: 20, height: 10 },
    { width: 30, height: 10 },
  ])
  expect(made[0]!.given.signal.aborted).toBe(true)
  view.resolution = 2
  draw(view, node)
  node.cacheAsTexture = { scaleMode: 'nearest' }
  draw(view, node)
  expect(made).toHaveLength(4)
  expect(made.slice(0, 3).map((m) => m.given.signal.aborted)).toEqual([
    true,
    true,
    true,
  ])
})

test("the renderer's curveTolerance changed draws it again: its curves are cut as a draw would cut them", () => {
  const { view, quads } = recording()
  const node = hud()
  draw(view, node)
  quads.length = 0
  view.curveTolerance = 0.03
  draw(view, node)
  expect(quads).toHaveLength(3) // its two sprites into the texture, then the cache
})

test('cacheAsTexture back to null frees it on the next draw, and the node is drawn as it is', () => {
  const { view, made, quads } = recording()
  const node = hud()
  draw(view, node)
  node.cacheAsTexture = null
  quads.length = 0
  draw(view, node)
  expect(made[0]!.given.signal.aborted).toBe(true)
  expect(quads.map((q) => q.target)).toStrictEqual([undefined, undefined])
})

test('a cached node no longer drawn is freed on the next draw of anything, once it turns its cache off', () => {
  const { view, made } = recording()
  const node = hud()
  draw(view, node)
  node.cacheAsTexture = null
  draw(view, group())
  expect(made[0]!.given.signal.aborted).toBe(true)
})

test('the renderer’s signal frees it', () => {
  const { view, made, life } = recording()
  draw(view, hud())
  life.abort()
  expect(made[0]!.given.signal.aborted).toBe(true)
})

test('its alpha tints the quad, not what is in the texture', () => {
  const { view, quads } = recording()
  draw(view, hud({ alpha: 0.5 }))
  expect(quads.map((q) => q.tint[3])).toEqual([1, 1, 0.5])
})

test('its filters take the cached quad, not what is in it', () => {
  const { view, quads, made } = recording()
  draw(view, hud({ filters: [filter({ fragment: 'void main() {}' })] }))
  const intoFilter = quads.filter((q) => q.texture === made[0]!.texture)
  expect(intoFilter).toHaveLength(1)
  expect(intoFilter[0]!.target).not.toBe(made[0])
})

test('a node that comes to cover nothing loses its texture and draws nothing', () => {
  const { view, made, quads } = recording()
  const node = hud()
  draw(view, node)
  node.children.length = 0
  updateCacheTexture(node)
  quads.length = 0
  draw(view, node)
  expect([made[0]!.given.signal.aborted, quads]).toEqual([true, []])
})

test('a resolution that is not a number above 0 is refused with what to give', () => {
  const { view } = recording()
  expect(() => draw(view, hud({ cacheAsTexture: { resolution: 0 } }))).toThrow(
    "island: resolution is 0; it's a number above 0",
  )
})

test('updateCacheTexture on a node with nothing cached is refused with what to do', () => {
  expect(() => updateCacheTexture(group())).toThrow(
    'island: updateCacheTexture: this node has no cacheAsTexture, so nothing is cached; set node.cacheAsTexture = {} first',
  )
})
