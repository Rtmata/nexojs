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

/** Indices on the GPU, 32-bit: which vertices make each shape, for `render`'s `indices`. */
export interface Indices {
  handle: WebGLBuffer
  readonly data: Uint32Array
}

/**
 * Indices copied to the GPU once, as `buffer` copies vertices: made again
 * on its first use after a lost context comes back, freed with `signal`
 * or the context.
 *
 *   const square = indices(gpu, new Uint32Array([0, 1, 2, 0, 2, 3]))
 *   render(gpu, { program, attributes, indices: square, vertices: 6 })
 */
export function indices(
  gpu: Cable,
  data: Uint32Array,
  options: { readonly signal?: AbortSignal } = {},
): Indices {
  const { gl } = gpu
  const copied = () => {
    gl.bindVertexArray(null) // an element buffer binds to the vertex array in use: none
    const handle = gl.createBuffer()!
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, handle)
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data, gl.STATIC_DRAW)
    return handle
  }
  const made: Indices = { handle: copied(), data }
  keep(gpu, made, {
    remake: () => {
      made.handle = copied()
    },
    free: () => gl.deleteBuffer(made.handle),
    signal: options.signal,
  })
  return made
}
