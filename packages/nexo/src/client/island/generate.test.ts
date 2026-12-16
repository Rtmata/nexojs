/** generateTexture without a GPU: the target it asks for, and where it draws the node. */
import { expect, test } from 'bun:test'
import type { readPixels } from '../cable/framebuffer'
import { add } from '../line/tree'
import type { QuadBackend } from './backend'
import { generateTexture } from './generate'
import { circle, fill, graphics } from './graphics'
import { group, sprite, tiling } from './nodes'
import { draw } from './draw'
import { renderer } from './renderer'
import { WITHOUT_GPU_FILTERS } from './test-backend.fixture'
import { filter } from '../glass/filter'

const life = { signal: new AbortController().signal }
const box = { width: 10, height: 20 }

/** A renderer that keeps the targets it was asked for, the clears, each quad's corners and every triangle corner. */
function recording(options: { resolution?: number; antialias?: boolean } = {}) {
  const made: any[] = []
  const clears: unknown[] = []
  const resolved: unknown[] = []
  const corners: number[][] = []
  const triangles: number[] = []
  const backend = {
    ...WITHOUT_GPU_FILTERS,
    batch: () => ({}),
    addQuad: (_b: unknown, _t: unknown, quad: { corners: number[] }) =>
      void corners.push(quad.corners),
    addTriangles: (_b: unknown, _t: unknown, t: { positions: number[] }) =>
      void triangles.push(...t.positions),
    flush: () => {},
    texture: () => box,
    upload: () => {},
    SDF_FRAGMENT: '',
    targetAntialias: () => options.antialias ?? false,
    resolveSamples: (_gpu: unknown, target: unknown) =>
      void resolved.push(target),
    framebuffer: (_gpu: unknown, size: object, given: object) => {
      const target = { texture: size, given }
      made.push(target)
      return target
    },
    clear: (_gpu: unknown, color: unknown) => void clears.push(color),
  } as unknown as QuadBackend<null>
  const view = renderer(null, {
    ...life,
    backend,
    resolution: options.resolution ?? 1,
  })
  return { view, made, clears, resolved, corners, triangles }
}

/** A sprite at (5, 5) in a group moved, turned and scaled: none of the group's own place is in the picture. */
function placed() {
  const fleet = group({ x: 500, y: 300, rotation: 1, scaleX: 3 })
  add(fleet, sprite(box, { x: 5, y: 5 }), life)
  return fleet
}

test('by default the frame is what the node covers in its own space, from its corner, at the renderer’s resolution', () => {
  const { view, made, clears, corners } = recording({ resolution: 2 })
  const target = generateTexture(view, placed(), life)
  expect(target).toBe(made[0])
  // @ts-expect-error what comes back is the shape island declares, not any
  void target.notAField
  expect(made[0].texture).toEqual({ width: 20, height: 40 })
  expect(made[0].given).toEqual({
    antialias: false,
    topRowFirst: true,
    resolution: 2, // its texture says so: a sprite of it is the node's size
    signal: life.signal,
  })
  expect(clears).toEqual([[0, 0, 0, 0]])
  expect(corners[0]!.map((v) => Math.round(v * 1e6) / 1e6 + 0)).toEqual([
    0, 0, 20, 0, 20, 40, 0, 40,
  ])
})

test("by default a curved node's frame is the box of its triangles as drawn into the texture: the renderer's curveTolerance, at the texture's resolution", () => {
  const { view, made, triangles } = recording({ resolution: 2 })
  view.curveTolerance = 3
  const shape = group()
  const disc = graphics({ rotation: 0.3 }) // turned: its corners don't sit on the box's sides
  circle(disc, 0, 0, 40)
  fill(disc, [1, 0, 0, 1])
  add(shape, disc, life)
  generateTexture(view, shape, { ...life, resolution: 3 }) // its own, not the renderer's
  const xs = triangles.filter((_, i) => i % 2 === 0)
  const ys = triangles.filter((_, i) => i % 2 === 1)
  expect(Math.min(...xs)).toBeCloseTo(0, 9) // the drawn edge on the texture's, not inside it
  expect(Math.min(...ys)).toBeCloseTo(0, 9)
  expect(made[0].texture).toEqual({
    width: Math.ceil(Math.max(...xs) - 1e-9),
    height: Math.ceil(Math.max(...ys) - 1e-9),
  })
})

test("by default a filtered node inside takes its filters' room in the frame, as a cache's texture does: what its filter spreads past it isn't cut off", () => {
  const { view, made } = recording()
  const node = group()
  const glow = filter({ fragment: 'void main() {}', padding: 4 })
  add(node, sprite({ width: 10, height: 10 }, { filters: [glow] }), life)
  generateTexture(view, node, life)
  expect(made[0].texture).toEqual({ width: 18, height: 18 }) // 10 and 4 each side
})

test('a frame given is drawn instead, at the resolution given, over the clear colour given', () => {
  const { view, made, clears, corners } = recording()
  generateTexture(view, placed(), {
    ...life,
    frame: { x: 0, y: 0, width: 30, height: 30 },
    resolution: 3,
    clearColor: [1, 0, 0, 0.5],
  })
  expect(made[0].texture).toEqual({ width: 90, height: 90 })
  expect(clears).toEqual([[1, 0, 0, 0.5]]) // as given: the backend premultiplies it
  expect(corners[0]!.map((v) => Math.round(v * 1e6) / 1e6 + 0)).toEqual([
    15, 15, 45, 15, 45, 75, 15, 75,
  ])
})

test('antialiased as the surface unless asked; an antialiased one is resolved before it is handed back', () => {
  const surface = recording({ antialias: true })
  const target = generateTexture(surface.view, placed(), life)
  expect(surface.made[0].given.antialias).toBe(true)
  expect(surface.resolved).toEqual([target])
  const sharp = recording({ antialias: true })
  generateTexture(sharp.view, placed(), { ...life, antialias: false })
  expect([sharp.made[0].given.antialias, sharp.resolved]).toEqual([false, []])
})

test("wrap, wrapS and wrapT go to the backend's target as given, as cable's texture takes them", () => {
  const { view, made } = recording()
  generateTexture(view, placed(), { ...life, wrap: 'repeat' })
  generateTexture(view, placed(), { ...life, wrapS: 'repeat', wrapT: 'mirror' })
  expect(made[0].given.wrap).toBe('repeat')
  expect([made[1].given.wrapS, made[1].given.wrapT]).toEqual([
    'repeat',
    'mirror',
  ])
})

test("a tiling of a whole texture that wasn't made to repeat throws when drawn, saying to make it so; one made to repeat, or a frame of either, draws", () => {
  const { view, corners } = recording()
  const clamped = { width: 10, height: 10, wrapS: 'clamp', wrapT: 'repeat' }
  const repeated = { width: 10, height: 10, wrapS: 'repeat', wrapT: 'repeat' }
  expect(() => draw(view, tiling(clamped, { width: 30, height: 30 }))).toThrow(
    "island: tiling: a whole texture is repeated by the GPU's own wrap, and this one was made with wrapS: 'clamp' and wrapT: 'repeat'; make it with wrap: 'repeat' (cable's texture and framebuffer, generateTexture), or tile a frame of it",
  )
  draw(view, tiling(repeated, { width: 30, height: 30 }))
  draw(view, tiling(clamped, { frame: [0, 0, 10, 10], width: 30, height: 30 }))
  expect(corners).toHaveLength(1) // the whole one, batched; a frame's is drawn by the backend's own shader
})

test('a node that covers nothing, or is scaled to nothing, is refused with what to do', () => {
  const { view } = recording()
  expect(() => generateTexture(view, group(), life)).toThrow(
    'island: generateTexture: the frame is 0 × 0, nothing to draw; give the node something it covers, or pass a frame',
  )
  expect(() => generateTexture(view, sprite(box, { scaleX: 0 }), life)).toThrow(
    'island: generateTexture: the node is scaled to nothing',
  )
})

test("what comes back is cable's readPixels target as it is, with no cast: a change in cable's shape breaks the build", () => {
  const { view } = recording()
  type ReadTarget = NonNullable<Parameters<typeof readPixels>[1]>['target']
  const target: ReadTarget = generateTexture(view, placed(), life)
  expect(target).toBeDefined()
})
