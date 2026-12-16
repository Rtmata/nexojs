/** What cable's types keep apart, checked by TypeScript (`bun run check`): a call given the wrong kind, or a list too short, doesn't compile. */
import { expect, test } from 'bun:test'
import {
  addQuad,
  addSmooth,
  addTriangles,
  drawParticles,
  flush,
  renderTiling,
  type Batch,
  type Cable,
  type ParticleBuffers,
  type ParticleColumns,
  type Recording,
  type SmoothBatch,
  type SmoothRecording,
  type Texture,
} from './index'

const CORNERS = [0, 0, 1, 0, 1, 1, 0, 1] as const

test("a batch, a recording and their smooth kinds are types of their own: one can't be passed where another goes", () => {
  const mixUps = (
    batch: Batch,
    recording: Recording,
    smooth: SmoothBatch,
    smoothRecorded: SmoothRecording,
    picture: Texture,
  ) => {
    // @ts-expect-error a recording isn't flushed: it is replayed
    flush(recording)
    // @ts-expect-error a smooth recording isn't flushed either
    flush(smoothRecorded)
    flush(smooth) // a smooth batch is flushed as a batch is
    // @ts-expect-error a smooth batch holds smooth shapes: only addSmooth writes it
    addQuad(smooth, picture, { corners: CORNERS })
    // @ts-expect-error a smooth recording too
    addTriangles(smoothRecorded, null, { positions: [] })
    // @ts-expect-error quads and triangles go into a batch of their own, not through addSmooth
    addSmooth(batch, [])
    // @ts-expect-error a recording of quads and triangles too
    addSmooth(recording, [])
    addQuad(recording, picture, { corners: CORNERS }) // a recording being filled takes quads as a batch does
    addSmooth(smoothRecorded, []) // and a smooth one smooth shapes
  }
  expect(mixUps).toBeFunction()
})

test("quads, tilings and particles take their numbers as lists of a fixed length: one too short doesn't compile", () => {
  const short = (
    gpu: Cable,
    batch: Batch,
    picture: Texture,
    particles: ParticleBuffers,
    columns: ParticleColumns,
  ) => {
    // @ts-expect-error a quad's four corners are eight numbers
    addQuad(batch, picture, { corners: [0, 0, 1, 0, 1, 1] })
    // @ts-expect-error and so are where they read the texture
    addQuad(batch, picture, { corners: CORNERS, uv: [0, 0, 1, 0, 1, 1] })
    renderTiling(gpu, picture, {
      ...{ corners: CORNERS, tiles: CORNERS, map: [1, 0, 0, 1, 0, 0] },
      // @ts-expect-error a tiling's trim is left, top, right, bottom
      trim: [0, 0, 1],
      frame: [0, 0, 1, 1],
    })
    drawParticles(particles, picture, {
      ...{ columns, count: 1, upload: [], matrix: [1, 0, 0, 1, 0, 0] },
      // @ts-expect-error a particle's frame is x, y, width, height
      frames: [[0, 0, 16]],
    })
  }
  expect(short).toBeFunction()
})
