import { expect, test } from 'bun:test'
import type { QuadBackend } from './backend'
import { renderer } from './renderer'
import { screenOf } from './screen'
import { WITHOUT_GPU_FILTERS } from './test-backend.fixture'

const life = { signal: new AbortController().signal }

/** A backend whose canvas is `size` real pixels, changed by the test as a resize would. */
function canvasOf(size: { width: number; height: number }) {
  return {
    ...WITHOUT_GPU_FILTERS,
    targetSize: () => ({ ...size }),
  } as unknown as QuadBackend<null>
}

test('the canvas in scene units: its real pixels over the resolution, read again after a resize', () => {
  const size = { width: 1600, height: 1200 }
  const view = renderer(null, {
    ...life,
    backend: canvasOf(size),
    resolution: 2,
  })
  expect(screenOf(view)).toEqual({ width: 800, height: 600 })
  Object.assign(size, { width: 1000, height: 500 })
  view.resolution = 1
  expect(screenOf(view)).toEqual({ width: 1000, height: 500 })
})

test('with pixelPerfect: the canvas over the zoom, and only the reference area where a crop cuts the rest', () => {
  const size = { width: 100, height: 70 } // a 30 × 20 reference fits 3 times
  const shown = (pixelPerfect: object) =>
    screenOf(
      renderer(null, { ...life, backend: canvasOf(size), pixelPerfect } as any),
    )
  const referenceResolution = [30, 20] as const
  expect(shown({ referenceResolution })).toEqual({
    width: 100 / 3,
    height: 70 / 3,
  })
  expect(shown({ referenceResolution, cropFrame: 'windowbox' })).toEqual({
    width: 30,
    height: 20,
  })
  expect(shown({ referenceResolution, cropFrame: 'pillarbox' })).toEqual({
    width: 30,
    height: 70 / 3,
  })
  expect(shown({ referenceResolution, cropFrame: 'stretchFill' })).toEqual({
    width: 30,
    height: 20,
  })
  expect(
    shown({ referenceResolution, gridSnapping: 'upscaleRenderTexture' }),
  ).toEqual({ width: 32, height: 22 }) // drawn at reference pixels, kept even: 100 / 3 → 32
})
