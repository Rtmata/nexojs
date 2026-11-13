import { freeWith, type Cable } from './cable'

/** Vertex data on the GPU. */
export interface Buffer {
  readonly handle: WebGLBuffer
  readonly data: Float32Array
}

/**
 * Vertex data copied to the GPU, for `render`'s `attributes`. Freed with
 * the context, or with `signal`.
 *
 *   const quad = buffer(gpu, new Float32Array([0, 0, 1, 0, 0, 1]))
 */
export function buffer(
  gpu: Cable,
  data: Float32Array,
  options: { readonly signal?: AbortSignal } = {},
): Buffer {
  const { gl } = gpu
  const handle = gl.createBuffer()!
  gl.bindBuffer(gl.ARRAY_BUFFER, handle)
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
  freeWith(gpu, options.signal, () => gl.deleteBuffer(handle))
  return { handle, data }
}
