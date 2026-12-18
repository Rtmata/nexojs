/** cacheAsTexture without a GPU: the framebuffer a cached node gets, what is drawn into it, and when. */
import { expect, test } from 'bun:test'
import { filter } from '../glass/filter'
import { add } from '../line/tree'
import type { QuadBackend } from './backend'
import { draw } from './draw'
import { circle, fill, graphics } from './graphics'
import { group, sprite, tiling, updateCacheTexture } from './nodes'
import { renderer } from './renderer'
import { WITHOUT_GPU_FILTERS } from './test-backend.fixture'

const box = { width: 10, height: 10 }

/** A renderer that keeps the framebuffers made, each quad with its texture, target and tint, and every triangle corner. */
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
  const triangles: number[] = []
  const backend = {
    ...WITHOUT_GPU_FILTERS,
    batch: () => ({}),
    addQuad: (
      _b: unknown,
      texture: unknown,
      quad: { corners: number[]; tint: number[] },
    ) => void pending.push({ texture, corners: quad.corners, tint: quad.tint }),
    addTriangles: (_b: unknown, _t: unknown, t: { positions: number[] }) =>
      void triangles.push(...t.positions),
    flush: (batch: { draw: { target?: unknown } }) =>
      void quads.push(
        ...pending.splice(0).map((q) => ({ ...q, target: batch.draw.target })),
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
  return { view, made, quads, life, triangles }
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

test("a curved node's texture is the box of its triangles as drawn into it: the renderer's curveTolerance, at the cache's resolution", () => {
  const { view, made, triangles } = recording(2)
  view.curveTolerance = 3
  const node = group({ cacheAsTexture: {} })
  const disc = graphics({ rotation: 0.3 }) // turned: its corners don't sit on the box's sides
  circle(disc, 0, 0, 40)
  fill(disc, [1, 0, 0, 1])
  add(node, disc, { signal: new AbortController().signal })
  draw(view, node)
  const xs = triangles.filter((_, i) => i % 2 === 0)
  const ys = triangles.filter((_, i) => i % 2 === 1)
  expect(Math.min(...xs)).toBeCloseTo(0, 9) // the drawn edge on the texture's, not inside it
  expect(Math.min(...ys)).toBeCloseTo(0, 9)
  expect(made[0]!.texture).toEqual({
    width: Math.ceil(Math.max(...xs) - 1e-9),
    height: Math.ceil(Math.max(...ys) - 1e-9),
  })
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

test("a filtered node inside takes its filters' room in the texture: what its filter spreads past it isn't cut off", () => {
  const { view, made } = recording()
  const node = group({ cacheAsTexture: {} })
  const glow = filter({ fragment: 'void main() {}', padding: 4 })
  add(node, sprite(box, { filters: [glow] }), {
    signal: new AbortController().signal,
  })
  draw(view, node)
  expect(made[0]!.texture).toEqual({ width: 18, height: 18 }) // 10 and 4 each side
})

test('a cache whose content throws is drawn again by the next draw, and what is drawn after it goes where it was going', () => {
  const { view, made, quads } = recording()
  const node = hud()
  const texture = { width: 10, height: 10, wrapS: 'clamp', wrapT: 'clamp' }
  add(node, tiling(texture, { x: 20 }), {
    signal: new AbortController().signal,
  })
  expect(() => draw(view, node)).toThrow('island: tiling')
  quads.length = 0
  draw(view, sprite(box))
  expect(quads.map((q) => q.target)).toEqual([undefined]) // the surface, not the cache's texture
  Object.assign(texture, { wrapS: 'repeat', wrapT: 'repeat' })
  quads.length = 0
  draw(view, node)
  expect(quads.filter((q) => q.target === made[0])).toHaveLength(3) // its two sprites and the tiling, drawn into it again
})

test('a cache whose content threw is drawn again when what it is drawn for comes back to what it was before', () => {
  const { view, made, quads } = recording()
  const node = hud()
  const texture = { width: 10, height: 10, wrapS: 'repeat', wrapT: 'repeat' }
  add(node, tiling(texture, { x: 20 }), {
    signal: new AbortController().signal,
  })
  draw(view, node)
  const tolerance = view.curveTolerance
  view.curveTolerance = tolerance / 2 // drawn again for it, into the same framebuffer: the content throws there
  Object.assign(texture, { wrapS: 'clamp', wrapT: 'clamp' })
  expect(() => draw(view, node)).toThrow('island: tiling')
  Object.assign(texture, { wrapS: 'repeat', wrapT: 'repeat' })
  view.curveTolerance = tolerance
  quads.length = 0
  draw(view, node)
  expect(made).toHaveLength(1)
  expect(quads.filter((q) => q.target === made[0])).toHaveLength(3) // its two sprites and the tiling, drawn into it again
})
