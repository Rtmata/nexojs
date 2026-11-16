/** generateTexture without a GPU: the target it asks for, and where it draws the node. */
import { expect, test } from 'bun:test'
import type { readPixels } from '../cable/framebuffer'
import { add } from '../line/tree'
import type { QuadBackend } from './backend'
import { generateTexture } from './generate'
import { group, sprite } from './nodes'
import { renderer } from './renderer'
import { WITHOUT_GPU_FILTERS } from './test-backend.fixture'

const life = { signal: new AbortController().signal }
const box = { width: 10, height: 20 }

/** A renderer that keeps the targets it was asked for, the clears and each quad's corners. */
function recording(options: { resolution?: number; antialias?: boolean } = {}) {
  const made: any[] = []
  const clears: unknown[] = []
  const resolved: unknown[] = []
  const corners: number[][] = []
  const backend = {
    ...WITHOUT_GPU_FILTERS,
    batch: () => ({}),
    addQuad: (_b: unknown, _t: unknown, quad: { corners: number[] }) =>
      void corners.push(quad.corners),
    addTriangles: () => {},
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
  return { view, made, clears, resolved, corners }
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
    signal: life.signal,
  })
  expect(clears).toEqual([[0, 0, 0, 0]])
  expect(corners[0]!.map((v) => Math.round(v * 1e6) / 1e6 + 0)).toEqual([
    0, 0, 20, 0, 20, 40, 0, 40,
  ])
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
