/** The `batch` piece: its own import path, only what is public. */
export {
  addQuad,
  addTriangles,
  batch,
  flush,
  recording,
  replay,
  rerecord,
  seal,
} from '../batch'
export type {
  Batch,
  BatchOptions,
  FlushOptions,
  PixelGrid,
  QuadOptions,
  Recorded,
  Recording,
  ReplayOptions,
  StrokeDash,
  TrianglesOptions,
} from '../batch'
