import type { Buffer, Indices } from './buffer'
import { current, type Cable } from './cable'
import { aim, type Framebuffer } from './framebuffer'
import type { Program, Uniform } from './program'
import {
  resetState,
  useBlend,
  useStencil,
  type BlendMode,
  type Stencil,
} from './state'
import type { Texture } from './texture'

/**
 * One attribute: a buffer, and how many numbers each vertex takes from it
 * (2 for a 2D point); with `instance`, each instance takes them instead,
 * the same for all its vertices (`Draw.instances`).
 */
export interface Attribute {
  readonly buffer: Buffer
  readonly size: 1 | 2 | 3 | 4
  readonly instance?: boolean
}

/** A uniform's value: a number, a vector, or a matrix written column by column. */
export type UniformValue = number | readonly number[] | Float32Array

/** How vertices make shapes. */
export type Primitive =
  | 'triangles'
  | 'triangle-strip'
  | 'triangle-fan'
  | 'lines'
  | 'line-strip'
  | 'points'

/** One draw: a program, its inputs by their GLSL names, and how many vertices. */
export interface Draw {
  readonly program: Program
  readonly attributes: Readonly<Record<string, Attribute>>
  readonly uniforms?: Readonly<Record<string, UniformValue>>
  /**
   * Values a scene gives every program it draws (its matrices, its tint):
   * set where the program reads them, left out where it doesn't, since
   * GLSL drops a uniform a shader never reads. `uniforms` still throws on
   * a name the program lacks: a typo there would draw nothing.
   */
  readonly optionalUniforms?: Readonly<Record<string, UniformValue>>
  /** Textures by the name of the sampler that reads them. */
  readonly samplers?: Readonly<Record<string, Texture>>
  /** How many vertices are drawn; with `indices`, how many indices are read, in order. */
  readonly vertices: number
  readonly primitive?: Primitive
  /** Which vertices make each shape (`cable.indices`): read in order instead of the vertices themselves. */
  readonly indices?: Indices
  /** How many copies of its vertices one call draws, each reading the next value of its `instance` attributes: one by default. */
  readonly instances?: number
  /** A framebuffer to draw into; the surface when left out. */
  readonly target?: Framebuffer
  /** How it mixes with what's there: `normal` by default. */
  readonly blend?: BlendMode
  /** Its part in a stencil mask: none by default. */
  readonly stencil?: Stencil
}

/**
 * One draw call: the program with its attributes, uniforms and samplers,
 * `vertices` vertices as `primitive` (triangles by default), or the
 * vertices `indices` names, into the surface or `target`, mixed by
 * `blend` and masked by `stencil`; it leaves the GPU's state as it found
 * it, also when it throws partway. A name the program doesn't have
 * throws, naming it: a typo would otherwise draw nothing, silently.
 * While the context is lost it draws nothing.
 *
 *   render(gpu, { program: shader, attributes: { a_position: { buffer: quad, size: 2 } }, vertices: 6 })
 */
export function render(gpu: Cable, draw: Draw): void {
  const { gl } = gpu
  if (draw.indices && draw.vertices > draw.indices.data.length)
    throw new Error(
      `cable: render reads ${draw.vertices} indices; the indices hold ${draw.indices.data.length}`,
    )
  if (gl.isContextLost()) return
  aim(gpu, draw.target)
  current(gpu, draw.program)
  gl.useProgram(draw.program.handle)
  const enabled: number[] = []
  try {
    bindAttributes(gpu, draw, enabled)
    setUniforms(gl, draw)
    bindTextures(gpu, draw)
    useBlend(gl, draw.blend)
    useStencil(gl, draw.stencil)
    const mode = gl[PRIMITIVES[draw.primitive ?? 'triangles']]
    const instances = draw.instances ?? 1
    if (draw.indices) {
      current(gpu, draw.indices)
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, draw.indices.handle)
      gl.drawElementsInstanced(
        mode,
        draw.vertices,
        gl.UNSIGNED_INT,
        0,
        instances,
      )
    } else gl.drawArraysInstanced(mode, 0, draw.vertices, instances)
  } finally {
    // the arrays it turned on would stay on, and read per instance, for the next draw without a vertex array of its own: off, as the rest of the state, whether it drew or threw
    for (const location of enabled) {
      gl.disableVertexAttribArray(location)
      gl.vertexAttribDivisor(location, 0)
    }
    resetState(gl)
  }
}

const PRIMITIVES = {
  triangles: 'TRIANGLES',
  'triangle-strip': 'TRIANGLE_STRIP',
  'triangle-fan': 'TRIANGLE_FAN',
  lines: 'LINES',
  'line-strip': 'LINE_STRIP',
  points: 'POINTS',
} as const

/** Each attribute's buffer, read from where the program has it; each location turned on is added to `enabled`, so it is turned off even if a later one throws. */
function bindAttributes(gpu: Cable, draw: Draw, enabled: number[]): void {
  const { gl } = gpu
  for (const [name, { buffer, size, instance }] of Object.entries(
    draw.attributes,
  )) {
    const location = foundOrThrow(draw.program.attributes, name, 'attribute')
    current(gpu, buffer)
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer.handle)
    enabled.push(location)
    gl.enableVertexAttribArray(location)
    gl.vertexAttribPointer(location, size, gl.FLOAT, false, 0, 0)
    if (instance) gl.vertexAttribDivisor(location, 1)
  }
}

/** Sets each value on `program`'s uniform of that name; an unknown name throws, naming those it has. */
export function setUniformValues(
  gl: WebGL2RenderingContext,
  program: Program,
  values: Readonly<Record<string, UniformValue>>,
): void {
  for (const [name, value] of Object.entries(values))
    writeUniform(gl, foundOrThrow(program.uniforms, name, 'uniform'), value)
}

function setUniforms(gl: WebGL2RenderingContext, draw: Draw): void {
  for (const [name, value] of Object.entries(draw.optionalUniforms ?? {})) {
    const uniform = draw.program.uniforms.get(name)
    if (uniform) writeUniform(gl, uniform, value)
  }
  setUniformValues(gl, draw.program, draw.uniforms ?? {})
}

/**
 * The matrix (a `mat3`, column by column) from a target's pixels, y down,
 * to the clip space a vertex shader writes: the surface's when `target`
 * is left out, or a framebuffer's, its rows as it keeps them. Pixi's
 * `uProjectionMatrix`.
 */
export function projectionOf(gpu: Cable, target?: Framebuffer): number[] {
  const { width, height } = target?.texture ?? gpu.surface
  const rowsBottomUp = target?.texture.rowsBottomUp ?? true // the surface's do
  const flip = rowsBottomUp ? -1 : 1 // y down onto rows bottom up, or top down, as a batch places it
  return [2 / width, 0, 0, 0, (2 * flip) / height, 0, -1, -flip, 1]
}

/** Each texture in its own unit, the sampler told which. */
function bindTextures(gpu: Cable, draw: Draw): void {
  const { gl } = gpu
  Object.entries(draw.samplers ?? {}).forEach(([name, texture], unit) => {
    const { location } = foundOrThrow(draw.program.uniforms, name, 'sampler')
    gl.activeTexture(gl.TEXTURE0 + unit)
    current(gpu, texture) // a texture made again is bound as it is made: in its own unit, not over another's
    gl.bindTexture(gl.TEXTURE_2D, texture.handle)
    gl.uniform1i(location, unit)
  })
}

function foundOrThrow<T>(
  found: ReadonlyMap<string, T>,
  name: string,
  what: string,
): T {
  const value = found.get(name)
  if (value !== undefined) return value
  const names = [...found.keys()].join(', ') || 'none'
  throw new Error(
    `cable: the program has no ${what} "${name}" (it has: ${names})`,
  )
}

/** Writes `value` into the uniform, the way its GLSL type is written; a type render can't write throws. */
function writeUniform(
  gl: WebGL2RenderingContext,
  { location, type }: Uniform,
  value: UniformValue,
): void {
  const values = typeof value === 'number' ? [value] : value
  const write = writersFor(gl)[type]
  if (!write)
    throw new Error(
      `cable: a uniform of GL type 0x${type.toString(16)} can't be set by render`,
    )
  write(location, values as Float32List)
}

/** The setter for each GLSL type a value can be, by its GL type. */
function writersFor(
  gl: WebGL2RenderingContext,
): Record<
  number,
  (location: WebGLUniformLocation, values: Float32List) => void
> {
  return {
    [gl.FLOAT]: (location, values) => gl.uniform1fv(location, values),
    [gl.FLOAT_VEC2]: (location, values) => gl.uniform2fv(location, values),
    [gl.FLOAT_VEC3]: (location, values) => gl.uniform3fv(location, values),
    [gl.FLOAT_VEC4]: (location, values) => gl.uniform4fv(location, values),
    [gl.FLOAT_MAT3]: (location, values) =>
      gl.uniformMatrix3fv(location, false, values),
    [gl.FLOAT_MAT4]: (location, values) =>
      gl.uniformMatrix4fv(location, false, values),
    [gl.INT]: (location, values) =>
      gl.uniform1iv(location, Int32Array.from(values)),
    [gl.BOOL]: (location, values) =>
      gl.uniform1iv(location, Int32Array.from(values)),
  }
}
