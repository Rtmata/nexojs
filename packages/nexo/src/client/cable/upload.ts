import { current, type Cable } from './cable'
import { sizeOf, type Texture, type TextureSource } from './texture'

/**
 * New pixels for a texture that exists: a video's current frame, a canvas
 * that changed. Premultiplied as `cable` says; the texture keeps its
 * filter and wrap. The source must be the texture's size: another size
 * needs a new texture, so `width` and `height` never lie. The texture
 * keeps `source`: it is what comes back after a lost context.
 *
 *   ticker(() => { upload(gpu, screen, clip); draw(view, stage) }, { signal })
 */
export function upload(
  gpu: Cable,
  texture: Texture,
  source: TextureSource,
): void {
  ensureSize(texture, source)
  gpu.kept.textureSources.set(texture, source)
  const { gl } = gpu
  if (gl.isContextLost()) return
  current(gpu, texture)
  gl.bindTexture(gl.TEXTURE_2D, texture.handle)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source)
  if (texture.mipmaps) gl.generateMipmap(gl.TEXTURE_2D) // the smaller copies follow the new pixels
}

function ensureSize(texture: Texture, source: TextureSource): void {
  const { width, height } = sizeOf(source)
  if (width === texture.width && height === texture.height) return
  throw new Error(
    `cable: upload got ${width}×${height} pixels for a ${texture.width}×${texture.height} texture; make a new texture for another size`,
  )
}
