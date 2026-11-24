import type { Buffer } from './buffer'
import { current, type Cable } from './cable'
import { sizeOf, type Texture, type TextureSource } from './texture'

/**
 * New contents for something already on the GPU.
 *
 * A texture: new pixels, a video's current frame or a canvas that
 * changed. Premultiplied as `cable` says; the texture keeps its filter
 * and wrap. The source must be the texture's size: another size needs a
 * new texture, so `width` and `height` never lie. The texture keeps
 * `source`: it is what comes back after a lost context.
 *
 *   ticker(() => { upload(gpu, screen, clip); draw(view, stage) }, { signal })
 *
 * A buffer: its `data` sent again, after you wrote new numbers into it
 * (the same array, so the same size). A lost context makes it again from
 * that same array, as it is then.
 *
 *   offsets.data[0] += 1; upload(gpu, offsets)
 */
export function upload(
  gpu: Cable,
  texture: Texture,
  source: TextureSource,
): void
export function upload(gpu: Cable, buffer: Buffer): void
export function upload(
  gpu: Cable,
  target: Texture | Buffer,
  source?: TextureSource,
): void {
  const { gl } = gpu
  if ('data' in target) {
    if (gl.isContextLost()) return
    current(gpu, target)
    gl.bindBuffer(gl.ARRAY_BUFFER, target.handle)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, target.data)
    return
  }
  ensureSize(target, source!)
  gpu.kept.textureSources.set(target, source!)
  if (gl.isContextLost()) return
  current(gpu, target)
  gl.bindTexture(gl.TEXTURE_2D, target.handle)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source!)
  if (target.mipmaps) gl.generateMipmap(gl.TEXTURE_2D) // the smaller copies follow the new pixels
}

function ensureSize(texture: Texture, source: TextureSource): void {
  const { width, height } = sizeOf(source)
  if (width === texture.width && height === texture.height) return
  throw new Error(
    `cable: upload got ${width}×${height} pixels for a ${texture.width}×${texture.height} texture; make a new texture for another size`,
  )
}
