/** The `smooth-recording` piece: shapes with smooth edges worked out on the GPU (Pixi's SmoothGraphics), recorded once and drawn with `replay`, or moved on the CPU into a batch drawn with `flush`. */
export {
  addSmooth,
  recordSmooth,
  smoothBatch,
  smoothRecording,
} from '../smooth-recording'
export type {
  SmoothBatch,
  SmoothOptions,
  SmoothPlace,
  SmoothRecording,
  SmoothShape,
} from '../smooth-recording'
