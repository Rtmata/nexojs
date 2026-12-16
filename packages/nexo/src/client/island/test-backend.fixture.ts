import { BLEND_FRAGMENTS } from '../cable/blend-modes'
import { MASK_FRAGMENT } from '../cable/mask'

/**
 * The filter half of a backend, for tests that draw without a GPU: a
 * 100 × 100 target that isn't antialiased, a context never lost, targets (lent or made) that are only their size, filters,
 * upscaling, copies and compiling that do nothing; particles' buffers and draws
 * too, a tiling of a frame's draw and its shader, recordings and the smooth batch (graphics kept on the GPU, smooth graphics), and a shaderMesh node's draw. Spread it into a test's own backend.
 */
export const WITHOUT_GPU_FILTERS = {
  pool: () => null,
  borrow: (_pool: unknown, size: { width: number; height: number }) => ({
    texture: { ...size },
  }),
  giveBack: () => {},
  framebuffer: (_gpu: unknown, size: { width: number; height: number }) => ({
    texture: { ...size },
  }),
  resolveSamples: () => {},
  contextRestoresOf: () => 0,
  targetAntialias: () => false,
  clear: () => {},
  targetSize: () => ({ width: 100, height: 100 }),
  applyFilters: () => {},
  prepareFilters: () => {},
  upscale: () => {},
  copyToTexture: () => {},
  BLEND_FRAGMENTS,
  MASK_FRAGMENT,
  particleBuffers: () => null,
  render: () => {},
  projectionOf: () => [1, 0, 0, 0, 1, 0, 0, 0, 1],
  drawParticles: () => {},
  renderTiling: () => {},
  prepareTiling: () => {},
  recording: () => null,
  recordSmooth: () => null,
  smoothBatch: () => ({ draw: {} }),
  smoothRecording: () => null,
  addSmooth: () => {},
  seal: () => {},
  rerecord: () => {},
  replay: () => {},
}
