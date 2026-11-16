import { keep, type Cable } from './cable'

/** Vertex data on the GPU. */
export interface Buffer {
  /** Made again from `data` on its first use after a lost context comes back. */
  handle: WebGLBuffer
  readonly data: Float32Array
}

/**
 * Vertex data copied to the GPU, for `render`'s `attributes`. Freed with
 * the context, or with `signal`. It keeps `data`: copied again after a
 * lost context comes back.
 *
 *   const quad = buffer(gpu, new Float32Array([0, 0, 1, 0, 0, 1]))
 */
export function buffer(
  gpu: Cable,
  data: Float32Array,
  options: { readonly signal?: AbortSignal } = {},
): Buffer {
  const { gl } = gpu
  const copied = () => {
    const handle = gl.createBuffer()!
    gl.bindBuffer(gl.ARRAY_BUFFER, handle)
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
    return handle
  }
  const made: Buffer = { handle: copied(), data }
  keep(gpu, made, {
    remake: () => {
      made.handle = copied()
    },
    free: () => gl.deleteBuffer(made.handle),
    signal: options.signal,
  })
  return made
}
