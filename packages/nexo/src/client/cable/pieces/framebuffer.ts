/** The `framebuffer` piece: its own import path, only what is public. */
export {
  copyToTexture,
  framebuffer,
  readPixels,
  resolveSamples,
  targetAntialias,
  targetSize,
} from '../framebuffer'
export type { CopyOptions, Framebuffer } from '../framebuffer'
