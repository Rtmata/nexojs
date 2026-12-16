import { expect, test } from 'bun:test'
import type { Flush, Quad, QuadBackend } from './backend'
import { filter } from '../glass/filter'
import { draw } from './draw'
import { group, sprite, tiling } from './nodes'
import { framingOf, type PixelPerfect } from './pixel-perfect'
import { renderer } from './renderer'
import { WITHOUT_GPU_FILTERS } from './test-backend.fixture'

const life = { signal: new AbortController().signal }
const target = { width: 35, height: 25 }
const ten = (more: Partial<PixelPerfect> = {}) =>
  framingOf({ referenceResolution: [10, 10], ...more }, target)

test('a 10 × 10 reference on 35 × 25 is zoomed 2, its area centred at (7, 2), drawn straight', () => {
  expect(ten()).toEqual({ scale: 2, origin: [7, 2], apart: null })
})

test('the zoom is at least 1, even when the reference does not fit', () => {
  const framing = framingOf({ referenceResolution: [50, 50] }, target)
  expect([framing.scale, ...framing.origin]).toEqual([1, -8, -13]) // floor((35 − 50) / 2), floor((25 − 50) / 2)
})

test('windowbox draws the zoomed area apart and puts it back where it was, cut', () => {
  expect(ten({ cropFrame: 'windowbox' })).toEqual({
    scale: 2,
    origin: [0, 0],
    apart: {
      size: { width: 20, height: 20 },
      rect: { x: 7, y: 2, width: 20, height: 20 },
      filterMode: 'retroAA',
    },
  })
})

test('pillarbox cuts the width only, letterbox the height only', () => {
  const pillar = ten({ cropFrame: 'pillarbox' })
  expect([pillar.origin, pillar.apart!.size]).toEqual([
    [0, 2],
    { width: 20, height: 25 },
  ])
  const letter = ten({ cropFrame: 'letterbox' })
  expect([letter.origin, letter.apart!.size]).toEqual([
    [7, 0],
    { width: 35, height: 20 },
  ])
})

test('stretchFill fills the target with the windowboxed area, its aspect kept, centred', () => {
  const { apart } = ten({ cropFrame: 'stretchFill', filterMode: 'point' })
  expect(apart).toEqual({
    size: { width: 20, height: 20 },
    rect: { x: 5, y: 0, width: 25, height: 25 },
    filterMode: 'point',
  })
})

test('upscaleRenderTexture draws at reference pixels, the target’s aspect kept in even sides, then zooms', () => {
  expect(ten({ gridSnapping: 'upscaleRenderTexture' })).toEqual({
    scale: 1,
    origin: [3, 1],
    apart: {
      size: { width: 16, height: 12 },
      rect: { x: 1, y: 0, width: 32, height: 24 },
      filterMode: 'retroAA',
    },
  })
  const cut = ten({
    gridSnapping: 'upscaleRenderTexture',
    cropFrame: 'windowbox',
  })
  expect(cut.apart!.size).toEqual({ width: 10, height: 10 })
  expect(cut.apart!.rect).toEqual({ x: 7, y: 2, width: 20, height: 20 })
})

test('upscaleRenderTexture at zoom 1 with no crop draws straight, as Unity: the whole of an odd-sized target', () => {
  const odd = { width: 21, height: 11 }
  const upscaled = { gridSnapping: 'upscaleRenderTexture' } as const
  const at1 = framingOf({ referenceResolution: [20, 10], ...upscaled }, odd)
  expect(at1).toEqual({ scale: 1, origin: [0, 0], apart: null })
  const cut = framingOf(
    { referenceResolution: [20, 10], ...upscaled, cropFrame: 'windowbox' },
    odd,
  )
  expect(cut.apart).not.toBeNull() // a crop still draws apart
})

/** A backend that keeps what it was asked: flushes, quads, targets lent and upscales. */
function recording() {
  const asked = {
    flushes: [] as Flush[],
    quads: [] as Quad[],
    lent: [] as { width: number; height: number }[],
    upscaled: [] as unknown[],
    given: [] as unknown[],
  }
  const backend: QuadBackend<null, { draw: Flush }> = {
    ...WITHOUT_GPU_FILTERS,
    batch: () => ({ draw: {} }),
    addQuad: (_b, _t, quad) => void asked.quads.push(quad),
    addTriangles: () => {},
    flush: (batch) => void asked.flushes.push(batch.draw),
    texture: () => ({ width: 1, height: 1 }),
    upload: () => {},
    SDF_FRAGMENT: '',
    targetSize: () => target,
    borrow: (_p, size) => (asked.lent.push(size), { texture: { ...size } }),
    giveBack: (_p, lent) => void asked.given.push(lent),
    upscale: (_gpu, options) => void asked.upscaled.push(options),
  }
  return { backend, asked }
}

const box = { width: 4, height: 4 }

test('roundPixels asks the backend to snap vertices to whole target pixels', () => {
  const { backend, asked } = recording()
  draw(renderer(null, { ...life, backend, roundPixels: true }), sprite(box))
  expect(asked.flushes[0]!.pixelGrid).toEqual({ size: 1, origin: [0, 0] })
})

test('pixelSnapping snaps to whole reference pixels, from the reference area’s corner', () => {
  const { backend, asked } = recording()
  const pixelPerfect = {
    referenceResolution: [10, 10],
    gridSnapping: 'pixelSnapping',
  } as const
  draw(renderer(null, { ...life, backend, pixelPerfect }), sprite(box))
  expect(asked.flushes[0]!.pixelGrid).toEqual({ size: 2, origin: [7, 2] })
  expect(asked.quads[0]!.corners).toEqual([7, 2, 15, 2, 15, 10, 7, 10])
})

test('a filtered node under pixelSnapping gets half a grid cell of room, so a snapped edge is not cut', () => {
  const { backend, asked } = recording()
  const pixelPerfect = {
    referenceResolution: [10, 10],
    gridSnapping: 'pixelSnapping',
  } as const
  const node = sprite(box, { filters: [filter({ fragment: 'F' })] })
  draw(renderer(null, { ...life, backend, pixelPerfect }), node)
  expect(asked.lent[0]).toEqual({ width: 10, height: 10 }) // 8 × 8 drawn, plus 1 (half of a 2-pixel cell) each side
})

test('upscaleRenderTexture draws into one lent target at reference pixels, then upscales it', () => {
  const { backend, asked } = recording()
  const pixelPerfect = {
    referenceResolution: [10, 10],
    gridSnapping: 'upscaleRenderTexture',
  } as const
  draw(renderer(null, { ...life, backend, pixelPerfect }), sprite(box))
  expect(asked.lent).toEqual([{ width: 16, height: 12 }])
  expect(asked.quads[0]!.corners).toEqual([3, 1, 7, 1, 7, 5, 3, 5])
  expect(asked.upscaled).toEqual([
    {
      input: { width: 16, height: 12 },
      area: { width: 16, height: 12 },
      target: undefined,
      rect: { x: 1, y: 0, width: 32, height: 24 },
      filterMode: 'retroAA',
    },
  ])
})

test('pixelPerfect sets its own zoom: resolution beside it is refused', () => {
  const { backend } = recording()
  const pixelPerfect = { referenceResolution: [10, 10] } as const
  expect(() =>
    renderer(null, { ...life, backend, pixelPerfect, resolution: 2 }),
  ).toThrow('island: pixelPerfect sets its own zoom; leave resolution out')
  const view = renderer(null, {
    ...life,
    backend,
    pixelPerfect: { referenceResolution: [10, 10] },
  })
  expect(() => draw(view, group(), { resolution: 2 })).toThrow(
    'island: pixelPerfect sets its own zoom; leave resolution out of draw',
  )
})

test('a reference resolution that is not whole pixels above 0 is refused', () => {
  const { backend } = recording()
  const pixelPerfect = { referenceResolution: [10, 0.5] } as const
  expect(() => renderer(null, { ...life, backend, pixelPerfect })).toThrow(
    'island: pixelPerfect.referenceResolution is [10,0.5]',
  )
})

test('a scene drawn apart that throws gives back the target it was lent', () => {
  const { backend, asked } = recording()
  const pixelPerfect = {
    referenceResolution: [10, 10],
    cropFrame: 'windowbox',
  } as const
  const view = renderer(null, { ...life, backend, pixelPerfect })
  const clamped = { width: 4, height: 4, wrapS: 'clamp', wrapT: 'clamp' }
  expect(() => draw(view, tiling(clamped))).toThrow('island: tiling')
  expect(asked.given).toHaveLength(asked.lent.length)
})
